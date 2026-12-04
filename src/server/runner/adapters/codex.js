// Codex CLI (`codex exec --json`) on the user's ChatGPT sign-in, without their config or MCP servers.
import fs from 'node:fs';
import path from 'node:path';

import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { runProcess } from '../lib/proc.js';

const REMOVED_ENV = ['OPENAI_API_KEY', 'CODEX_API_KEY'];
const SIGN_IN = /not logged in|401 unauthorized|please (?:log|sign) ?in|codex login|refresh token (?:has )?(?:expired|was revoked)/i;

// Account connectors, plugins and hooks are not part of the task, and cost about half the fixed prompt.
const DISABLED = ['apps', 'plugins', 'hooks', 'multi_agent', 'image_generation'];
// A read-only sandbox still reads the whole disk, so text-only runs get no command tool at all.
const DISABLED_FOR_TEXT = ['shell_tool', 'unified_exec', 'view_image'];

export function codexArgs(opts, instructionsFile, platform = process.platform) {
  const textOnly = opts.tools === 'none' || opts.tools === 'web';
  const disabled = textOnly ? [...DISABLED, ...DISABLED_FOR_TEXT] : DISABLED;
  const config = (entry) => ['-c', entry];
  return [
    'exec', '--json', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules',
    '--color', 'never',
    ...disabled.flatMap((feature) => ['--disable', feature]),
    ...config(`web_search="${opts.tools === 'web' ? 'live' : 'disabled'}"`),
    ...(opts.tools === 'web' ? config('project_doc_max_bytes=0') : []),
    // Without a Windows sandbox chosen, every command is "rejected: blocked by policy".
    ...(platform === 'win32' ? config('windows.sandbox="unelevated"') : []),
    // --add-dir makes a directory writable, and both sandboxes can already read every folder: only the
    // project's other folders get it, and only in a run that writes.
    '-s', opts.tools === 'write' ? 'workspace-write' : 'read-only',
    '-C', opts.cwd,
    ...(opts.tools === 'write' ? (opts.writeDirs ?? []).flatMap((directory) => ['--add-dir', directory]) : []),
    ...(opts.model ? ['-m', opts.model] : []),
    ...(opts.effort ? config(`model_reasoning_effort="${opts.effort}"`) : []),
    ...(instructionsFile ? config(`model_instructions_file=${JSON.stringify(instructionsFile)}`) : []),
    '-',
  ];
}

function addUsage(total, usage = {}) {
  const cacheRead = count(usage.cached_input_tokens);
  const cacheWrite = count(usage.cache_write_input_tokens);
  return withTotal({
    // Codex counts cached and cache-written tokens inside input_tokens.
    input: total.input + count(count(usage.input_tokens) - cacheRead - cacheWrite),
    output: total.output + count(usage.output_tokens),
    cache_read: total.cache_read + cacheRead,
    cache_write: total.cache_write + cacheWrite,
    reasoning: total.reasoning + count(usage.reasoning_output_tokens),
  });
}

function toolSummary(item) {
  if (item.type === 'command_execution') return `command ${item.command ?? ''}`;
  if (item.type === 'file_change') return `edit ${(item.changes ?? []).map((change) => change.path).join(', ')}`;
  if (item.type === 'mcp_tool_call') return `mcp ${item.server ?? ''} ${item.tool ?? ''}`;
  if (item.type === 'web_search') return 'web search';
  return null;
}

export async function codexAdapter(opts, install, { signal, emit }) {
  return withTempDir(async (scratch) => {
    // Research and text-only calls use the caller's instructions. Code runs retain the coding instructions.
    let instructionsFile = null;
    let prompt = opts.prompt;
    if (opts.system && (opts.tools === 'none' || opts.tools === 'web')) {
      instructionsFile = path.join(scratch, 'instructions.md');
      await fs.promises.writeFile(instructionsFile, opts.system);
    } else if (opts.system) {
      prompt = `# System instructions\n\n${opts.system}\n\n# Task\n\n${opts.prompt}`;
    }

    let usage = emptyUsage();
    let turns = 0;
    let text = '';
    let failed = null;
    let lastError = null;
    const cwd = opts.tools === 'web' ? scratch : opts.cwd;
    const done = await runProcess({
      command: install.command,
      args: codexArgs({ ...opts, cwd }, instructionsFile),
      cwd,
      env: withoutEnv(process.env, REMOVED_ENV),
      input: prompt,
      signal,
      maxLineBytes: install.maxLineBytes,
      onLine: (line) => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        const item = event?.item;
        if (event?.type === 'turn.completed') {
          turns += 1;
          failed = null;
          usage = addUsage(usage, event.usage);
        } else if (event?.type === 'turn.failed') {
          failed = event.error?.message ?? 'the turn failed';
        } else if (event?.type === 'error') {
          // Also used for retries that later succeed.
          lastError = event.message ?? 'error';
          emit('status', lastError);
        } else if (event?.type === 'item.completed' && item?.type === 'agent_message') {
          text = item.text ?? '';
          emit('text', text);
        } else if (event?.type === 'item.started' && item) {
          emit('tool', toolSummary(item));
        } else if (event?.type === 'item.completed' && ['file_change', 'web_search'].includes(item?.type)) {
          emit('tool', toolSummary(item));
        } else if (event?.type === 'turn.started') {
          emit('status', 'turn started');
        }
      },
    });

    const outcome = { ok: false, text, usage, turns: turns || null, stop: failed ? 'failed' : null };
    const failure = (error) => ({ ...outcome, error: `codex: ${error}` });
    if (done.spawnError) return failure(`could not start: ${done.spawnError}`);
    if (done.overflow) return failure('an output line was too large');
    if (failed || done.code !== 0 || turns === 0) {
      const detail = [failed ?? lastError, done.stderr.trim()].filter(Boolean).join('\n');
      if (SIGN_IN.test(detail)) return failure(`sign-in required. Run \`codex login\`.\n${detail}`);
      if (failed) return failure(detail);
      if (done.code !== 0) return failure(`exited with code ${done.code}.\n${detail}`);
      return failure(`finished without a completed turn (malformed output).\n${detail}`);
    }
    if (!text && opts.tools !== 'write') return failure('returned no text');
    return { ...outcome, ok: true, stop: 'completed' };
  });
}
