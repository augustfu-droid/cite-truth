/**
 * Zero-dependency BibTeX & plain-text citation parser + clean BibTeX serializer.
 */

const DOI_RE = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/;
const ARXIV_RE = /(?:arXiv:\s*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5}(?:v\d+)?)/i;
const YEAR_RE = /\b(19\d{2}|20\d{2})\b/;

export function cleanLatex(str) {
  if (!str) return '';
  return String(str)
    .replace(/\\["'`^~=.uvHcdbtr]\{?([A-Za-z])\}?/g, '$1')
    .replace(/\\&/g, '&')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDoi(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;)\]]+$/, '');
  const m = cleaned.match(DOI_RE);
  return m ? m[1].toLowerCase() : null;
}

export function normalizeArxivId(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(ARXIV_RE) || s.match(/^(\d{4}\.\d{4,5}(?:v\d+)?)$/);
  return m ? m[1].replace(/v\d+$/i, '') : null;
}

function parseBibFields(body) {
  const fields = {};
  let i = 0;
  const n = body.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(body[i])) i++;
    if (i >= n) break;
    const keyStart = i;
    while (i < n && /[A-Za-z0-9_-]/.test(body[i])) i++;
    const key = body.slice(keyStart, i).toLowerCase();
    while (i < n && /\s/.test(body[i])) i++;
    if (body[i] !== '=') {
      while (i < n && body[i] !== ',') i++;
      continue;
    }
    i++; // skip '='
    while (i < n && /\s/.test(body[i])) i++;
    let val = '';
    if (body[i] === '{') {
      let depth = 0;
      const start = i + 1;
      while (i < n) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') {
          depth--;
          if (depth === 0) {
            val = body.slice(start, i);
            i++;
            break;
          }
        }
        i++;
      }
    } else if (body[i] === '"') {
      i++;
      const start = i;
      while (i < n && !(body[i] === '"' && body[i - 1] !== '\\')) i++;
      val = body.slice(start, i);
      if (body[i] === '"') i++;
    } else {
      const start = i;
      while (i < n && body[i] !== ',' && body[i] !== '\n') i++;
      val = body.slice(start, i).trim();
    }
    if (key) fields[key] = cleanLatex(val);
  }
  return fields;
}

export function parseBibtex(text) {
  const entries = [];
  if (typeof text !== 'string') return entries;
  let i = 0;
  const n = text.length;

  while (i < n) {
    const at = text.indexOf('@', i);
    if (at === -1) break;
    let p = at + 1;
    while (p < n && /[A-Za-z]/.test(text[p])) p++;
    const entryType = text.slice(at + 1, p).toLowerCase();
    while (p < n && /\s/.test(text[p])) p++;
    const open = text[p];
    if (open !== '{' && open !== '(') { i = p + 1; continue; }
    const close = open === '{' ? '}' : ')';
    let depth = 0;
    const blockStart = p + 1;
    while (p < n) {
      if (text[p] === open) depth++;
      else if (text[p] === close) {
        depth--;
        if (depth === 0) break;
      }
      p++;
    }
    const block = text.slice(blockStart, p);
    i = p + 1;

    if (!entryType || ['comment', 'preamble', 'string'].includes(entryType)) continue;
    const comma = block.indexOf(',');
    if (comma === -1) continue;
    const key = block.slice(0, comma).trim();
    const fields = parseBibFields(block.slice(comma + 1));

    const yearMatch = (fields.year || '').match(YEAR_RE);
    const authors = fields.author
      ? fields.author.split(/\s+and\s+/i).map((a) => a.trim()).filter(Boolean)
      : [];

    entries.push({
      format: 'bibtex',
      entryType,
      key,
      raw: text.slice(at, i).trim(),
      title: fields.title || '',
      authors,
      year: yearMatch ? Number(yearMatch[1]) : null,
      doi: normalizeDoi(fields.doi || fields.url),
      arxivId: normalizeArxivId(fields.eprint || fields.arxiv || fields.url),
      venue: fields.journal || fields.booktitle || fields.publisher || '',
    });
  }
  return entries;
}

export function parsePlainCitations(text) {
  if (typeof text !== 'string') return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 8 && !l.startsWith('#'));

  return lines.map((line, idx) => {
    const cleaned = line.replace(/^(?:\[\d+\]|\d+[.)]|[-*•])\s*/, '').trim();
    const doi = normalizeDoi(cleaned);
    const arxivId = normalizeArxivId(cleaned);
    const yearMatch = cleaned.match(/\((\d{4})\)/) || cleaned.match(YEAR_RE);
    const year = yearMatch ? Number(yearMatch[1]) : null;

    // Heuristic extraction of quoted title or post-year title segment
    let title = '';
    const quoted = cleaned.match(/["“]([^"”]{8,})["”]/);
    if (quoted) {
      title = quoted[1].trim();
    } else {
      const noUrls = cleaned
        .replace(/https?:\/\/\S+/g, '')
        .replace(DOI_RE, '')
        .replace(ARXIV_RE, '')
        .replace(/\bdoi:\s*/gi, '')
        .trim();
      const parts = noUrls.split(/\.\s+/).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        // Pick longest non-year segment after author segment
        const afterAuthor = parts.slice(1).filter((p) => !/^\(?\d{4}\)?$/.test(p));
        title = (afterAuthor[0] || parts[0]).replace(/\.$/, '').trim();
      } else {
        title = noUrls.replace(/\(\d{4}\)/g, '').replace(YEAR_RE, '').replace(/^[,.\s-]+|[,.\s-]+$/g, '').trim();
      }
    }

    // Extract rough author prefix before year or first period
    let authors = [];
    const authorPrefix = cleaned.split(/\(\d{4}\)|\.\s+/)[0] || '';
    if (authorPrefix && authorPrefix.length < 140 && !DOI_RE.test(authorPrefix) && authorPrefix !== title) {
      authors = authorPrefix
        .replace(/\bet\s+al\.?/gi, '')
        .split(/[,;&]|\band\b/i)
        .map((a) => a.trim())
        .filter((a) => a.length >= 2 && !/^\d+$/.test(a));
    }

    return {
      format: 'plain',
      entryType: 'article',
      key: `ref${idx + 1}`,
      raw: line,
      title,
      authors,
      year,
      doi,
      arxivId,
      venue: '',
    };
  });
}

export function parseInput(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  if (/@[A-Za-z]+\s*[{(]/.test(text)) {
    const bib = parseBibtex(text);
    if (bib.length > 0) return bib;
  }
  return parsePlainCitations(text);
}

export function formatBibtexEntry(entry) {
  const type = entry.entryType || 'article';
  const key = entry.key || 'ref';
  const lines = [`@${type}{${key},`];
  if (entry.title) lines.push(`  title = {${entry.title}},`);
  if (Array.isArray(entry.authors) && entry.authors.length > 0) {
    lines.push(`  author = {${entry.authors.join(' and ')}},`);
  }
  if (entry.year) lines.push(`  year = {${entry.year}},`);
  if (entry.venue) lines.push(`  journal = {${entry.venue}},`);
  if (entry.doi) lines.push(`  doi = {${entry.doi}},`);
  if (entry.arxivId) lines.push(`  eprint = {${entry.arxivId}},`);
  if (entry.url) lines.push(`  url = {${entry.url}},`);
  lines.push('}');
  return lines.join('\n');
}
