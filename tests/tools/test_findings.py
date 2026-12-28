from datetime import date

import pytest
import yaml

from tools.findings import ID_RE, SHA_RE, FindingError, load_findings, parse_finding

VALID = {
    "id": "RS-001",
    "title": "t",
    "severity": "high",
    "status": "open",
    "found": "2026-12-19",
}


def write(tmp_path, name, front_matter: dict, body="Summary."):
    path = tmp_path / name
    path.write_text(f"---\n{yaml.safe_dump(front_matter)}---\n{body}\n", encoding="utf-8")
    return path


def test_parses_valid_finding(tmp_path):
    f = parse_finding(write(tmp_path, "RS-001.md", VALID))
    assert f.id == "RS-001" and f.severity == "high" and f.status == "open"
    assert f.found == date(2026, 12, 19) and f.body.strip() == "Summary."


def test_accepts_unquoted_yaml_date(tmp_path):
    p = tmp_path / "RS-001.md"
    p.write_text(
        "---\nid: RS-001\ntitle: t\nseverity: low\nstatus: open\nfound: 2026-12-19\n---\nx\n",
        encoding="utf-8",
    )
    assert parse_finding(p).found == date(2026, 12, 19)


def test_optional_fields_are_normalized(tmp_path):
    fm = {**VALID, "cwe": 79, "cvss": "CVSS:4.0/AV:N", "asvs": ["V5.1.1"], "api": ["API1:2023"]}
    f = parse_finding(write(tmp_path, "RS-001.md", fm))
    assert f.cwe == 79 and f.asvs == ("V5.1.1",) and f.api == ("API1:2023",)
    bare = parse_finding(write(tmp_path, "RS-001.md", VALID))
    assert bare.cwe is None and bare.asvs == () and bare.fixed_in is None


def test_id_must_match_filename(tmp_path):
    with pytest.raises(FindingError, match="RS-002"):
        parse_finding(write(tmp_path, "RS-002.md", VALID))


def test_rejects_malformed_id(tmp_path):
    with pytest.raises(FindingError, match="id"):
        parse_finding(write(tmp_path, "X-1.md", {**VALID, "id": "X-1"}))


def test_rejects_unknown_severity(tmp_path):
    with pytest.raises(FindingError, match="severity"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "severity": "severe"}))


def test_rejects_unknown_status(tmp_path):
    with pytest.raises(FindingError, match="status"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "status": "closed"}))


def test_fixed_requires_fixed_in(tmp_path):
    with pytest.raises(FindingError, match="fixed_in"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "status": "fixed"}))


def test_fixed_in_must_be_hex_sha(tmp_path):
    fm = {**VALID, "status": "fixed", "fixed_in": "nothex!"}
    with pytest.raises(FindingError, match="fixed_in"):
        parse_finding(write(tmp_path, "RS-001.md", fm))
    ok = parse_finding(write(tmp_path, "RS-001.md", {**fm, "fixed_in": "abc1234"}))
    assert ok.fixed_in == "abc1234"


def test_cvss_must_be_v4(tmp_path):
    with pytest.raises(FindingError, match="CVSS:4.0"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "cvss": "CVSS:3.1/AV:N"}))


def test_missing_front_matter_is_an_error(tmp_path):
    p = tmp_path / "RS-001.md"
    p.write_text("no front matter\n", encoding="utf-8")
    with pytest.raises(FindingError, match="RS-001.md"):
        parse_finding(p)


def test_missing_required_field(tmp_path):
    fm = {k: v for k, v in VALID.items() if k != "title"}
    with pytest.raises(FindingError, match="title"):
        parse_finding(write(tmp_path, "RS-001.md", fm))


def test_crlf_and_bom_are_accepted(tmp_path):
    p = write(tmp_path, "RS-001.md", VALID)
    p.write_bytes(b"\xef\xbb\xbf" + p.read_bytes().replace(b"\n", b"\r\n"))
    assert parse_finding(p).id == "RS-001"


def test_load_findings_skips_template(tmp_path):
    write(tmp_path, "RS-001.md", VALID)
    (tmp_path / "TEMPLATE.md").write_text("x")
    assert list(load_findings(tmp_path)) == ["RS-001"]


def test_rejects_id_with_trailing_newline(tmp_path):
    with pytest.raises(FindingError, match="must match RS-NNN"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "id": "RS-001\n"}))


def test_id_and_sha_patterns_are_exported():
    assert ID_RE.fullmatch("RS-001")
    assert not ID_RE.fullmatch("RS-001\n")
    assert not ID_RE.fullmatch("RS-0001")
    assert SHA_RE.fullmatch("abc1234") and SHA_RE.fullmatch("A" * 40)
    assert not SHA_RE.fullmatch("abc123") and not SHA_RE.fullmatch("a" * 41)


@pytest.mark.parametrize("raw", ["1234567", "0123456"])
def test_numeric_fixed_in_asks_to_quote(tmp_path, raw):
    p = tmp_path / "RS-001.md"
    p.write_text(
        "---\nid: RS-001\ntitle: t\nseverity: low\nstatus: fixed\nfound: 2026-12-19\n"
        f"fixed_in: {raw}\n---\nx\n",
        encoding="utf-8",
    )
    with pytest.raises(FindingError, match="quote it"):
        parse_finding(p)


def test_quoted_numeric_fixed_in_is_accepted(tmp_path):
    p = tmp_path / "RS-001.md"
    p.write_text(
        "---\nid: RS-001\ntitle: t\nseverity: low\nstatus: fixed\nfound: 2026-12-19\n"
        'fixed_in: "0123456"\n---\nx\n',
        encoding="utf-8",
    )
    assert parse_finding(p).fixed_in == "0123456"


def test_unclosed_front_matter_is_an_error(tmp_path):
    p = tmp_path / "RS-001.md"
    p.write_text("---\nid: RS-001\ntitle: t\n\n## Summary\n", encoding="utf-8")
    with pytest.raises(FindingError, match="front matter is not closed"):
        parse_finding(p)


def test_optional_fixed_date(tmp_path):
    f = parse_finding(write(tmp_path, "RS-001.md", {**VALID, "status": "fixed", "fixed_in": "abc1234", "fixed": "2026-12-20"}))
    assert f.fixed == date(2026, 12, 20)
    assert parse_finding(write(tmp_path, "RS-001.md", VALID)).fixed is None
    with pytest.raises(FindingError, match="'fixed'"):
        parse_finding(write(tmp_path, "RS-001.md", {**VALID, "fixed": "soon"}))


# ---- a withheld finding file is public on GitHub, so it may hold only the placeholder ----

WITHHELD = {**VALID, "title": "Withheld", "status": "withheld"}


@pytest.mark.parametrize("body", ["", "\n", "  \n\t\n"])
def test_withheld_placeholder_with_empty_body_is_valid(tmp_path, body):
    f = parse_finding(write(tmp_path, "RS-001.md", WITHHELD, body=body))
    assert f.status == "withheld" and f.title == "Withheld"


def test_withheld_accepts_empty_optional_fields(tmp_path):
    fm = {**WITHHELD, "cwe": None, "cvss": "", "asvs": [], "api": [], "advisory": None}
    assert parse_finding(write(tmp_path, "RS-001.md", fm, body="")).status == "withheld"


def test_withheld_rejects_a_real_title(tmp_path):
    fm = {**WITHHELD, "title": "SQL injection in /api/rooms"}
    with pytest.raises(FindingError, match="withheld.*title"):
        parse_finding(write(tmp_path, "RS-001.md", fm, body=""))


def test_withheld_rejects_a_body(tmp_path):
    with pytest.raises(FindingError, match="withheld.*body"):
        parse_finding(write(tmp_path, "RS-001.md", WITHHELD, body="## Summary\n\nThe API trusts any caller."))


@pytest.mark.parametrize(
    "field, value",
    [
        ("cwe", 89),
        ("cvss", "CVSS:4.0/AV:N/AC:L"),
        ("asvs", ["V5.1.1"]),
        ("api", ["API1:2023"]),
        ("advisory", "https://github.com/PetterRamstad/RoomStudio/security/advisories/GHSA-xxxx"),
    ],
)
def test_withheld_rejects_each_leaking_field(tmp_path, field, value):
    with pytest.raises(FindingError, match=f"withheld.*{field}"):
        parse_finding(write(tmp_path, "RS-001.md", {**WITHHELD, field: value}, body=""))
