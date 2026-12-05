// PL-196 test fakes: a Mobbin MCP server, a capture that writes PNGs, and canned worker replies.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const TOKEN = 'mobbin-token-never-shown';

/**
 * A Mobbin MCP server on a free port. `mode`: 'connected' (flows found), 'empty' (a search that finds nothing),
 * 'plan' (search refused for the plan), 'no-search' (no search tools). A wrong token is refused with 401.
 * It also serves /img/<name>.png as a PNG, for the example images. `seen` lists every request's method and auth.
 */
export async function fakeMobbin(t, { mode = 'connected' } = {}) {
  const seen = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url.startsWith('/img/')) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const msg = JSON.parse(body || '{}');
      seen.push({ method: msg.method, auth: req.headers.authorization, session: req.headers['mcp-session-id'] ?? null, params: msg.params });
      if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"invalid_token"}'); }
      if (!('id' in msg)) { res.writeHead(202); return res.end(); }
      const result = answer(msg);
      // The initialize reply comes as an event stream, as Streamable HTTP allows.
      if (msg.method === 'initialize') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'session-1' });
        return res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })}\n\n`);
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  function answer(msg) {
    if (msg.method === 'initialize') return { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mobbin' } };
    if (msg.method === 'tools/list') return { tools: (mode === 'no-search' ? ['list_collections'] : ['search_flows', 'search_screens', 'list_collections']).map((name) => ({ name })) };
    if (msg.method === 'tools/call') {
      if (mode === 'plan') return { isError: true, content: [{ type: 'text', text: 'Searching Mobbin through MCP requires a paid plan. Upgrade at https://mobbin.com/pricing' }] };
      const flows = mode === 'empty' ? [] : [{
        app_name: msg.params.arguments.platform === 'ios' ? 'Headspace' : 'Notion', flow_name: 'Onboarding', mobbin_url: `https://mobbin.com/flows/${msg.params.arguments.platform}-1`,
        screens: [1, 2].map((n) => ({ title: `Step ${n}`, image_url: `${base}/img/${msg.params.arguments.platform}-${n}.png`, mobbin_url: `https://mobbin.com/screens/${n}` })),
      }];
      return { content: [{ type: 'text', text: JSON.stringify({ flows }) }] };
    }
    return {};
  }
  return { url: `${base}/mcp`, base, seen };
}

/** A capture that writes a PNG per planned state, as captureApp does. */
export function fakeCapture() {
  const calls = [];
  const captureApp = async ({ base, plan, outDir, onState }) => {
    calls.push({ base, states: plan.states.map((s) => s.id) });
    fs.mkdirSync(outDir, { recursive: true });
    return plan.states.map((s, i) => {
      onState?.(s, i);
      const file = path.join(outDir, `yours-${s.id}.png`);
      fs.writeFileSync(file, PNG);
      return { id: s.id, title: s.title, file };
    });
  };
  return { captureApp, calls };
}

export const capturePlan = {
  viewport: { w: 390, h: 844 },
  states: [
    { id: 'welcome', title: 'Welcome' },
    { id: 'signup', title: 'Create account', actions: [{ do: 'click', target: 'Get started' }] },
    { id: 'goals', title: 'Pick goals', actions: [{ do: 'fill', target: '#email', text: 'sam@example.com' }, { do: 'click', target: 'Continue' }] },
  ],
};

export const examples = (imageBase) => ({
  apps: [
    { name: 'Duolingo', platform: 'iOS', what: 'Lets you try a lesson before making an account.', source: { name: 'UI Lane', url: 'https://uilane.com/apps/duolingo/onboarding/' },
      steps: [{ title: 'Pick a language', page: 'https://uilane.com/apps/duolingo/onboarding/', image: `${imageBase}/img/duo-1.png` }, { title: 'First lesson', page: 'https://uilane.com/apps/duolingo/onboarding/' }] },
    { name: 'Calm', platform: 'iOS', what: 'Asks one goal question, then shows a session.', source: { name: 'ScreensDesign', url: 'https://screensdesign.com/apps/calm/' },
      steps: [{ title: 'What brings you here', page: 'https://screensdesign.com/apps/calm/', image: 'ftp://example.com/x.png' }] },
    { name: 'Fabulous', platform: 'Android', what: 'A promise screen, then a first habit.', source: { name: 'UI Lane', url: 'https://uilane.com/apps/fabulous/onboarding/' },
      steps: [{ title: 'Your journey', page: 'https://uilane.com/apps/fabulous/onboarding/' }] },
  ],
  sources: [{ title: 'Duolingo onboarding on UI Lane', ref: 'https://uilane.com/apps/duolingo/onboarding/' }],
});

export const conventions = {
  patterns: [{ name: 'Value before account', text: 'Let people try the product before asking them to sign up.', sources: [{ title: 'NN/g onboarding', ref: 'https://www.nngroup.com/articles/mobile-app-onboarding/' }] }],
  sources: [{ title: 'Apple HIG onboarding', ref: 'https://developer.apple.com/design/human-interface-guidelines/onboarding' }],
};

export const compared = (yours = ['welcome', 'signup', 'goals']) => ({
  markdown: '## Summary\n\nYours asks for an account first.\n\n## Findings\n\nAccount first.\n\n## Patterns\n\nValue first.\n\n## How each app differs\n\nDuolingo lets you try.\n\n## Not on the board\n\nNothing else.',
  question: 'Should people try the app before making an account?',
  takeaway: 'Let people try a first lesson, then ask for the account.',
  steps: [
    { id: 'start', title: 'Get started', yours: yours[0] },
    { id: 'account', title: 'Create account', ...(yours[1] ? { yours: yours[1] } : {}) },
    { id: 'goals', title: 'Pick goals', ...(yours[2] ? { yours: yours[2] } : {}) },
  ],
  apps: [
    { name: 'Duolingo', different: 'A lesson comes before the account.', cells: [{ step: 'start', screen: 's1' }, { step: yours[1] ? 'account' : 'goals', screen: 's2' }] },
    { name: 'Calm', different: 'One question, then a session.', cells: [{ step: 'goals', screen: 's1' }] },
  ],
  findings: [
    { id: 'account-first', text: 'Asks for an account before showing any value', app: 'Yours', step: yours[1] ? 'account' : 'start' },
    { id: 'lesson-first', text: 'A first lesson comes before the account', app: 'Duolingo', step: yours[1] ? 'account' : 'start' },
  ],
});
