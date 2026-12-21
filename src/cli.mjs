import fs from 'node:fs';
import path from 'node:path';
import { parseInput } from './parser.mjs';
import { verifyBatch } from './verifier.mjs';
import { renderHtmlReport } from './report-html.mjs';
import { startMcpServer } from './mcp-server.mjs';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function printHelp() {
  console.log(`cite-truth v${VERSION} — Catch AI-Hallucinated Citations & Fake DOIs

Usage:
  cite-truth check <file.bib|refs.txt> [options]   Verify all citations in a file
  cite-truth verify "<citation or DOI>" [options]  Verify a single citation string
  cite-truth mcp                                   Start zero-dependency stdio MCP server

Options:
  --fix <out.bib>     Write verified & auto-corrected BibTeX entries to file
  --html <out.html>   Write strict-CSP HTML audit report to file
  --lang <en|zh>      Report language for --html output (default: en)
  --json              Output JSON report to stdout
  -v, --version       Print version
  -h, --help          Show help`);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = { command: 'help', target: null, fixPath: null, htmlPath: null, lang: 'en', json: false };
  if (args.length === 0) return opts;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { opts.command = 'help'; return opts; }
    if (a === '-v' || a === '--version') { opts.command = 'version'; return opts; }
    if (['check', 'verify', 'mcp'].includes(a) && opts.command === 'help') { opts.command = a; continue; }
    if (a === '--json') { opts.json = true; continue; }
    if (a === '--fix' && args[i + 1]) { opts.fixPath = args[++i]; continue; }
    if (a === '--html' && args[i + 1]) { opts.htmlPath = args[++i]; continue; }
    if (a === '--lang' && args[i + 1]) { opts.lang = args[++i].toLowerCase() === 'zh' ? 'zh' : 'en'; continue; }
    if (!a.startsWith('-') && !opts.target) { opts.target = a; continue; }
  }
  return opts;
}

function printTextReport(summary) {
  const c = summary.counts;
  console.log(`\ncite-truth v${VERSION} — Crossref + OpenAlex + arXiv Verification`);
  console.log(`Checked: ${c.total} | VERIFIED: ${c.verified} | MISMATCH: ${c.mismatch} | SUSPECTED HALLUCINATION: ${c.suspectedHallucination}`);
  console.log('─'.repeat(72));
  for (const r of summary.results) {
    const icon = r.verdict === 'VERIFIED' ? '[OK]  '
      : r.verdict === 'MISMATCH' ? '[WARN]'
      : r.verdict === 'SUSPECTED_HALLUCINATION' ? '[FAKE]'
      : '[NET] ';
    console.log(`${icon} ${r.verdict} — ${r.cited.title || r.cited.raw}`);
    for (const reason of r.reasons) console.log(`       ${reason}`);
    for (const d of r.diffs) console.log(`       diff(${d.field}): cited "${d.cited}" -> official "${d.official}"`);
    if (r.match?.url) console.log(`       link: ${r.match.url}${r.match.citations !== null ? ` (${r.match.citations} citations)` : ''}`);
  }
  console.log('');
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.command === 'help') { printHelp(); return; }
  if (opts.command === 'version') { console.log(VERSION); return; }
  if (opts.command === 'mcp') { startMcpServer(); return; }

  let rawText = '';
  if (opts.command === 'check') {
    if (!opts.target) { console.error('Missing file path. Run: cite-truth check refs.bib'); process.exit(2); }
    rawText = fs.readFileSync(path.resolve(opts.target), 'utf8');
  } else if (opts.command === 'verify') {
    if (!opts.target) { console.error('Missing citation string. Run: cite-truth verify "<citation>"'); process.exit(2); }
    rawText = opts.target;
  }

  const citations = parseInput(rawText);
  if (citations.length === 0) {
    console.error('No citations parsed from input.');
    process.exit(2);
  }

  const summary = await verifyBatch(citations);

  if (opts.fixPath) {
    const fixedEntries = summary.results.map((r) => r.correctedBibtex).filter(Boolean);
    fs.writeFileSync(path.resolve(opts.fixPath), fixedEntries.join('\n\n') + '\n', 'utf8');
  }
  if (opts.htmlPath) {
    fs.writeFileSync(path.resolve(opts.htmlPath), renderHtmlReport(summary, { lang: opts.lang }), 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    printTextReport(summary);
    if (opts.fixPath) console.log(`Cleaned BibTeX written to: ${opts.fixPath}`);
    if (opts.htmlPath) console.log(`HTML report written to: ${opts.htmlPath}`);
  }

  if (summary.counts.suspectedHallucination > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('cite-truth error:', err?.message || err);
  process.exit(1);
});
