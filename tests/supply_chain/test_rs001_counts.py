"""RS-001's advisory counts must agree with its pip-audit ignore list.

The ignore list is what CI actually allows; findings/RS-001.md is what readers see. Each
package section of the list opens with a "# <package> <version> (<count>)" comment. This test
checks every section's count against its IDs, against the finding's table, and the total
against the finding's text, so the two files cannot drift apart.
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
IGNORE = ROOT / "findings" / "RS-001.pip-audit-ignore.txt"
FINDING = ROOT / "findings" / "RS-001.md"

SECTION = re.compile(r"#\s*(?P<package>[A-Za-z0-9_.-]+)\s+(?P<version>\S+)\s+\((?P<count>\d+)\)\s*")

EXPECTED = {"pillow": 57, "starlette": 7, "python-dotenv": 1, "pytest": 1}
EXPECTED_TOTAL = 66


def _sections() -> dict[str, tuple[str, int, list[str]]]:
    """package -> (version, stated count, IDs), parsed as deps.yml does (CR and # comments dropped)."""
    sections: dict[str, tuple[str, int, list[str]]] = {}
    current = None
    for raw in IGNORE.read_text(encoding="utf-8").replace("\r", "").splitlines():
        header = SECTION.fullmatch(raw.strip())
        if header:
            current = header["package"].lower()
            assert current not in sections, f"section {current} appears twice"
            sections[current] = (header["version"], int(header["count"]), [])
            continue
        tokens = raw.split("#", 1)[0].split()
        if tokens:
            assert current is not None, f"ID {tokens[0]} comes before any package section"
            sections[current][2].append(tokens[0])
    return sections


def _finding_table() -> dict[str, tuple[str, int]]:
    """package -> (resolved version, unique advisories) from RS-001's Affected component table."""
    rows = {}
    for line in FINDING.read_text(encoding="utf-8").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) == 4 and cells[2].isdigit():
            rows[cells[0].lower()] = (cells[1].split()[0], int(cells[2]))
    return rows


def test_each_ignore_section_lists_as_many_ids_as_its_header_says():
    for package, (_version, count, ids) in _sections().items():
        assert len(ids) == count, f"{package}: header says {count}, list has {len(ids)} IDs"
        assert len(set(ids)) == len(ids), f"{package}: duplicate IDs"


def test_counts_are_the_ones_rs001_states():
    sections = _sections()
    assert {p: c for p, (_v, c, _ids) in sections.items()} == EXPECTED
    assert sum(len(ids) for _v, _c, ids in sections.values()) == EXPECTED_TOTAL


def test_finding_table_matches_the_ignore_list():
    sections = _sections()
    table = _finding_table()
    assert set(table) == set(sections)
    for package, (version, count) in table.items():
        assert (version, count) == sections[package][:2], package


def test_finding_text_states_the_same_total():
    text = FINDING.read_text(encoding="utf-8")
    assert f"Counting each advisory once gives {EXPECTED_TOTAL}." in text
    assert f"so there are now {EXPECTED_TOTAL}: {EXPECTED['pillow']} in Pillow" in text
