/**
 * Pure deterministic citation matching & traffic-light verdict classifier.
 */
import { formatBibtexEntry } from './parser.mjs';

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(str) {
  return new Set(normalizeText(str).split(' ').filter((w) => w.length >= 2));
}

function bigrams(str) {
  const s = normalizeText(str).replace(/\s+/g, ' ');
  const out = new Set();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}

export function titleSimilarity(a, b) {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;

  const ta = tokenSet(na);
  const tb = tokenSet(nb);
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  const jaccard = union > 0 ? inter / union : 0;

  const ba = bigrams(na);
  const bb = bigrams(nb);
  let bInter = 0;
  for (const g of ba) if (bb.has(g)) bInter++;
  const dice = (ba.size + bb.size) > 0 ? (2 * bInter) / (ba.size + bb.size) : 0;

  return Number((0.6 * jaccard + 0.4 * dice).toFixed(4));
}

export function extractSurnames(authors) {
  const list = Array.isArray(authors) ? authors : [];
  const surnames = new Set();
  for (const raw of list) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    let last = '';
    if (clean.includes(',')) {
      last = clean.split(',')[0].trim();
    } else {
      const parts = clean.split(/\s+/).filter(Boolean);
      last = parts[parts.length - 1] || '';
    }
    const norm = last.toLowerCase().replace(/[^a-z]/g, '');
    if (norm.length >= 2) surnames.add(norm);
  }
  return surnames;
}

export function authorOverlap(citedAuthors, candAuthors) {
  const a = extractSurnames(citedAuthors);
  const b = extractSurnames(candAuthors);
  if (a.size === 0) return null; // no cited authors to compare
  if (b.size === 0) return 0;
  let hits = 0;
  for (const s of a) if (b.has(s)) hits++;
  return Number((hits / a.size).toFixed(4));
}

export function scoreMatch(cited, candidate) {
  const sim = titleSimilarity(cited.title, candidate.title);
  const auth = authorOverlap(cited.authors, candidate.authors);
  const yearDiff = (cited.year && candidate.year) ? Math.abs(cited.year - candidate.year) : null;
  const doiExact = Boolean(cited.doi && candidate.doi && cited.doi.toLowerCase() === candidate.doi.toLowerCase());
  const arxivExact = Boolean(cited.arxivId && candidate.arxivId && cited.arxivId === candidate.arxivId);

  let composite = sim;
  if (doiExact || arxivExact) composite = Math.max(composite, 0.95);
  if (auth !== null) composite = composite * 0.8 + auth * 0.2;
  if (yearDiff === 0) composite = Math.min(1, composite + 0.05);
  // Prefer canonical highly-cited works when title & author tie (e.g., original paper over later reprint)
  if (sim >= 0.85 && typeof candidate.citations === 'number' && candidate.citations > 0) {
    composite += Math.min(0.03, Math.log10(candidate.citations + 1) * 0.005);
  }

  return {
    titleSim: sim,
    authorOverlap: auth,
    yearDiff,
    doiExact,
    arxivExact,
    composite: Number(composite.toFixed(4)),
  };
}

export function classifyCitation(cited, candidates, meta = {}) {
  const { doiQueried = false, doiFound = false, networkErrors = 0, queriesAttempted = 0 } = meta;

  if ((!candidates || candidates.length === 0) && queriesAttempted > 0 && networkErrors >= queriesAttempted) {
    return {
      verdict: 'UNVERIFIED_NETWORK',
      confidence: 0,
      reasons: ['All upstream academic APIs failed or timed out; cannot verify without network access.'],
      diffs: [],
      match: null,
      correctedBibtex: null,
    };
  }

  const scored = (candidates || [])
    .map((c) => ({ candidate: c, score: scoreMatch(cited, c) }))
    .sort((a, b) => b.score.composite - a.score.composite);

  const best = scored[0] || null;
  if (!best) {
    return {
      verdict: 'SUSPECTED_HALLUCINATION',
      confidence: 0.92,
      reasons: [
        doiQueried && !doiFound ? `Provided DOI (${cited.doi}) returned 404 Not Found on Crossref.` : null,
        'No matching work found across Crossref, OpenAlex, or arXiv.',
      ].filter(Boolean),
      diffs: [],
      match: null,
      correctedBibtex: null,
    };
  }

  const { candidate, score } = best;
  const diffs = [];
  const reasons = [];

  if (doiQueried && !doiFound) {
    diffs.push({ field: 'doi', cited: cited.doi, official: candidate.doi || 'none' });
    reasons.push(`Provided DOI (${cited.doi}) returned 404 Not Found.`);
  }
  if (score.yearDiff !== null && score.yearDiff >= 2) {
    diffs.push({ field: 'year', cited: cited.year, official: candidate.year });
    reasons.push(`Year mismatch: cited ${cited.year}, official record is ${candidate.year}.`);
  }
  if (score.authorOverlap !== null && score.authorOverlap === 0 && cited.authors.length > 0 && candidate.authors.length > 0) {
    diffs.push({ field: 'authors', cited: cited.authors.slice(0, 3).join(', '), official: candidate.authors.slice(0, 3).join(', ') });
    reasons.push('Cited authors do not overlap with official author list.');
  }
  if (cited.title && score.titleSim < 0.70 && (score.doiExact || score.arxivExact)) {
    diffs.push({ field: 'title', cited: cited.title, official: candidate.title });
    reasons.push(`Title differs substantially from official record for this identifier (similarity ${(score.titleSim * 100).toFixed(0)}%).`);
  }

  const correctedBibtex = formatBibtexEntry({
    entryType: cited.entryType || 'article',
    key: cited.key || 'ref',
    title: candidate.title,
    authors: candidate.authors,
    year: candidate.year,
    venue: candidate.venue,
    doi: candidate.doi,
    arxivId: candidate.arxivId,
    url: candidate.url,
  });

  // Exact DOI or arXiv match
  if (score.doiExact || score.arxivExact) {
    if (diffs.length === 0) {
      return {
        verdict: 'VERIFIED',
        confidence: 0.99,
        reasons: [`Exact ${score.doiExact ? 'DOI' : 'arXiv'} match confirmed via ${candidate.source}.`],
        diffs: [],
        match: candidate,
        correctedBibtex,
      };
    }
    return {
      verdict: 'MISMATCH',
      confidence: 0.9,
      reasons,
      diffs,
      match: candidate,
      correctedBibtex,
    };
  }

  // Search-based match
  if (score.titleSim >= 0.85 && diffs.length === 0) {
    return {
      verdict: 'VERIFIED',
      confidence: Number(Math.min(0.98, 0.8 + score.titleSim * 0.18).toFixed(2)),
      reasons: [`High-confidence title & metadata match (${(score.titleSim * 100).toFixed(0)}%) via ${candidate.source}.`],
      diffs: [],
      match: candidate,
      correctedBibtex,
    };
  }

  if (score.titleSim >= 0.72 && (score.authorOverlap === null || score.authorOverlap > 0)) {
    return {
      verdict: 'MISMATCH',
      confidence: 0.82,
      reasons: reasons.length ? reasons : [`Close title match (${(score.titleSim * 100).toFixed(0)}%) with metadata discrepancies.`],
      diffs,
      match: candidate,
      correctedBibtex,
    };
  }

  return {
    verdict: 'SUSPECTED_HALLUCINATION',
    confidence: 0.88,
    reasons: [
      doiQueried && !doiFound ? `Provided DOI (${cited.doi}) returned 404 Not Found.` : null,
      `Best candidate across Crossref/OpenAlex/arXiv only matched ${(score.titleSim * 100).toFixed(0)}% of the title.`,
    ].filter(Boolean),
    diffs,
    match: score.titleSim >= 0.35 ? candidate : null,
    correctedBibtex: null,
  };
}
