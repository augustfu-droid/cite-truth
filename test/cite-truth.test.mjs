import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBibtexEntry, normalizeArxivId, normalizeDoi, parseBibtex, parseInput, parsePlainCitations } from '../src/parser.mjs';
import { authorOverlap, classifyCitation, titleSimilarity } from '../src/matcher.mjs';
import { verifyBatch, verifyCitation } from '../src/verifier.mjs';
import { renderHtmlReport, REPORT_CSP } from '../src/report-html.mjs';
import { handleJsonRpc } from '../src/mcp-server.mjs';

test('parseBibtex handles nested braces, LaTeX accents, and multiple entry types', () => {
  const bib = `
@inproceedings{vaswani2017attention,
  title = {{Attention Is All You Need}},
  author = {Ashish Vaswani and Noam Shazeer and Niki Parmar},
  booktitle = {NeurIPS},
  year = {2017},
  eprint = {1706.03762}
}
@article{test2024,
  title = "M\\"{u}ller Graphs in {AI}",
  author = "Jane Doe",
  year = 2024,
  doi = {https://doi.org/10.1145/1234567.1234568}
}
`;
  const entries = parseBibtex(bib);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].key, 'vaswani2017attention');
  assert.equal(entries[0].title, 'Attention Is All You Need');
  assert.equal(entries[0].year, 2017);
  assert.equal(entries[0].arxivId, '1706.03762');
  assert.equal(entries[1].title, 'Muller Graphs in AI');
  assert.equal(entries[1].doi, '10.1145/1234567.1234568');
});

test('parsePlainCitations extracts numbered references, DOIs, arXiv IDs, and years', () => {
  const text = `
[1] Vaswani, A., Shazeer, N. (2017). "Attention Is All You Need." arXiv:1706.03762
2. He, K., Zhang, X. (2016). Deep Residual Learning for Image Recognition. https://doi.org/10.1109/CVPR.2016.90
`;
  const list = parsePlainCitations(text);
  assert.equal(list.length, 2);
  assert.equal(list[0].arxivId, '1706.03762');
  assert.equal(list[0].year, 2017);
  assert.equal(list[0].title, 'Attention Is All You Need.');
  assert.equal(list[1].doi, '10.1109/cvpr.2016.90');
  assert.equal(list[1].year, 2016);
});

test('normalizeDoi and normalizeArxivId clean URL wrappers and version suffixes', () => {
  assert.equal(normalizeDoi('https://dx.doi.org/10.1038/NATURE14539.'), '10.1038/nature14539');
  assert.equal(normalizeArxivId('https://arxiv.org/abs/1706.03762v7'), '1706.03762');
});

test('titleSimilarity and authorOverlap score exact and near matches accurately', () => {
  assert.equal(titleSimilarity('Attention Is All You Need', 'Attention is all you need!'), 1);
  assert.ok(titleSimilarity('Attention Is All You Need', 'Quantum Toaster Telepathy') < 0.2);
  assert.equal(authorOverlap(['Vaswani, A.', 'Noam Shazeer'], ['Ashish Vaswani', 'Noam Shazeer']), 1);
  assert.equal(authorOverlap(['Fakeauthor, Z.'], ['Ashish Vaswani']), 0);
});

test('verifyCitation returns VERIFIED on exact Crossref DOI match', async () => {
  const mockFetch = async (url) => {
    if (url.includes('api.crossref.org/works/10.1109')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          message: {
            DOI: '10.1109/cvpr.2016.90',
            title: ['Deep Residual Learning for Image Recognition'],
            author: [{ given: 'Kaiming', family: 'He' }, { given: 'Xiangyu', family: 'Zhang' }],
            published: { 'date-parts': [[2016]] },
            'container-title': ['CVPR'],
            'is-referenced-by-count': 150000,
          },
        }),
      };
    }
    return { ok: false, status: 404 };
  };

  const [cited] = parseInput('He, K. (2016). "Deep Residual Learning for Image Recognition". 10.1109/CVPR.2016.90');
  const res = await verifyCitation(cited, { fetchFn: mockFetch });
  assert.equal(res.verdict, 'VERIFIED');
  assert.equal(res.match.citations, 150000);
  assert.ok(res.correctedBibtex.includes('doi = {10.1109/cvpr.2016.90}'));
});

test('verifyCitation returns MISMATCH with field diffs and auto-fixed BibTeX on wrong year', async () => {
  const mockFetch = async (url) => {
    if (url.includes('api.crossref.org/works?query')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          message: {
            items: [{
              DOI: '10.48550/arxiv.1706.03762',
              title: ['Attention Is All You Need'],
              author: [{ given: 'Ashish', family: 'Vaswani' }],
              published: { 'date-parts': [[2017]] },
            }],
          },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ results: [] }) };
  };

  const [cited] = parseInput('@inproceedings{vas22, title={Attention Is All You Need}, author={Ashish Vaswani}, year={2022}}');
  const res = await verifyCitation(cited, { fetchFn: mockFetch });
  assert.equal(res.verdict, 'MISMATCH');
  assert.ok(res.diffs.some((d) => d.field === 'year' && d.cited === 2022 && d.official === 2017));
  assert.ok(res.correctedBibtex.includes('year = {2017}'));
});

test('verifyCitation flags fake DOI + fabricated title as SUSPECTED_HALLUCINATION', async () => {
  const mockFetch = async (url) => {
    if (url.includes('10.9999')) return { ok: false, status: 404 };
    if (url.includes('crossref')) return { ok: true, status: 200, json: async () => ({ message: { items: [] } }) };
    return { ok: true, status: 200, json: async () => ({ results: [] }) };
  };

  const [cited] = parseInput('@article{fake25, title={Quantum Toaster Telepathy in Recursive Clouds}, author={Z. Fakeauthor}, year={2025}, doi={10.9999/fake.2025}}');
  const res = await verifyCitation(cited, { fetchFn: mockFetch });
  assert.equal(res.verdict, 'SUSPECTED_HALLUCINATION');
  assert.ok(res.reasons.some((r) => r.includes('404')));
});

test('verifyCitation returns honest UNVERIFIED_NETWORK when all upstream APIs fail', async () => {
  const failingFetch = async () => { throw new Error('ECONNREFUSED'); };
  const [cited] = parseInput('Vaswani (2017). "Attention Is All You Need".');
  const res = await verifyCitation(cited, { fetchFn: failingFetch });
  assert.equal(res.verdict, 'UNVERIFIED_NETWORK');
});

test('verifyBatch, HTML report CSP, and stdio MCP server work end-to-end', async () => {
  const mockFetch = async (url) => {
    if (url.includes('export.arxiv.org')) {
      return {
        ok: true,
        status: 200,
        text: async () => `<feed><entry><id>http://arxiv.org/abs/1706.03762v7</id><title>Attention Is All You Need</title><published>2017-06-12T00:00:00Z</published><author><name>Ashish Vaswani</name></author></entry></feed>`,
      };
    }
    return { ok: true, status: 200, json: async () => ({ message: { items: [] }, results: [] }) };
  };

  const summary = await verifyBatch(parseInput('[1] Vaswani (2017). "Attention Is All You Need". arXiv:1706.03762'), { fetchFn: mockFetch });
  assert.equal(summary.counts.verified, 1);

  const html = renderHtmlReport(summary);
  assert.ok(html.includes(REPORT_CSP));
  assert.equal(/\son(?:click|load|error)=/i.test(html), false);

  const init = await handleJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'cite-truth');
  const call = await handleJsonRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'verify_citation', arguments: { citation: 'Vaswani (2017). "Attention Is All You Need". arXiv:1706.03762' } },
  }, { fetchFn: mockFetch });
  const resultObj = JSON.parse(call.result.content[0].text);
  assert.equal(resultObj.verdict, 'VERIFIED');
});

test('formatBibtexEntry produces valid clean BibTeX output', () => {
  const out = formatBibtexEntry({ key: 'k1', title: 'My Paper', authors: ['Alice Smith', 'Bob Lee'], year: 2025, doi: '10.1000/xyz' });
  assert.ok(out.includes('@article{k1,'));
  assert.ok(out.includes('author = {Alice Smith and Bob Lee},'));
  assert.ok(out.includes('doi = {10.1000/xyz},'));
});

test('renderHtmlReport supports print-ready Chinese academic report (lang: zh) with strict CSP', () => {
  const summary = {
    generatedAt: '2026-12-12T12:00:00Z',
    counts: { total: 2, verified: 1, mismatch: 0, suspectedHallucination: 1 },
    results: [
      {
        verdict: 'VERIFIED',
        cited: { title: 'Attention Is All You Need' },
        reasons: ['Matched official arXiv record.'],
        diffs: [],
        match: { source: 'arXiv', title: 'Attention Is All You Need', year: 2017, citations: 140000, doi: '10.48550/arXiv.1706.03762' },
        correctedBibtex: '@inproceedings{vaswani2017, title = {Attention Is All You Need}, year = {2017}}',
      },
      {
        verdict: 'SUSPECTED_HALLUCINATION',
        cited: { title: 'Quantum Toaster Telepathy' },
        reasons: ['DOI returned HTTP 404 across Crossref and OpenAlex.'],
        diffs: [],
        match: null,
        correctedBibtex: null,
      },
    ],
  };
  const html = renderHtmlReport(summary, { lang: 'zh' });
  assert.ok(html.includes('lang="zh-CN"'));
  assert.ok(html.includes(REPORT_CSP));
  assert.ok(html.includes('论文参考文献防 AI 幻觉核验报告'));
  assert.ok(html.includes('真实通过'));
  assert.ok(html.includes('疑似 AI 编造'));
  assert.ok(html.includes('@media print'));
  assert.equal(/\son(?:click|load|error)=/i.test(html), false);
});
