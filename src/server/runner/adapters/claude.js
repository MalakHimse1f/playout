// Claude Code CLI on the user's subscription login, kept lean: no MCP servers, plugins, skills or user settings.
import fs from 'node:fs';
import path from 'node:path';

import { count, emptyUsage, withoutEnv, withTempDir, withTotal } from '../lib/execute.js';
import { runProcess } from '../lib/proc.js';

// API keys would bill an account instead of the subscription. The rest belongs to a Claude Code
// session this tool may itself be running inside, and would leak its settings into the new one.
const REMOVED_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_EFFORT_LEVEL',
  'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_EFFORT', 'CLAUDE_PID',
];

const SIGN_IN = /not logged in|please run \/login|invalid api key|authentication_error|oauth token (?:has )?(?:expired|been revoked)|api error: 401/i;

// `--restricted` ignores every settings file (so a project cannot add hooks or allow rules) and keeps
// the file tools inside cwd and --add-dir. `dontAsk` denies whatever no rule allows, without prompting.
const TOOL_ARGS = {
  none: ['--tools', ''],
  read: ['--tools', 'Read,Glob,Grep', '--permission-mode', 'dontAsk'],
  // Web search and web fetch, and nothing that reads or writes a file. `--restricted` keeps WebFetch only when named.
  web: ['--tools', 'WebSearch,WebFetch', '--permission-mode', 'dontAsk', '--allowedTools', 'WebSearch', 'WebFetch'],
  write: [
    '--tools', 'Read,Glob,Grep,Edit,Write,Bash', '--permission-mode', 'dontAsk',
    // Edit rules cover Write too. Directories added for reading get no rule, so they stay read-only.
    '--allowedTools', 'Edit(./**)', 'Bash(npm *)', 'Bash(npx *)', 'Bash(node *)',
    'Bash(git status *)', 'Bash(git diff *)', 'Bash(git log *)',
  ],
};

/**
 * An Edit rule for a folder outside cwd. Claude matches rules on paths in POSIX form, so C:\code\web is
 * /c/code/web, and a rule starting with // names a path from the root of the file system.
 */
export function editRule(dir) {
  const forward = dir.replaceAll('\\', '/').replace(/\/+$/, '');
  const posix = forward.replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
  return `Edit(/${posix}/**)`;
}

export function claudeArgs(opts, systemFile) {
  const writeDirs = opts.tools === 'write' ? opts.writeDirs ?? [] : [];
  return [
    '-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config',
    '--setting-sources', 'project', '--disable-slash-commands', '--restricted',
    '--system-prompt-file', systemFile,
    ...(opts.model ? ['--model', opts.model] : []),
    ...(opts.effort ? ['--effort', opts.effort] : []),
    ...(opts.tools === 'read' || opts.tools === 'write' ? [...opts.addDirs, ...writeDirs].flatMap((directory) => ['--add-dir', directory]) : []),
    ...TOOL_ARGS[opts.tools],
    // The project's other folders: the agent may change them as it changes cwd, and nothing else outside cwd.
    ...writeDirs.map(editRule),
    // The project's own commands (its build and test scripts), allowed with and without arguments.
    ...(opts.tools === 'write' ? (opts.commands ?? []).flatMap((command) => [`Bash(${command})`, `Bash(${command} *)`]) : []),
  ];
}

/** `modelUsage` includes side calls and subagents; `usage` covers only the main loop. */
function usageOf(result) {
  const models = Object.values(result.modelUsage ?? {});
  const main = result.usage ?? {};
  if (models.length === 0) {
    return withTotal({
      ...emptyUsage(),
      input: count(main.input_tokens),
      output: count(main.output_tokens),
      cache_read: count(main.cache_read_input_tokens),
      cache_write: count(main.cache_creation_input_tokens),
      reasoning: count(main.output_tokens_details?.thinking_tokens),
    });
  }
  const sum = (key) => models.reduce((total, model) => total + count(model[key]), 0);
  return withTotal({
    ...emptyUsage(),
    input: sum('inputTokens'),
    output: sum('outputTokens'),
    cache_read: sum('cacheReadInputTokens'),
    cache_write: sum('cacheCreationInputTokens'),
    reasoning: sum('thinkingTokens'),
  });
}

function toolSummary(block) {
  const input = block.input ?? {};
  return `${block.name} ${input.command ?? input.file_path ?? input.pattern ?? input.query ?? input.url ?? ''}`.trim();
}

export async function claudeAdapter(opts, install, { signal, emit }) {
  return withTempDir(async (scratch) => {
    const systemFile = path.join(scratch, 'system.txt');
    await fs.promises.writeFile(systemFile, opts.system);
    let model;
    let result;
    const done = await runProcess({
      command: install.command,
      args: claudeArgs(opts, systemFile),
      cwd: opts.cwd,
      // A whole-app prototype or a batch of drawn screens is one long reply (PL-208): room for it unless set otherwise.
      env: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: '64000', ...withoutEnv(process.env, REMOVED_ENV), CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
      input: opts.prompt,
      signal,
      maxLineBytes: install.maxLineBytes,
      onLine: (line) => {
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }
        if (event?.type === 'system' && event.subtype === 'init') {
          model = event.model;
          emit('status', `started ${event.model ?? ''}`);
        } else if (event?.type === 'assistant') {
          for (const block of event.message?.content ?? []) {
            if (block.type === 'text') emit('text', block.text);
            else if (block.type === 'tool_use') emit('tool', toolSummary(block));
          }
        } else if (event?.type === 'result') {
          result = event;
        }
      },
    });

    const failure = (error) => ({ ok: false, error: `claude: ${error}`, model });
    if (done.spawnError) return failure(`could not start: ${done.spawnError}`);
    if (done.overflow) return failure('an output line was too large');
    if (!result) {
      const how = done.code === 0 ? 'finished' : `exited with code ${done.code}`;
      return failure(`${how} without a result (malformed output).\n${done.stderr.trim()}`);
    }

    const failed = result.is_error === true || (result.subtype ?? 'success') !== 'success' || done.code !== 0;
    const text = typeof result.result === 'string' ? result.result : '';
    const outcome = {
      ok: !failed,
      text: failed ? '' : text,
      usage: usageOf(result),
      cost_usd: Number.isFinite(result.total_cost_usd) ? result.total_cost_usd : null,
      turns: result.num_turns ?? null,
      model,
      stop: result.subtype && result.subtype !== 'success' ? result.subtype : (result.stop_reason ?? null),
    };
    if (failed) {
      const detail = [text, ...(result.errors ?? []), done.stderr.trim()].filter(Boolean).join('\n') || result.subtype;
      outcome.error = SIGN_IN.test(detail)
        ? `claude: sign-in required. Run \`claude\` and use /login.\n${detail}`
        : `claude: exited with code ${done.code}.\n${detail}`;
    } else if (!text && opts.tools !== 'write') {
      return { ...outcome, ok: false, error: 'claude: returned no text' };
    }
    return outcome;
  });
}
