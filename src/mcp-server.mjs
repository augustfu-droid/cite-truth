/**
 * Zero-dependency stdio MCP server for cite-truth (`npx cite-truth mcp`).
 * Allows AI agents (Claude Code, Codex, Cursor) to verify citations before returning them.
 */
import { parseInput } from './parser.mjs';
import { verifyBatch } from './verifier.mjs';

const SERVER_INFO = { name: 'cite-truth', version: '1.0.0' };

const TOOLS = [
  {
    name: 'verify_citation',
    description: 'Verify a single citation string, BibTeX entry, DOI, or arXiv ID against Crossref, OpenAlex, and arXiv to catch AI hallucinations.',
    inputSchema: {
      type: 'object',
      properties: {
        citation: { type: 'string', description: 'Citation text, BibTeX entry, DOI (10.xxxx/...), or arXiv ID.' },
      },
      required: ['citation'],
      additionalProperties: false,
    },
  },
  {
    name: 'audit_bibtex',
    description: 'Batch-verify a BibTeX or plain-text bibliography against Crossref, OpenAlex, and arXiv, returning verdicts, field diffs, and corrected BibTeX.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'BibTeX or newline-separated reference list (up to 25 entries per call).' },
      },
      required: ['content'],
      additionalProperties: false,
    },
  },
];

function writeMsg(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

export async function handleJsonRpc(msg, opts = {}) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  }
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    if (name === 'verify_citation') {
      const parsed = parseInput(String(args.citation || '')).slice(0, 1);
      if (parsed.length === 0) {
        return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify({ error: 'Empty or unparseable citation' }) }] } };
      }
      const summary = await verifyBatch(parsed, opts);
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(summary.results[0], null, 2) }] } };
    }
    if (name === 'audit_bibtex') {
      const parsed = parseInput(String(args.content || '')).slice(0, 25);
      const summary = await verifyBatch(parsed, opts);
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] } };
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } };
  }
  if (id !== undefined) {
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
  return null;
}

export function startMcpServer() {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', async (chunk) => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      try {
        const msg = JSON.parse(t);
        const res = await handleJsonRpc(msg);
        if (res) writeMsg(res);
      } catch (err) {
        writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32700, message: String(err?.message || err) } });
      }
    }
  });
}
