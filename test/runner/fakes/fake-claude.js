// Speaks the `claude -p --output-format stream-json` format. The first line of the prompt picks the behavior.
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const argv = process.argv.slice(2);

if (argv.includes('-p')) {
  let prompt = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) prompt += chunk;
  const mode = prompt.split('\n')[0].trim();
  const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
  const sysFile = argv[argv.indexOf('--system-prompt-file') + 1];
  const seen = {
    argv,
    promptLength: prompt.length,
    system: fs.readFileSync(sysFile, 'utf8'),
    sysFile,
    cwd: process.cwd(),
    apiKey: process.env.ANTHROPIC_API_KEY ?? null,
    nested: process.env.CLAUDECODE ?? null,
    // PL-200: the MCP config the run was given, as written, and the variables its headers name.
    mcpFile: argv.includes('--mcp-config') ? argv[argv.indexOf('--mcp-config') + 1] : null,
    mcpConfig: argv.includes('--mcp-config') ? fs.readFileSync(argv[argv.indexOf('--mcp-config') + 1], 'utf8') : null,
    mcpEnv: Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('PLAYOUT_MCP_'))),
  };

  out({ type: 'system', subtype: 'init', model: 'claude-haiku-5-5' });

  if (mode === 'hang') {
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { stdio: 'ignore' });
    fs.writeFileSync('grandchild.pid', String(child.pid));
    // Says so once its own child runs, so a test can time out a whole tree rather than a half-started one.
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'grandchild started' }] } });
    setTimeout(() => {}, 60000);
  } else if (mode === 'malformed') {
    process.stdout.write('this is not json\n{"type":"resu');
  } else if (mode === 'crash') {
    process.stderr.write('connecting https://example.invalid/mcp?token=SECRET123\nboom: something broke\n');
    process.exitCode = 3;
  } else if (mode === 'signin') {
    out({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login', usage: {} });
    process.exitCode = 1;
  } else if (mode === 'huge') {
    process.stdout.write('x'.repeat(2_000_000));
    setTimeout(() => {}, 60000);
  } else {
    out({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'curl -H "Authorization: Bearer SECRET123" x' } }] },
    });
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'working' }] } });
    out({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: JSON.stringify(seen),
      num_turns: 2,
      stop_reason: 'end_turn',
      total_cost_usd: 0.0125,
      usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 40, output_tokens_details: { thinking_tokens: 5 } },
      modelUsage: {
        'claude-haiku-5-5': { inputTokens: 11, outputTokens: 42, cacheReadInputTokens: 30, cacheCreationInputTokens: 20, thinkingTokens: 5, costUSD: 0.012 },
        'claude-side-model': { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.0005 },
      },
    });
  }
}
