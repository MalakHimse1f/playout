// Speaks the `codex exec --json` JSONL format. The first line of the task picks the behavior.
import fs from 'node:fs';

const argv = process.argv.slice(2);

if (argv[0] === 'exec') {
  let prompt = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) prompt += chunk;
  const mode = /^mode:(\w+)/m.exec(prompt)?.[1] ?? 'ok';
  const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
  const instructions = argv.find((a) => a.startsWith('model_instructions_file='));
  const instructionsFile = instructions ? JSON.parse(instructions.slice('model_instructions_file='.length)) : null;
  const seen = {
    argv,
    prompt: prompt.slice(0, 400),
    promptLength: prompt.length,
    instructions: instructionsFile ? fs.readFileSync(instructionsFile, 'utf8') : null,
    instructionsFile,
    apiKey: process.env.OPENAI_API_KEY ?? null,
  };

  out({ type: 'thread.started', thread_id: 't' });
  out({ type: 'turn.started' });

  if (mode === 'hang') {
    setTimeout(() => {}, 60000);
  } else if (mode === 'malformed') {
    process.stdout.write('not json at all\n');
  } else if (mode === 'failed') {
    out({ type: 'error', message: 'unexpected status 401 Unauthorized: Not logged in' });
    out({ type: 'turn.failed', error: { message: 'unexpected status 401 Unauthorized: Not logged in' } });
    process.exitCode = 1;
  } else if (mode === 'crash') {
    process.stderr.write('ERROR rmcp: https://example.invalid/mcp?token=SECRET123 failed\nfatal: bad config\n');
    process.exitCode = 2;
  } else {
    out({ type: 'item.started', item: { id: 'i0', type: 'command_execution', command: 'npm --version' } });
    out({ type: 'item.completed', item: { id: 'i0', type: 'command_execution', command: 'npm --version', exit_code: 0 } });
    out({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'first message' } });
    out({ type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 50, reasoning_output_tokens: 20 } });
    out({ type: 'error', message: 'stream disconnected, retrying' });
    out({ type: 'turn.started' });
    out({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: JSON.stringify(seen) } });
    out({ type: 'turn.completed', usage: { input_tokens: 200, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 7, reasoning_output_tokens: 3 } });
  }
}
