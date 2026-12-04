#!/usr/bin/env node
// node src/server/runner/cli.js --provider claude --model haiku --tools none --cwd . "Say OK"
import fs from 'node:fs';
import { parseArgs } from 'node:util';

import { detectProviders, runAgent } from './index.js';

const USAGE = `Usage: node cli.js --provider <id> [options] [prompt]
       node cli.js --detect
  --model <name>        --effort <level>
  --tools none|read|write|web (default none; web uses Claude Code or Codex)
  --cwd <dir> (default .) --add-dir <dir> (repeatable)
  --system <text>       --system-file <path>
  --prompt-file <path>  (or pipe the prompt on stdin)
  --timeout <ms>        --events (progress on stderr)`;

function usageError(message) {
  process.stderr.write(`${message}\n${USAGE}\n`);
  process.exit(2);
}

let parsed;
try {
  const text = { type: 'string' };
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      provider: text, model: text, effort: text, tools: text, cwd: text, system: text,
      'system-file': text, 'prompt-file': text, timeout: text,
      'add-dir': { type: 'string', multiple: true },
      events: { type: 'boolean' }, detect: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
} catch (error) {
  usageError(error.message);
}
const { values, positionals } = parsed;

if (values.help) {
  process.stdout.write(`${USAGE}\n`);
} else if (values.detect) {
  process.stdout.write(`${JSON.stringify(await detectProviders(), null, 2)}\n`);
} else {
  if (!values.provider) usageError('--provider is required');
  let prompt = positionals.join(' ');
  let system = values.system ?? '';
  try {
    if (values['prompt-file']) prompt = fs.readFileSync(values['prompt-file'], 'utf8');
    else if (!prompt && !process.stdin.isTTY) prompt = fs.readFileSync(0, 'utf8');
    if (values['system-file']) system = fs.readFileSync(values['system-file'], 'utf8');
  } catch (error) {
    usageError(error.message);
  }
  if (!prompt) usageError('a prompt is required');
  const interrupt = new AbortController();
  process.once('SIGINT', () => interrupt.abort());
  const result = await runAgent({
    provider: values.provider,
    model: values.model,
    effort: values.effort,
    tools: values.tools ?? 'none',
    cwd: values.cwd ?? process.cwd(),
    addDirs: values['add-dir'],
    system,
    prompt,
    timeoutMs: values.timeout ? Number(values.timeout) : undefined,
    signal: interrupt.signal,
    onEvent: values.events ? (event) => process.stderr.write(`[${event.type}] ${event.text}\n`) : undefined,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exitCode = result.ok ? 0 : 1;
}
