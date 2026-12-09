/**
 * Self-contained, Zero-PII, strict-CSP HTML audit report for cite-truth.
 */

export const REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderHtmlReport(summary) {
  const c = summary.counts || {};
  const cards = (summary.results || []).map((r) => {
    const cls = r.verdict === 'VERIFIED' ? 'v-ok'
      : r.verdict === 'MISMATCH' ? 'v-warn'
      : r.verdict === 'SUSPECTED_HALLUCINATION' ? 'v-bad'
      : 'v-net';
    const label = r.verdict === 'VERIFIED' ? 'VERIFIED'
      : r.verdict === 'MISMATCH' ? 'MISMATCH (FIXABLE)'
      : r.verdict === 'SUSPECTED_HALLUCINATION' ? 'SUSPECTED HALLUCINATION'
      : 'NETWORK UNVERIFIED';

    const diffsHtml = (r.diffs || []).length > 0
      ? `<ul>${r.diffs.map((d) => `<li><strong>${esc(d.field)}</strong>: cited <code>${esc(d.cited)}</code> &rarr; official <code>${esc(d.official)}</code></li>`).join('')}</ul>`
      : '';

    const matchHtml = r.match
      ? `<div class="meta">Official match (${esc(r.match.source)}): <strong>${esc(r.match.title)}</strong> (${esc(r.match.year || '?')})${r.match.citations !== null ? ` · ${r.match.citations} citations` : ''}${r.match.doi ? ` · DOI: <code>${esc(r.match.doi)}</code>` : ''}</div>`
      : '';

    const bibHtml = r.correctedBibtex
      ? `<details><summary>Cleaned BibTeX</summary><pre>${esc(r.correctedBibtex)}</pre></details>`
      : '';

    return `<div class="card">
      <div class="top"><span class="pill ${cls}">${label}</span> <strong>${esc(r.cited.title || r.cited.raw)}</strong></div>
      <div class="muted">${esc((r.reasons || []).join(' '))}</div>
      ${matchHtml}
      ${diffsHtml}
      ${bibHtml}
    </div>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>CiteTruth — Citation &amp; BibTeX Verification Report</title>
<style>
:root{--bg:#0b0f19;--card:#121a2b;--border:#24324d;--text:#e6edf7;--muted:#8ba0bf;--cyan:#38bdf8}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.5}
.wrap{max-width:1020px;margin:0 auto;padding:28px 20px 60px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:16px 0}
.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:15px;margin-bottom:12px}
.kpi{font-size:26px;font-weight:700;margin-top:4px}
.top{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
.pill{padding:2px 9px;border-radius:99px;font-size:11px;font-weight:700}
.v-ok{background:rgba(34,197,94,.2);color:#86efac;border:1px solid rgba(34,197,94,.45)}
.v-warn{background:rgba(245,158,11,.2);color:#fcd34d;border:1px solid rgba(245,158,11,.45)}
.v-bad{background:rgba(239,68,68,.2);color:#fca5a5;border:1px solid rgba(239,68,68,.45)}
.v-net{background:#1e293b;color:#cbd5e1;border:1px solid var(--border)}
.muted{color:var(--muted);font-size:13px}
.meta{margin-top:6px;font-size:13px}
code,pre{background:#0f172a;border-radius:6px;color:#7dd3fc}
code{padding:1px 5px}
pre{padding:10px;overflow-x:auto;font-size:12px}
details summary{cursor:pointer;color:var(--cyan);margin-top:8px;font-size:13px}
</style>
</head>
<body>
<div class="wrap">
  <h1>CiteTruth — Citation Verification Report</h1>
  <div class="muted">Generated ${esc(summary.generatedAt)} · Verified against Crossref, OpenAlex &amp; arXiv</div>
  <div class="grid">
    <div class="card"><div class="muted">Total Checked</div><div class="kpi">${c.total || 0}</div></div>
    <div class="card"><div class="muted">Verified</div><div class="kpi" style="color:#4ade80">${c.verified || 0}</div></div>
    <div class="card"><div class="muted">Mismatch (Fixable)</div><div class="kpi" style="color:#fbbf24">${c.mismatch || 0}</div></div>
    <div class="card"><div class="muted">Suspected Hallucination</div><div class="kpi" style="color:#f87171">${c.suspectedHallucination || 0}</div></div>
  </div>
  ${cards}
</div>
</body>
</html>`;
}
