# cite-truth — Catch AI-Hallucinated Citations & Fake DOIs

[![npm version](https://img.shields.io/npm/v/cite-truth.svg)](https://www.npmjs.com/package/cite-truth)
[![HOL Verified 100/100](https://img.shields.io/badge/HOL%20Awesome%20AI%20Plugins-100%2F100%20Verified-10b981)](https://github.com/hashgraph-online/awesome-ai-plugins/pull/1736)
[![Glama MCP](https://img.shields.io/badge/Glama-MCP%20Directory-6366f1)](https://glama.ai/mcp/servers/@augustfu-droid/cite-truth)
[![Free Web App](https://img.shields.io/badge/Browser%20App-Free%20%26%20Zero%20Install-f59e0b)](https://kestreldevtools.site/cite.html)

> **Verify BibTeX & references against official Crossref, OpenAlex, and arXiv APIs before you submit.**  
> Zero runtime dependencies · Free Browser App ([kestreldevtools.site/cite.html](https://kestreldevtools.site/cite.html)) · CLI + Auto-Fix `.bib` · Built-in stdio MCP Server

LLMs frequently hallucinate plausible-looking DOIs, swap publication years, or invent papers that do not exist. **`cite-truth`** cross-checks every citation against **Crossref**, **OpenAlex**, and **arXiv** and gives a clear traffic-light verdict:

- 🟢 **`VERIFIED`** — Confirmed via exact DOI/arXiv match or high-confidence title + author + year match (with real citation count & canonical link).
- 🟡 **`MISMATCH`** — Real paper found, but year, authors, or DOI is wrong — shows exact field diffs and generates auto-corrected BibTeX (`--fix`).
- 🔴 **`SUSPECTED_HALLUCINATION`** — DOI returns `404` and no matching paper exists across Crossref, OpenAlex, or arXiv.

## Quick Start

```bash
# Verify a single citation or DOI
npx cite-truth verify "Vaswani et al. (2017). Attention Is All You Need. arXiv:1706.03762"

# Audit a BibTeX or plain-text bibliography and export auto-fixed BibTeX + HTML report
npx cite-truth check refs.bib --fix cleaned.bib --html cite-report.html

# Output JSON (exits with code 1 if any suspected hallucination is found — ideal for CI!)
npx cite-truth check refs.bib --json

# Run as a stdio MCP server so Claude Code / Codex / Cursor self-check references
npx cite-truth mcp
```

## Try Free in Your Browser (Zero Install)

Paste your `.bib` or reference list directly at **[https://kestreldevtools.site/cite.html](https://kestreldevtools.site/cite.html)** (runs 100% client-side via official Crossref & OpenAlex CORS APIs).

## License

MIT — [Kestrel DevTools](https://kestreldevtools.site/)
