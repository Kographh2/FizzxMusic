import re
from urllib.parse import urlparse
from dataclasses import dataclass


@dataclass(frozen=True)
class Finding:
    value: str
    reason: str
    severity: str = "medium"


BLOCKED_HOST_PATTERNS = [
    r"(^|\.)doubleclick\.net$",
    r"(^|\.)googlesyndication\.com$",
    r"(^|\.)googleadservices\.com$",
    r"(^|\.)adservice\.google\.",
    r"(^|\.)adnxs\.com$",
    r"(^|\.)adsrvr\.org$",
    r"(^|\.)popads\.net$",
    r"(^|\.)popcash\.net$",
    r"(^|\.)taboola\.com$",
    r"(^|\.)outbrain\.com$",
    r"(^|\.)mgid\.com$",
    r"(^|\.)revcontent\.com$",
    r"(^|\.)trafficjunky\.net$",
    r"(^|\.)scorecardresearch\.com$",
]

SUSPICIOUS_PATH_PATTERNS = [
    r"/ads?([_/.-]|$)",
    r"/advert(s|ising)?([_/.-]|$)",
    r"/banner(s)?([_/.-]|$)",
    r"/popunder([_/.-]|$)",
    r"/tracking([_/.-]|$)",
    r"/tracker([_/.-]|$)",
    r"/analytics([_/.-]|$)",
    r"/pixel([_/.-]|$)",
    r"/beacon([_/.-]|$)",
]

SUSPICIOUS_HTML_PATTERNS = [
    (r"<script[^>]+src=['\"][^'\"]*(doubleclick|googlesyndication|adservice|popads|taboola|outbrain)[^'\"]*['\"]", "ad script injection", "high"),
    (r"<iframe[^>]+src=['\"][^'\"]*(doubleclick|adservice|popads|adnxs)[^'\"]*['\"]", "ad iframe injection", "high"),
    (r"window\.open\s*\(", "pop-up script", "medium"),
    (r"document\.write\s*\([^)]*<script", "document.write script injection", "high"),
]


def detect_url(value: str) -> Finding | None:
    value = value.strip()
    if not value:
        return None

    parsed = urlparse(value if "://" in value else f"https://{value}")
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()

    for pattern in BLOCKED_HOST_PATTERNS:
        if re.search(pattern, host, re.I):
            return Finding(value=value, reason=f"blocked host pattern: {pattern}", severity="high")

    combined = f"/{host}{path}"
    for pattern in SUSPICIOUS_PATH_PATTERNS:
        if re.search(pattern, combined, re.I):
            return Finding(value=value, reason=f"suspicious ad/tracker path: {pattern}", severity="medium")

    return None


def detect_html(html: str | None) -> list[Finding]:
    if not html:
        return []
    findings: list[Finding] = []
    for pattern, reason, severity in SUSPICIOUS_HTML_PATTERNS:
        for match in re.finditer(pattern, html, re.I | re.S):
            snippet = match.group(0)[:240]
            findings.append(Finding(value=snippet, reason=reason, severity=severity))
    return findings[:50]


def scan_payload(urls: list[str], html: str | None = None) -> list[Finding]:
    findings: list[Finding] = []
    for url in urls:
        finding = detect_url(url)
        if finding:
            findings.append(finding)
    findings.extend(detect_html(html))
    return findings[:100]
