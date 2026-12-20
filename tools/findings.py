"""Findings registry: parse and validate findings/RS-NNN.md files."""

from __future__ import annotations

import datetime
import re
from dataclasses import dataclass
from pathlib import Path

import yaml

SEVERITIES = ("critical", "high", "medium", "low", "info")
STATUSES = ("open", "withheld", "fixed", "accepted")
# Use with .fullmatch(): "^...$" with .match() would accept a trailing newline.
ID_RE = re.compile(r"RS-[0-9]{3}")
SHA_RE = re.compile(r"[0-9a-fA-F]{7,40}")
_REQUIRED = ("id", "title", "severity", "status", "found")
# A withheld finding may carry only these placeholders (see _check_withheld_placeholder).
WITHHELD_TITLE = "Withheld"
WITHHELD_EMPTY_FIELDS = ("cwe", "cvss", "asvs", "api", "advisory")


class FindingError(ValueError):
    """A finding file is malformed or breaks a registry rule."""


@dataclass(frozen=True)
class Finding:
    id: str
    title: str
    severity: str
    status: str
    found: datetime.date
    cwe: int | None
    cvss: str | None
    asvs: tuple[str, ...]
    api: tuple[str, ...]
    fixed_in: str | None
    advisory: str | None
    body: str
    fixed: datetime.date | None = None


def _split_front_matter(path: Path, text: str) -> tuple[str, str]:
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        raise FindingError(f"{path.name}: missing front matter (file must start with ---)")
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            return "\n".join(lines[1:i]), "\n".join(lines[i + 1 :])
    raise FindingError(f"{path.name}: front matter is not closed with ---")


def _as_date(path: Path, value: object, field: str = "found") -> datetime.date:
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    if isinstance(value, str):
        try:
            return datetime.date.fromisoformat(value.strip())
        except ValueError:
            pass
    raise FindingError(f"{path.name}: field '{field}' must be a YYYY-MM-DD date, got {value!r}")


def _as_str_tuple(path: Path, field: str, value: object) -> tuple[str, ...]:
    if value is None:
        return ()
    if isinstance(value, (list, tuple)) and all(isinstance(v, str) for v in value):
        return tuple(value)
    raise FindingError(f"{path.name}: field '{field}' must be a list of strings")


def _optional_str(path: Path, field: str, value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        return value
    raise FindingError(f"{path.name}: field '{field}' must be a string")


def _check_withheld_placeholder(path: Path, data: dict, body: str) -> None:
    """A withheld finding's file is public on GitHub, so it may hold only the placeholder.

    The dashboard hides the details, but the Markdown source is published as it is. Until the
    fix lands, the real write-up lives in the private draft advisory (design spec section 9).
    """
    if data["title"] != WITHHELD_TITLE:
        raise FindingError(
            f"{path.name}: a withheld finding is public on GitHub, so its title must be the "
            f"placeholder {WITHHELD_TITLE!r}, got {data['title']!r}"
        )
    if body.strip():
        raise FindingError(
            f"{path.name}: a withheld finding is public on GitHub, so its body must be empty; "
            "keep the write-up in the private draft advisory until the fix lands"
        )
    for field in WITHHELD_EMPTY_FIELDS:
        if data.get(field) not in (None, "", []):
            raise FindingError(
                f"{path.name}: a withheld finding is public on GitHub, so field '{field}' "
                "must be absent or empty until the fix lands"
            )


def parse_finding(path: Path) -> Finding:
    path = Path(path)
    text = path.read_bytes().decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    raw_yaml, body = _split_front_matter(path, text)
    try:
        data = yaml.safe_load(raw_yaml)
    except yaml.YAMLError as exc:
        raise FindingError(f"{path.name}: invalid YAML front matter: {exc}") from exc
    if not isinstance(data, dict):
        raise FindingError(f"{path.name}: front matter must be a mapping")

    for field in _REQUIRED:
        if data.get(field) in (None, ""):
            raise FindingError(f"{path.name}: missing required field '{field}'")

    fid = data["id"]
    if not isinstance(fid, str) or not ID_RE.fullmatch(fid):
        raise FindingError(f"{path.name}: field 'id' must match RS-NNN, got {fid!r}")
    if fid != path.stem:
        raise FindingError(f"{path.name}: id {fid} does not match file name {path.stem}")
    if not isinstance(data["title"], str):
        raise FindingError(f"{path.name}: field 'title' must be a string")
    if data["severity"] not in SEVERITIES:
        raise FindingError(
            f"{path.name}: field 'severity' must be one of {', '.join(SEVERITIES)}, "
            f"got {data['severity']!r}"
        )
    if data["status"] not in STATUSES:
        raise FindingError(
            f"{path.name}: field 'status' must be one of {', '.join(STATUSES)}, "
            f"got {data['status']!r}"
        )

    if data["status"] == "withheld":
        _check_withheld_placeholder(path, data, body)

    cwe = data.get("cwe")
    if cwe is not None and (isinstance(cwe, bool) or not isinstance(cwe, int)):
        raise FindingError(f"{path.name}: field 'cwe' must be an integer")

    cvss = _optional_str(path, "cvss", data.get("cvss")) or None
    if cvss is not None and not cvss.startswith("CVSS:4.0/"):
        raise FindingError(f"{path.name}: field 'cvss' must start with CVSS:4.0/, got {cvss!r}")

    raw_fixed_in = data.get("fixed_in")
    if isinstance(raw_fixed_in, (int, float)) and not isinstance(raw_fixed_in, bool):
        raise FindingError(
            f"{path.name}: field 'fixed_in' must be a string, got the number {raw_fixed_in!r}; "
            "quote it (YAML reads all-digit or leading-zero SHAs as numbers)"
        )
    fixed_in = _optional_str(path, "fixed_in", raw_fixed_in)
    if fixed_in is not None:
        fixed_in = fixed_in.strip()
        if not SHA_RE.fullmatch(fixed_in):
            raise FindingError(
                f"{path.name}: field 'fixed_in' must be 7 to 40 hex characters, got {fixed_in!r}"
            )
    if data["status"] == "fixed" and fixed_in is None:
        raise FindingError(f"{path.name}: status 'fixed' requires field 'fixed_in'")

    return Finding(
        id=fid,
        title=data["title"],
        severity=data["severity"],
        status=data["status"],
        found=_as_date(path, data["found"]),
        cwe=cwe,
        cvss=cvss,
        asvs=_as_str_tuple(path, "asvs", data.get("asvs")),
        api=_as_str_tuple(path, "api", data.get("api")),
        fixed_in=fixed_in,
        advisory=_optional_str(path, "advisory", data.get("advisory")),
        body=body,
        fixed=_as_date(path, data["fixed"], "fixed") if data.get("fixed") is not None else None,
    )


def load_findings(directory: Path) -> dict[str, Finding]:
    findings: dict[str, Finding] = {}
    for path in sorted(Path(directory).glob("*.md")):
        if path.name == "TEMPLATE.md":
            continue
        finding = parse_finding(path)
        findings[finding.id] = finding
    return findings
