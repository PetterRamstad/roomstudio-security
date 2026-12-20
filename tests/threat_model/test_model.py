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


def test_outputs_are_deterministic(tmp_path):
    tm_module = load_tm_module()
    lib = MODEL_DIR / "threats-extra.json"
    import pytm
    library = Path(pytm.__file__).parent / "threatlib" / "threats.json"
    first = tm_module.build_model(library)
    dot1 = first.dfd()
    second = tm_module.build_model(library)  # TM.reset() runs inside
    assert dot1 == second.dfd()
    assert lib.read_text(encoding="utf-8").strip() == "[]"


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
