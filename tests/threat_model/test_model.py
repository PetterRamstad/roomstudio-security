from pathlib import Path

from .conftest import MODEL_DIR, load_build_module, load_tm_module

EXPECTED = {"Owner", "Invited user", "Internet attacker", "Malicious website", "Tailscale Serve",
            "RoomStudio API", "RoomStudio frontend", "SwarmUI", "InSpatio worker", "DINOv3 vision",
            "SQLite database", "Artifact store", "Model weights and checkouts",
            "Package registries (PyPI, npm)", "GitHub and CI"}
BOUNDARIES = {"Internet", "Tailnet", "Owner PC", "Owner browser"}
DETERMINISTIC = ("dfd.dot", "findings.json", "model.json")


def test_model_has_expected_elements(model_json):
    assert EXPECTED <= {e["name"] for e in model_json["elements"]}


def test_expected_boundaries_exist(model_json):
    assert BOUNDARIES <= {b["name"] for b in model_json["boundaries"]}


def test_every_element_is_in_a_boundary(model_json):
    assert all(e["boundary"] for e in model_json["elements"])


def test_every_dataflow_declares_protocol_and_encryption(model_json):
    assert all(f["protocol"] and isinstance(f["encrypted"], bool) for f in model_json["dataflows"])


def test_loopback_hop_is_modelled(model_json):
    flows = [f for f in model_json["dataflows"] if f["source"] == "Tailscale Serve" and f["sink"] == "RoomStudio API"]
    assert flows and not flows[0]["encrypted"]


def test_tailnet_hop_is_encrypted(model_json):
    flows = [f for f in model_json["dataflows"] if f["source"] == "Invited user" and f["sink"] == "Tailscale Serve"]
    assert flows and flows[0]["encrypted"] and flows[0]["protocol"] == "HTTPS"


def test_room_photos_are_sensitive_where_they_flow(model_json):
    flows = [f for f in model_json["dataflows"] if "Room photos" in f["data"]]
    assert flows and all(f["classification"] in {"SENSITIVE", "SECRET"} for f in flows)


def test_findings_are_generated(findings_json):
    assert findings_json and {"sid", "target", "description", "severity", "stride"} <= findings_json[0].keys()


def test_stride_letters_are_valid(findings_json):
    assert {f["stride"] for f in findings_json} <= set("STRIDE")


def test_findings_are_sorted_and_unique(findings_json):
    keys = [(f["sid"], f["target"], f["description"]) for f in findings_json]
    assert keys == sorted(keys) and len(keys) == len(set(keys))


def _build_twice(tmp_path):
    build = load_build_module()
    a, b = tmp_path / "a", tmp_path / "b"
    build.main(a)
    build.main(b)
    return a, b


def test_build_model_twice_is_identical(tmp_path):
    a, b = _build_twice(tmp_path)
    for name in DETERMINISTIC:
        assert (a / name).read_bytes() == (b / name).read_bytes(), name


def test_outputs_are_deterministic_across_processes(tmp_path):
    import subprocess
    import sys

    outs = []
    for name in ("p1", "p2"):
        out = tmp_path / name
        subprocess.run([sys.executable, str(MODEL_DIR / "build.py"), str(out)], check=True, cwd=tmp_path)
        outs.append(out)
    for name in DETERMINISTIC + ("dfd.svg",):
        assert (outs[0] / name).read_bytes() == (outs[1] / name).read_bytes(), name


def test_dot_and_svg_reference_no_image_files(built_dir):
    for name in ("dfd.dot", "dfd.svg"):
        text = (built_dir / name).read_text(encoding="utf-8")
        assert "image =" not in text and ".png" not in text, name


def test_image_decoding_and_hostile_upload_path_is_modelled(model_json):
    assert any(e["name"] == "Image decoding (Pillow)" and e["boundary"] == "Owner PC" for e in model_json["elements"])
    assert any(f["source"] == "RoomStudio API" and f["sink"] == "Image decoding (Pillow)" for f in model_json["dataflows"])
    for src in ("Invited user", "Internet attacker"):
        assert any(f["source"] == src and "Uploaded images (untrusted bytes)" in f["data"] for f in model_json["dataflows"])


def test_responses_are_modelled(model_json):
    pairs = {(f["source"], f["sink"]) for f in model_json["dataflows"]}
    assert ("RoomStudio API", "Tailscale Serve") in pairs and ("Tailscale Serve", "Invited user") in pairs


def test_owner_reaches_frontend_on_loopback_http(model_json):
    (flow,) = [f for f in model_json["dataflows"] if f["source"] == "Owner" and f["sink"] == "RoomStudio frontend"]
    assert flow["protocol"] == "HTTP" and not flow["encrypted"]


def test_project_threat_declares_its_own_stride(tmp_path):
    import json

    import pytm

    build = load_build_module()
    base = json.loads((Path(pytm.__file__).parent / "threatlib" / "threats.json").read_text(encoding="utf-8"))
    rs = dict(next(t for t in base if t["SID"] == "INP03"), SID="RS01", stride="E", description="Synthetic RS threat")
    lib = tmp_path / "lib.json"
    lib.write_text(json.dumps(base + [rs]), encoding="utf-8")
    tm = load_tm_module().build_model(lib)
    tm.resolve()
    rows = [f for f in build._findings_json(tm, base + [rs]) if f["sid"] == "RS01"]
    assert rows and {f["stride"] for f in rows} == {"E"}


def test_unmapped_prefix_without_declared_stride_fails_loudly():
    import pytest

    build = load_build_module()
    with pytest.raises(KeyError):
        build.stride_for("RS01")
    assert build.stride_for("RS01", "T") == "T"


def test_outputs_contain_no_absolute_paths(built_dir):
    for name in DETERMINISTIC:
        text = (built_dir / name).read_text(encoding="utf-8")
        for needle in ("/home/", "/tmp/", "C:\\", "/root/"):
            assert needle not in text, (name, needle)


def test_committed_outputs_are_current(tmp_path):
    load_build_module().main(tmp_path)
    for name in DETERMINISTIC:
        assert (tmp_path / name).read_bytes() == (MODEL_DIR / "out" / name).read_bytes(), (
            f"{name} is stale: run python threat-model/build.py threat-model/out"
        )


def test_outputs_use_lf_line_endings(built_dir):
    for name in DETERMINISTIC + ("dfd.svg",):
        assert b"\r\n" not in (built_dir / name).read_bytes(), name


def test_failed_render_leaves_out_dir_untouched(tmp_path, monkeypatch):
    import subprocess

    import pytest

    build = load_build_module()
    out = tmp_path / "out"
    out.mkdir()
    (out / "model.json").write_text("previous\n", encoding="utf-8")

    def fail(*args, **kwargs):
        raise subprocess.CalledProcessError(1, args[0])

    monkeypatch.setattr(build.subprocess, "run", fail)
    with pytest.raises(subprocess.CalledProcessError):
        build.main(out)
    assert sorted(p.name for p in out.iterdir()) == ["model.json"]
    assert (out / "model.json").read_text(encoding="utf-8") == "previous\n"
