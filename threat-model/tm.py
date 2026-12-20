"""RoomStudio threat model, written as code with OWASP pytm.

Nothing runs at import time. Call ``build_model(threats_file)`` to get a fresh
``pytm.TM`` holding every element, trust boundary and data flow. Element names
are a public contract: the dashboard and the hypothesis catalogue refer to
them verbatim, so rename nothing without updating both.

The deployment drawn here is the one in the design spec (section 3.3): the
owner's Windows PC runs RoomStudio on loopback, and Tailscale Serve is the only
door from the tailnet. Tailscale Serve publishes two loopback services: the
RoomStudio API and the server that delivers the frontend to browsers.

Boundaries follow spec section 4.3. The "RoomStudio backend" box inside the
owner's PC holds the API process and what runs inside it (image decoding and
the DINOv3 model), so the flows from the tunnel (boundary 2), to the local
services (boundary 5) and to the model files on disk (boundary 6) each cross a
drawn line.
"""

from __future__ import annotations

from pathlib import Path

from pytm import (
    TM,
    Actor,
    Boundary,
    Classification,
    Data,
    Dataflow,
    Datastore,
    ExternalEntity,
    Process,
    Server,
)
from pytm.enums import Lifetime


def build_model(threats_file: Path) -> TM:
    """Build the RoomStudio model using ``threats_file`` as the threat library."""
    TM.reset()
    tm = TM(
        "RoomStudio",
        description="RoomStudio, run on the owner's PC and shared over a Tailscale tailnet",
        threatsFile=str(threats_file),
        isOrdered=True,
    )

    # Trust boundaries ---------------------------------------------------
    internet = Boundary("Internet")
    tailnet = Boundary("Tailnet")
    owner_pc = Boundary("Owner PC")
    owner_browser = Boundary("Owner browser", inBoundary=owner_pc)
    backend = Boundary("RoomStudio backend", inBoundary=owner_pc)

    # Data classifications -----------------------------------------------
    room_photos = Data(
        "Room photos",
        description="Photos of the inside of people's homes; may carry GPS EXIF",
        classification=Classification.SENSITIVE,
        isPII=True,
        isStored=True,
    )
    api_token = Data(
        "API token",
        description="Bearer token that grants full API access",
        classification=Classification.SECRET,
        isCredentials=True,
        credentialsLife=Lifetime.LONG,
    )
    api_json = Data(
        "API requests and responses",
        description="JSON about rooms, preferences and design history",
        classification=Classification.RESTRICTED,
    )
    gen_params = Data(
        "Generation requests and images",
        description="Prompts, masks and generated images exchanged with SwarmUI",
        classification=Classification.SENSITIVE,
        isPII=True,
    )
    spatial_job = Data(
        "Spatial job files",
        description="Room photos and camera paths passed to the InSpatio subprocess",
        classification=Classification.SENSITIVE,
        isPII=True,
    )
    model_files = Data(
        "Model code and weights",
        description="Checkpoints and repository code loaded and executed by the backend",
        classification=Classification.RESTRICTED,
    )
    packages = Data(
        "Dependency packages",
        description="Python and npm packages installed on the owner's PC",
        classification=Classification.PUBLIC,
    )
    source_code = Data(
        "Source code and workflow runs",
        description="Repository contents, CI configuration and CI results",
        classification=Classification.PUBLIC,
    )
    uploads = Data(
        "Uploaded images (untrusted bytes)",
        description="Image files chosen by the sender; a hostile file is crafted to attack the decoder",
        classification=Classification.SENSITIVE,
        isPII=True,
    )
    app_files = Data(
        "Frontend app files",
        description="HTML, JavaScript and CSS of the frontend (and source maps when the development server runs)",
        classification=Classification.PUBLIC,
    )
    web_page = Data(
        "Cross-origin request",
        description="Request forged by a hostile page against the local API",
        classification=Classification.UNKNOWN,
    )

    # Actors -------------------------------------------------------------
    owner = Actor("Owner", description="Runs RoomStudio and administers the PC", inBoundary=owner_pc, isAdmin=True)
    invited = Actor("Invited user", description="Holds a valid token and a tailnet invite", inBoundary=tailnet)
    attacker = Actor("Internet attacker", description="Reaches the service only through a misconfiguration", inBoundary=internet)
    website = Actor("Malicious website", description="A page open in the owner's browser", inBoundary=internet)

    # Servers, processes and datastores ------------------------------------
    serve = Server(
        "Tailscale Serve",
        description="Terminates tailnet HTTPS and proxies to loopback",
        inBoundary=owner_pc,
        OS="Windows 11",
        protocol="HTTPS",
        port=443,
    )
    api = Server(
        "RoomStudio API",
        description="FastAPI backend bound to 127.0.0.1:8000",
        inBoundary=backend,
        OS="Windows 11",
        protocol="HTTP",
        port=8000,
        implementsAPI=True,
        usesSessionTokens=True,
        sourceFiles=["roomstudio/backend/app.py", "roomstudio/backend/routes/roomstudio.py"],
    )
    frontend_server = Server(
        "Frontend server (Vite)",
        description="Serves the frontend on 127.0.0.1:5173; the README starts it with npm run dev",
        inBoundary=owner_pc,
        OS="Windows 11",
        protocol="HTTP",
        port=5173,
    )
    frontend = Process(
        "RoomStudio frontend",
        description="React and Three.js app running in the owner's browser",
        inBoundary=owner_browser,
        implementsAPI=False,
        allowsClientSideScripting=True,
    )
    swarmui = Server(
        "SwarmUI",
        description="Local image generation service (SDXL) on 127.0.0.1:7801",
        inBoundary=owner_pc,
        protocol="HTTP",
        port=7801,
    )
    inspatio = Process(
        "InSpatio worker",
        description="InSpatio-World spatial worker started with subprocess.run(shell=False)",
        inBoundary=owner_pc,
    )
    dino = Process(
        "DINOv3 vision",
        description="Vision model loaded through torch.hub from a local checkout",
        inBoundary=backend,
    )
    decoder = Process(
        "Image decoding (Pillow)",
        description="Parses uploaded image bytes inside the API process",
        inBoundary=backend,
    )
    sqlite = Datastore(
        "SQLite database",
        description="Preferences, design history and catalogue",
        inBoundary=owner_pc,
        isSQL=True,
        storesPII=True,
        storesSensitiveData=True,
    )
    artifacts = Datastore(
        "Artifact store",
        description="Room photos, masks and generated images under outputs/roomstudio/",
        inBoundary=owner_pc,
        isSQL=False,
        storesPII=True,
        storesSensitiveData=True,
    )
    weights = Datastore(
        "Model weights and checkouts",
        description="Weights and model repositories on disk",
        inBoundary=owner_pc,
        isSQL=False,
    )
    registries = ExternalEntity(
        "Package registries (PyPI, npm)",
        description="Public package registries",
        inBoundary=internet,
    )
    github = ExternalEntity(
        "GitHub and CI",
        description="Source hosting and CI runners",
        inBoundary=internet,
    )

    # Data flows ---------------------------------------------------------
    def flow(src, dst, name, protocol, encrypted, data, **kw):
        df = Dataflow(src, dst, name, protocol=protocol, data=data, **kw)
        df.controls.isEncrypted = encrypted
        return df

    flow(invited, serve, "Invited user requests over tailnet", "HTTPS", True, [room_photos, api_token, api_json, uploads], usesVPN=True)
    flow(serve, invited, "Tailscale Serve responds to invited user", "HTTPS", True, [room_photos, gen_params, api_json], usesVPN=True)
    flow(attacker, serve, "Internet attacker probes exposed service", "HTTPS", True, [api_token, api_json, uploads])
    flow(serve, api, "Tailscale Serve proxies to loopback", "HTTP", False, [room_photos, api_token, api_json, uploads], note="Loopback only; API sees every client as 127.0.0.1")
    flow(api, serve, "API responds to Tailscale Serve", "HTTP", False, [room_photos, gen_params, api_json], note="Loopback only")
    flow(serve, frontend_server, "Tailscale Serve proxies to frontend server", "HTTP", False, [app_files], note="Loopback only")
    flow(frontend_server, serve, "Frontend server responds to Tailscale Serve", "HTTP", False, [app_files], note="Loopback only")
    flow(frontend_server, frontend, "Frontend server serves the app", "HTTP", False, [app_files], note="Loopback for the owner; through Tailscale Serve for invited users")
    flow(website, api, "Malicious website cross-origin request", "HTTP", False, [web_page], note="Sent by the owner's browser to localhost")
    flow(owner, frontend, "Owner uses the frontend", "HTTP", False, [room_photos, api_json], note="Local: the owner reaches the frontend on loopback")
    flow(frontend, api, "Frontend calls API", "HTTP", False, [room_photos, api_token, api_json], note="Loopback; bearer token held in memory")
    flow(api, decoder, "API sends uploaded images to Pillow", "In-process call", False, [uploads], note="Untrusted bytes cross into the image parser")
    flow(decoder, api, "Pillow returns decoded images to API", "In-process call", False, [room_photos])
    flow(api, sqlite, "API reads and writes SQLite", "SQLite", False, [api_json])
    flow(api, artifacts, "API stores and serves artifacts", "File I/O", False, [room_photos])
    flow(api, swarmui, "API sends generation requests to SwarmUI", "HTTP", False, [gen_params])
    flow(swarmui, api, "SwarmUI returns images to API", "HTTP", False, [gen_params])
    flow(api, inspatio, "API starts InSpatio worker", "Subprocess", False, [spatial_job])
    flow(api, dino, "API calls DINOv3 vision", "In-process call", False, [room_photos])
    flow(weights, dino, "DINOv3 vision loads model code and weights", "File I/O", False, [model_files])
    flow(registries, owner, "Dependency install from package registries", "HTTPS", True, [packages])
    flow(owner, github, "Owner pushes to GitHub and CI", "HTTPS", True, [source_code])

    return tm
