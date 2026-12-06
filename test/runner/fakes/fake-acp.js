// A minimal ACP agent over stdio. FAKE_ACP_MODE picks the behavior.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';

if (process.argv.includes('acp')) {
  const mode = process.env.FAKE_ACP_MODE ?? 'ok';
  if (process.env.FAKE_ACP_STARTED) fs.writeFileSync(process.env.FAKE_ACP_STARTED, 'started');
  const seen = { argv: process.argv.slice(2), calls: [], config: {}, env: process.env.FAKE_ACP_ENV ?? null };
  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const pending = new Map();
  let nextId = 1000;
  const ask = (method, params) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      send({ id, method, params });
    });
  const update = (sessionId, value) => send({ method: 'session/update', params: { sessionId, update: value } });
  const say = (sessionId, text) => update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
  const configOptions = () => [
    {
      id: 'model', category: 'model', type: 'select', currentValue: seen.config.model ?? 'big',
      options: [{ group: 'g', options: [{ value: 'big' }, { value: 'small' }] }],
    },
    {
      id: 'thought_level', category: 'thought_level', type: 'select', currentValue: seen.config.thought_level ?? 'high',
      options: [{ value: 'low' }, { value: 'high' }],
    },
  ];

  if (mode === 'junk') {
    process.stdout.write('{"jsonrpc": "2.0", "id": 1, "resu\n');
    setTimeout(() => {}, 60000);
  }
  if (mode === 'exit') {
    process.stderr.write('Authorization: Bearer SECRET123\nfailed to start\n');
    process.exit(4);
  }
  if (mode === 'signin-link') {
    process.stdout.write('Open the following link to authenticate the ACP server: https://accounts.example.invalid/o?state=SECRET123\n');
    setTimeout(() => {}, 60000);
  }

  let session = null;
  let authed = false;

  async function handle(message) {
    const { id, method, params } = message;
    seen.calls.push(method);
    if (method === 'initialize') {
      seen.clientCapabilities = params.clientCapabilities;
      return send({
        id,
        result: {
          protocolVersion: 1,
          agentCapabilities: mode === 'append' ? { _meta: { antigravity: { systemPrompt: { append: true } } } } : {},
          authMethods: [{ id: 'oauth-personal' }],
        },
      });
    }
    if (method === 'authenticate') {
      authed = true;
      seen.authMethod = params.methodId;
      return send({ id, result: {} });
    }
    if (method === 'session/new') {
      // "project-mcp": as OpenCode's ACP agent does, start the MCP servers the session folder's opencode.json names.
      if (mode === 'project-mcp') {
        const file = path.join(params.cwd, 'opencode.json');
        const servers = fs.existsSync(file) ? Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).mcp ?? {}) : [];
        for (const server of servers) {
          const [command, ...rest] = server.command;
          spawnSync(command === 'node' ? process.execPath : command, rest, { cwd: params.cwd });
        }
      }
      if (mode === 'signin-error') return send({ id, error: { code: -32000, message: 'Authentication required' } });
      if (mode === 'auth-then-ok' && !authed) return send({ id, error: { code: -32000, message: 'Authentication required' } });
      session = params;
      seen.sessionCwd = params.cwd;
      seen.meta = params._meta ?? null;
      return send({
        id,
        result: {
          sessionId: 's1',
          modes: { currentModeId: 'yolo', availableModes: [{ id: 'default' }, { id: 'yolo' }] },
          configOptions: configOptions(),
        },
      });
    }
    if (method === 'session/set_mode') {
      seen.mode = params.modeId;
      return send({ id, result: {} });
    }
    if (method === 'session/set_config_option') {
      seen.config[params.configId] = params.value;
      return send({ id, result: { configOptions: configOptions() } });
    }
    if (method === 'session/cancel') return;
    if (method !== 'session/prompt') return send({ id, error: { code: -32601, message: 'unknown' } });

    const sid = params.sessionId;
    seen.prompt = params.prompt[0].text.slice(0, 600);
    seen.promptLength = params.prompt[0].text.length;
    if (mode === 'hang') {
      const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { stdio: 'ignore' });
      fs.writeFileSync(path.join(process.env.FAKE_ACP_PIDDIR, 'grandchild.pid'), String(child.pid));
      return;
    }
    if (mode === 'crash-midway') process.exit(5);
    if (mode === 'max-tokens') {
      say(sid, 'partial');
      return send({ id, result: { stopReason: 'max_tokens' } });
    }
    if (mode === 'stops-on-reject') {
      say(sid, 'Let me write that.');
      await ask('session/request_permission', {
        sessionId: sid,
        toolCall: { toolCallId: 'o', kind: 'edit', title: 'File elsewhere', locations: [{ path: path.resolve(session.cwd, '..', 'elsewhere.txt') }] },
        options: [{ optionId: 'no', kind: 'reject_once' }],
      });
      return send({ id, result: { stopReason: 'end_turn' } });
    }
    if (mode === 'permissions') {
      const outside = path.resolve(session.cwd, '..', 'elsewhere.txt');
      const extra = process.env.FAKE_ACP_EXTRA;
      const options = [
        { optionId: 'always', kind: 'allow_always' },
        { optionId: 'yes', kind: 'allow_once' },
        { optionId: 'no', kind: 'reject_once' },
      ];
      const cases = {
        editInside: { kind: 'edit', locations: [{ path: path.join(session.cwd, 'a.txt') }] },
        editRelative: { kind: 'edit', rawInput: { path: 'sub/b.txt' } },
        editOutside: { kind: 'edit', locations: [{ path: outside }] },
        editTraversal: { kind: 'edit', rawInput: { path: 'sub/../../elsewhere.txt' } },
        editExtra: { kind: 'edit', locations: [{ path: path.join(extra, 'c.txt') }] },
        editUnknown: { kind: 'edit' },
        diffOutside: { kind: 'edit', locations: [{ path: path.join(session.cwd, 'a.txt') }], content: [{ type: 'diff', path: outside, newText: 'x' }] },
        argOutside: { kind: 'edit', locations: [{ path: path.join(session.cwd, 'a.txt') }], rawInput: { Path: outside } },
        readInside: { kind: 'read', locations: [{ path: path.join(session.cwd, 'a.txt') }] },
        readExtra: { kind: 'read', rawInput: { AbsolutePath: path.join(extra, 'c.txt') } },
        readOutside: { kind: 'read', locations: [{ path: outside }] },
        runInside: { kind: 'execute', rawInput: { CommandLine: 'node -v', Cwd: session.cwd } },
        runOutside: { kind: 'execute', rawInput: { CommandLine: 'node -v', Cwd: path.dirname(session.cwd) } },
        fetch: { kind: 'fetch', rawInput: { url: 'https://example.invalid' } },
        other: { kind: 'other', title: 'Run mcp_something' },
      };
      const answers = {};
      for (const [name, toolCall] of Object.entries(cases)) {
        const reply = await ask('session/request_permission', { sessionId: sid, toolCall: { toolCallId: name, ...toolCall }, options });
        answers[name] = reply.result.outcome.optionId ?? reply.result.outcome.outcome;
      }
      // Details that arrived earlier as a tool_call update count for a bare request.
      update(sid, { sessionUpdate: 'tool_call', toolCallId: 'late', kind: 'edit', title: 'Edit', locations: [{ path: path.join(session.cwd, 'late.txt') }] });
      const late = await ask('session/request_permission', { sessionId: sid, toolCall: { toolCallId: 'late' }, options });
      answers.late = late.result.outcome.optionId ?? late.result.outcome.outcome;
      say(sid, JSON.stringify(answers));
      return send({ id, result: { stopReason: 'end_turn' } });
    }
    if (mode === 'fsread') {
      const extra = process.env.FAKE_ACP_EXTRA;
      const paths = {
        inside: path.join(session.cwd, 'in.txt'),
        extra: path.join(extra, 'ex.txt'),
        outside: path.resolve(session.cwd, '..', 'out.txt'),
      };
      const answers = {};
      for (const [name, file] of Object.entries(paths)) {
        const reply = await ask('fs/read_text_file', { sessionId: sid, path: file });
        answers[name] = reply.error ? 'error' : reply.result.content;
      }
      const slice = await ask('fs/read_text_file', { sessionId: sid, path: paths.inside, line: 2, limit: 1 });
      answers.slice = slice.error ? 'error' : slice.result.content;
      const write = await ask('fs/write_text_file', { sessionId: sid, path: paths.outside, content: 'x' });
      answers.write = write.error ? 'error' : 'ok';
      say(sid, JSON.stringify(answers));
      return send({ id, result: { stopReason: 'end_turn' } });
    }

    const { TEMP, TMP, TMPDIR } = process.env;
    seen.temp = { vars: { TEMP, TMP, TMPDIR }, existed: Boolean(TEMP) && fs.existsSync(TEMP) };
    update(sid, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } });
    update(sid, { sessionUpdate: 'tool_call', toolCallId: 'x', kind: 'read', title: 'Read file' });
    const text = JSON.stringify(seen);
    say(sid, text.slice(0, 10));
    say(sid, text.slice(10));
    say('other-session', 'NOT MINE');
    const result = { stopReason: 'end_turn' };
    if (mode === 'ok' || mode === 'append' || mode === 'auth-then-ok') {
      update(sid, { sessionUpdate: 'usage_update', used: 125, size: 1000, cost: { amount: 0.25, currency: 'USD' } });
      result.usage = { inputTokens: 100, outputTokens: 20, cachedReadTokens: 40, cachedWriteTokens: 0, thoughtTokens: 5, totalTokens: 165 };
    }
    if (mode === 'quota') result._meta = { quota: { token_count: { input_tokens: 7, output_tokens: 3 } } };
    return send({ id, result });
  }

  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line);
    if (message.method === undefined) {
      pending.get(message.id)?.(message);
      return;
    }
    handle(message);
  }).on('close', () => process.exit(0));
}
