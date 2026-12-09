# Security Policy

## Scope & Privacy Guarantee
`cite-truth` queries only official public academic metadata APIs (`api.crossref.org`, `api.openalex.org`, and `export.arxiv.org`) with citation strings/DOIs you explicitly provide.
- Zero runtime npm dependencies, zero analytics, zero third-party tracking.
- Generated HTML reports enforce strict Content Security Policy (`default-src 'none'; style-src 'unsafe-inline';`) with zero inline JavaScript.

## Reporting a Vulnerability
Please report suspected security issues via GitHub Security Advisories at `https://github.com/augustfu-droid/cite-truth/security/advisories/new`.
