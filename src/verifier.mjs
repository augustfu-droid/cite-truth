/**
 * Tri-source official public academic API verifier: Crossref + OpenAlex + arXiv.
 * Zero scraping, polite User-Agent, injectable fetchFn for offline unit testing.
 */
import { normalizeArxivId, normalizeDoi } from './parser.mjs';
import { classifyCitation } from './matcher.mjs';

const USER_AGENT = 'CiteTruth/1.0 (+https://kestreldevtools.site/cite.html)';

async function fetchWithTimeout(fetchFn, url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    return await fetchFn(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json, application/atom+xml' },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function mapCrossrefItem(item) {
  if (!item || typeof item !== 'object') return null;
  const title = Array.isArray(item.title) ? item.title[0] : (item.title || '');
  const doi = normalizeDoi(item.DOI);
  if (!title && !doi) return null;
  const dateParts = item.published?.['date-parts']?.[0]
    || item['published-online']?.['date-parts']?.[0]
    || item['published-print']?.['date-parts']?.[0]
    || item.issued?.['date-parts']?.[0];
  const year = Array.isArray(dateParts) && Number.isInteger(dateParts[0]) ? dateParts[0] : null;
  const authors = Array.isArray(item.author)
    ? item.author.map((a) => [a.given, a.family].filter(Boolean).join(' ') || a.name || '').filter(Boolean)
    : [];
  const venue = Array.isArray(item['container-title']) ? (item['container-title'][0] || '') : (item['container-title'] || '');
  return {
    source: 'Crossref',
    title: String(title).replace(/\s+/g, ' ').trim(),
    authors,
    year,
    doi,
    arxivId: null,
    venue,
    citations: typeof item['is-referenced-by-count'] === 'number' ? item['is-referenced-by-count'] : null,
    url: doi ? `https://doi.org/${doi}` : (item.URL || null),
  };
}

function mapOpenAlexWork(w) {
  if (!w || typeof w !== 'object') return null;
  const title = w.title || w.display_name || '';
  const doi = normalizeDoi(w.doi || w.ids?.doi);
  if (!title && !doi) return null;
  const authors = Array.isArray(w.authorships)
    ? w.authorships.map((a) => a?.author?.display_name || a?.raw_author_name || '').filter(Boolean)
    : [];
  return {
    source: 'OpenAlex',
    title: String(title).replace(/\s+/g, ' ').trim(),
    authors,
    year: typeof w.publication_year === 'number' ? w.publication_year : null,
    doi,
    arxivId: normalizeArxivId(w.ids?.arxiv),
    venue: w.primary_location?.source?.display_name || '',
    citations: typeof w.cited_by_count === 'number' ? w.cited_by_count : null,
    url: doi ? `https://doi.org/${doi}` : (w.primary_location?.landing_page_url || w.id || null),
  };
}

function parseArxivAtom(xml) {
  if (typeof xml !== 'string') return [];
  const entries = [];
  const blocks = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  for (const b of blocks) {
    const idRaw = (b.match(/<id>([\s\S]*?)<\/id>/) || [])[1] || '';
    const titleRaw = (b.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    const pubRaw = (b.match(/<published>([\s\S]*?)<\/published>/) || [])[1] || '';
    const authors = [...b.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)]
      .map((m) => m[1].replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const arxivId = normalizeArxivId(idRaw);
    const title = titleRaw.replace(/\s+/g, ' ').trim();
    const yearMatch = pubRaw.match(/^(\d{4})/);
    if (!title && !arxivId) continue;
    entries.push({
      source: 'arXiv',
      title,
      authors,
      year: yearMatch ? Number(yearMatch[1]) : null,
      doi: null,
      arxivId,
      venue: 'arXiv preprint',
      citations: null,
      url: arxivId ? `https://arxiv.org/abs/${arxivId}` : idRaw.trim(),
    });
  }
  return entries;
}

export async function verifyCitation(cited, opts = {}) {
  const fetchFn = opts.fetchFn || globalThis.fetch;
  const timeoutMs = opts.timeoutMs || 10000;
  const candidates = [];
  let doiQueried = false;
  let doiFound = false;
  let queriesAttempted = 0;
  let networkErrors = 0;

  // 1. Exact DOI lookup on Crossref
  if (cited.doi) {
    doiQueried = true;
    queriesAttempted++;
    try {
      const res = await fetchWithTimeout(fetchFn, `https://api.crossref.org/works/${encodeURIComponent(cited.doi)}`, timeoutMs);
      if (res.ok) {
        const json = await res.json();
        const mapped = mapCrossrefItem(json?.message);
        if (mapped) {
          doiFound = true;
          candidates.push(mapped);
        }
      } else if (res.status !== 404) {
        networkErrors++;
      }
    } catch {
      networkErrors++;
    }
  }

  // 2. Exact arXiv lookup
  if (cited.arxivId && !doiFound) {
    queriesAttempted++;
    try {
      const res = await fetchWithTimeout(fetchFn, `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(cited.arxivId)}`, timeoutMs);
      if (res.ok) {
        const xml = await res.text();
        candidates.push(...parseArxivAtom(xml));
      } else {
        networkErrors++;
      }
    } catch {
      networkErrors++;
    }
  }

  // 3. Bibliographic search on Crossref + OpenAlex if not yet exact-matched
  const queryText = [cited.title, cited.authors?.[0] || '', cited.year || ''].filter(Boolean).join(' ').trim();
  if (!doiFound && queryText.length >= 4) {
    queriesAttempted++;
    try {
      const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(queryText)}&rows=3`;
      const res = await fetchWithTimeout(fetchFn, url, timeoutMs);
      if (res.ok) {
        const json = await res.json();
        for (const item of json?.message?.items || []) {
          const m = mapCrossrefItem(item);
          if (m) candidates.push(m);
        }
      } else {
        networkErrors++;
      }
    } catch {
      networkErrors++;
    }

    queriesAttempted++;
    try {
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(cited.title || queryText)}&per-page=3`;
      const res = await fetchWithTimeout(fetchFn, url, timeoutMs);
      if (res.ok) {
        const json = await res.json();
        for (const w of json?.results || []) {
          const m = mapOpenAlexWork(w);
          if (m) candidates.push(m);
        }
      } else {
        networkErrors++;
      }
    } catch {
      networkErrors++;
    }
  }

  const verdict = classifyCitation(cited, candidates, {
    doiQueried,
    doiFound,
    networkErrors,
    queriesAttempted,
  });

  return { cited, ...verdict };
}

export async function verifyBatch(citations, opts = {}) {
  const concurrency = Math.max(1, Math.min(3, Number(opts.concurrency) || 2));
  const results = new Array(citations.length);
  let cursor = 0;

  async function worker() {
    while (cursor < citations.length) {
      const idx = cursor++;
      results[idx] = await verifyCitation(citations[idx], opts);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, citations.length) }, () => worker()));

  const counts = {
    total: results.length,
    verified: results.filter((r) => r.verdict === 'VERIFIED').length,
    mismatch: results.filter((r) => r.verdict === 'MISMATCH').length,
    suspectedHallucination: results.filter((r) => r.verdict === 'SUSPECTED_HALLUCINATION').length,
    unverifiedNetwork: results.filter((r) => r.verdict === 'UNVERIFIED_NETWORK').length,
  };

  return {
    generatedAt: new Date().toISOString(),
    counts,
    results,
  };
}
