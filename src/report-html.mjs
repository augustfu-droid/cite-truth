/**
 * Self-contained, Zero-PII, strict-CSP HTML audit report for cite-truth.
 * Supports English (`lang: 'en'`, default) and print-ready Chinese (`lang: 'zh'`) academic reports.
 */

export const REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const I18N = {
  en: {
    htmlLang: 'en',
    title: 'CiteTruth — Citation & BibTeX Verification Report',
    heading: 'CiteTruth — Citation Verification Report',
    subtitlePrefix: 'Generated',
    subtitleSuffix: 'Verified against Crossref, OpenAlex & arXiv',
    kpiTotal: 'Total Checked',
    kpiVerified: 'Verified',
    kpiMismatch: 'Mismatch (Fixable)',
    kpiFake: 'Suspected Hallucination',
    labels: {
      VERIFIED: 'VERIFIED',
      MISMATCH: 'MISMATCH (FIXABLE)',
      SUSPECTED_HALLUCINATION: 'SUSPECTED HALLUCINATION',
      UNVERIFIED_NETWORK: 'NETWORK UNVERIFIED',
    },
    officialMatch: 'Official match',
    citationsUnit: 'citations',
    citedWord: 'cited',
    officialWord: 'official',
    cleanedBibtex: 'Cleaned BibTeX',
    footer: 'CiteTruth · Zero-PII Local Academic Citation Verifier · Official Crossref / OpenAlex / arXiv APIs',
  },
  zh: {
    htmlLang: 'zh-CN',
    title: 'CiteTruth — 论文参考文献防 AI 幻觉核验报告',
    heading: 'CiteTruth 论文参考文献防 AI 幻觉核验报告',
    subtitlePrefix: '生成时间',
    subtitleSuffix: '数据来源：Crossref / OpenAlex / arXiv 官方学术数据库逐条比对',
    kpiTotal: '核验总条数',
    kpiVerified: '✅ 真实通过',
    kpiMismatch: '⚠️ 信息偏差（可修复）',
    kpiFake: '🚨 疑似 AI 编造',
    labels: {
      VERIFIED: '✅ 真实通过',
      MISMATCH: '⚠️ 信息偏差（可修复）',
      SUSPECTED_HALLUCINATION: '🚨 疑似 AI 编造',
      UNVERIFIED_NETWORK: '🌐 网络未核验',
    },
    officialMatch: '官方数据库匹配',
    citationsUnit: '次引用',
    citedWord: '原文引用',
    officialWord: '官方记录',
    cleanedBibtex: '查看已自动修正的标准 BibTeX',
    footer: 'CiteTruth 学术文献核验报告 · 100% 本地比对零隐私留存 · 可直接浏览器打印另存为 PDF',
  },
};

export function renderHtmlReport(summary, { lang = 'en' } = {}) {
  const t = I18N[lang === 'zh' ? 'zh' : 'en'];
  const c = summary.counts || {};
  const cards = (summary.results || []).map((r) => {
    const cls = r.verdict === 'VERIFIED' ? 'v-ok'
      : r.verdict === 'MISMATCH' ? 'v-warn'
      : r.verdict === 'SUSPECTED_HALLUCINATION' ? 'v-bad'
      : 'v-net';
    const label = t.labels[r.verdict] || t.labels.UNVERIFIED_NETWORK;

    const diffsHtml = (r.diffs || []).length > 0
      ? `<ul>${r.diffs.map((d) => `<li><strong>${esc(d.field)}</strong>: ${t.citedWord} <code>${esc(d.cited)}</code> &rarr; ${t.officialWord} <code>${esc(d.official)}</code></li>`).join('')}</ul>`
      : '';

    const matchHtml = r.match
      ? `<div class="meta">${t.officialMatch} (${esc(r.match.source)}): <strong>${esc(r.match.title)}</strong> (${esc(r.match.year || '?')})${r.match.citations !== null && r.match.citations !== undefined ? ` · ${r.match.citations} ${t.citationsUnit}` : ''}${r.match.doi ? ` · DOI: <code>${esc(r.match.doi)}</code>` : ''}</div>`
      : '';

    const bibHtml = r.correctedBibtex
      ? `<details open><summary>${t.cleanedBibtex}</summary><pre>${esc(r.correctedBibtex)}</pre></details>`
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
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(t.title)}</title>
<style>
:root{--bg:#0b0f19;--card:#121a2b;--border:#24324d;--text:#e6edf7;--muted:#8ba0bf;--cyan:#38bdf8}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",Roboto,sans-serif;font-size:14px;line-height:1.55}
.wrap{max-width:1020px;margin:0 auto;padding:28px 20px 60px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:16px 0}
.card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:15px;margin-bottom:12px;break-inside:avoid}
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
pre{padding:10px;overflow-x:auto;font-size:12px;white-space:pre-wrap}
details summary{cursor:pointer;color:var(--cyan);margin-top:8px;font-size:13px}
footer{margin-top:24px;padding-top:12px;border-top:1px solid var(--border);color:var(--muted);font-size:12px;text-align:center}
@media print{
  body{background:#fff;color:#0f172a}
  .card{background:#fff;border-color:#cbd5e1}
  .muted{color:#475569}
  code,pre{background:#f1f5f9;color:#0f172a}
  .v-ok{background:#dcfce7;color:#166534;border-color:#86efac}
  .v-warn{background:#fef3c7;color:#92400e;border-color:#fcd34d}
  .v-bad{background:#fee2e2;color:#991b1b;border-color:#fca5a5}
}
</style>
</head>
<body>
<div class="wrap">
  <h1>${esc(t.heading)}</h1>
  <div class="muted">${t.subtitlePrefix} ${esc(summary.generatedAt)} · ${t.subtitleSuffix}</div>
  <div class="grid">
    <div class="card"><div class="muted">${t.kpiTotal}</div><div class="kpi">${c.total || 0}</div></div>
    <div class="card"><div class="muted">${t.kpiVerified}</div><div class="kpi" style="color:#4ade80">${c.verified || 0}</div></div>
    <div class="card"><div class="muted">${t.kpiMismatch}</div><div class="kpi" style="color:#fbbf24">${c.mismatch || 0}</div></div>
    <div class="card"><div class="muted">${t.kpiFake}</div><div class="kpi" style="color:#f87171">${c.suspectedHallucination || 0}</div></div>
  </div>
  ${cards}
  <footer>${esc(t.footer)}</footer>
</div>
</body>
</html>`;
}
