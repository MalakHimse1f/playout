// Mobbin through its official MCP server (PL-196), under the owner's own connection. Playout is the MCP client: the
// token comes from the OS credential store (secrets.js) and goes only into the Authorization header of these requests.
// It is never handed to an agent, written to a file or logged. docs/research/refactor-ui-research-tools.md says why.
//
//   checkMobbin   the access check before research: initialize, the authenticated tools/list, one small standard search
//   searchMobbin  the flows research gets as evidence (app, steps, Mobbin links, image URLs)
import { MOBBIN_CREDENTIAL } from '../core/refactor.js';
import { readSecret as osSecret } from './secrets.js';

export const MOBBIN_MCP = 'https://api.mobbin.com/mcp';
const TIMEOUT_MS = 20_000;
const PROTOCOL = '2025-06-18';

class McpError extends Error {
  constructor(outcome, message, detail) {
    super(message);
    this.outcome = outcome;
    this.detail = detail;
  }
}

const outcomeOfStatus = (status) => status === 401 ? 'expired' : status === 403 || status === 402 ? 'plan' : status === 429 ? 'rate-limit' : 'transport';
const PLAN = /paid plan|upgrade|free (usage|plan|account)|subscription|ai credits|not (included|available) (in|on) your plan/i;

/** The JSON-RPC reply with `id` from a JSON or an event-stream body. */
function replyOf(text, type, id) {
  if (/text\/event-stream/.test(type ?? '')) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (!data) continue;
      try { const msg = JSON.parse(data); if (msg.id === id) return msg; } catch { /* not this one */ }
    }
    return null;
  }
  try { return JSON.parse(text); } catch { return null; }
}

/** One MCP session over Streamable HTTP. */
async function open({ url = MOBBIN_MCP, token, fetch = globalThis.fetch, signal }) {
  let session = null;
  let next = 1;
  const send = async (method, params, { notify = false } = {}) => {
    const id = notify ? undefined : next++;
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json', accept: 'application/json, text/event-stream',
          authorization: `Bearer ${token}`, 'mcp-protocol-version': PROTOCOL,
          ...(session ? { 'mcp-session-id': session } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notify ? {} : { id }) }),
        signal: signal ?? AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new McpError('transport', `Mobbin could not be reached: ${error.cause?.code ?? error.message}`);
    }
    session = res.headers.get('mcp-session-id') ?? session;
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      const said = text.replace(/\s+/g, ' ').trim().slice(0, 300);
      throw new McpError(outcomeOfStatus(res.status), `Mobbin answered ${res.status}${said ? `: ${said}` : ''}`, said || undefined);
    }
    if (notify) return null;
    const msg = replyOf(text, res.headers.get('content-type'), id);
    if (!msg) throw new McpError('transport', 'Mobbin sent a reply Playout could not read.');
    if (msg.error) {
      const said = String(msg.error.message ?? 'error');
      throw new McpError(PLAN.test(said) ? 'plan' : 'transport', `Mobbin: ${said}`, said);
    }
    return msg.result;
  };
  await send('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'Playout', version: '0.1' } });
  await send('notifications/initialized', undefined, { notify: true });
  return {
    send,
    /** A tool call; a tool error that says the plan does not allow it is `plan`, anything else `transport`. */
    async call(name, args) {
      const result = await send('tools/call', { name, arguments: args });
      if (result?.isError) {
        const said = (result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim() || 'the search failed';
        throw new McpError(PLAN.test(said) ? 'plan' : /rate limit|too many/i.test(said) ? 'rate-limit' : 'transport', said, said);
      }
      return result;
    },
  };
}

/** Every object in the tool result that names a Mobbin link: the flows or screens it found. */
function foundIn(result) {
  const roots = [];
  if (result?.structuredContent) roots.push(result.structuredContent);
  for (const c of result?.content ?? []) {
    if (c.type === 'text') { try { roots.push(JSON.parse(c.text)); } catch { /* prose */ } }
  }
  const found = [];
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 6) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (typeof v.mobbin_url === 'string') { found.push(v); return; }
    Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  roots.forEach((r) => walk(r, 0));
  return found;
}

const text = (...values) => values.find((v) => typeof v === 'string' && v.trim())?.trim() ?? '';
const https = (v) => (typeof v === 'string' && /^https?:\/\//.test(v) ? v : null);

/** A found flow as research uses it: the app, the flow's title, its Mobbin link and its ordered screens. */
export function flowOf(o) {
  const app = text(o.app_name, o.appName, o.app?.name, o.app, o.name) || 'An app';
  const screens = (Array.isArray(o.screens) ? o.screens : []).map((s, i) => ({
    title: text(s.title, s.name, s.label) || `Step ${i + 1}`, image: https(s.image_url ?? s.imageUrl), page: https(s.mobbin_url) ?? https(o.mobbin_url),
  }));
  if (!screens.length && https(o.image_url)) screens.push({ title: text(o.title, o.flow_name, o.name) || app, image: https(o.image_url), page: https(o.mobbin_url) });
  return { app, title: text(o.flow_name, o.title, o.name) || app, platform: text(o.platform), url: https(o.mobbin_url), screens };
}

const secretOf = async (readSecret) => {
  try { return await (readSecret ?? osSecret)(MOBBIN_CREDENTIAL); } catch { return null; }
};

/**
 * The access check (research doc, "Mobbin access before research"). Never throws. `outcome` is connected, no-matches,
 * unconfigured, expired, plan, rate-limit or transport; `message` is what the person reads, with Mobbin's own words
 * when it said why.
 */
export async function checkMobbin({ url, readSecret, fetch, query = 'onboarding' } = {}) {
  const checked = new Date().toISOString();
  const token = await secretOf(readSecret);
  if (!token) return { library: 'mobbin', ok: false, outcome: 'unconfigured', checked, message: 'Playout has no Mobbin connection on this computer.' };
  try {
    const mcp = await open({ url, token, fetch });
    const listed = await mcp.send('tools/list', {});
    const tools = (listed?.tools ?? []).map((t) => t.name);
    if (!tools.includes('search_flows') && !tools.includes('search_screens')) {
      return { library: 'mobbin', ok: false, outcome: 'plan', checked, tools, message: 'Mobbin answered but offers no search to this account.' };
    }
    const search = tools.includes('search_flows')
      ? await mcp.call('search_flows', { query, platform: 'ios', limit: 1, output_destination: 'doc' })
      : await mcp.call('search_screens', { query, platform: 'ios', limit: 1, mode: 'standard', output_destination: 'doc' });
    const n = foundIn(search).length;
    return { library: 'mobbin', ok: true, outcome: n ? 'connected' : 'no-matches', checked, tools, message: n ? 'Mobbin is connected and its search works.' : 'Mobbin is connected; the test search found nothing.' };
  } catch (error) {
    if (!(error instanceof McpError)) return { library: 'mobbin', ok: false, outcome: 'transport', checked, message: `Mobbin could not be checked: ${error.message}` };
    return { library: 'mobbin', ok: false, outcome: error.outcome, checked, message: error.message, ...(error.detail ? { detail: error.detail } : {}) };
  }
}

/** Flows for `query` on iOS and the web, as flowOf gives them. Throws when Mobbin refuses. */
export async function searchMobbin({ url, readSecret, fetch, signal } = {}, query, { limit = 5, intent } = {}) {
  const token = await secretOf(readSecret);
  if (!token) throw new McpError('unconfigured', 'Playout has no Mobbin connection on this computer.');
  const mcp = await open({ url, token, fetch, signal });
  const flows = [];
  for (const platform of ['ios', 'web']) {
    const result = await mcp.call('search_flows', { query, platform, limit, output_destination: 'doc', ...(intent ? { task_intent: intent } : {}) });
    flows.push(...foundIn(result).map((o) => ({ ...flowOf(o), platform })));
  }
  return flows;
}
