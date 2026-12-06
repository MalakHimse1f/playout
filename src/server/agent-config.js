// PL-316: an agent Playout starts in a project's folder can load agent settings the folder brings: MCP servers,
// plugins, hooks, tools. A cloned repository can name any of them. Claude and Codex are started so that they ignore
// such files (claude.js: --restricted with --strict-mcp-config; codex.js: --ignore-user-config, under which a
// project's .codex/config.toml never loads), and OpenCode, Pi, Muse Code and Grok Build only ever run in an empty
// scratch folder. Every other agent (the ACP ones: Antigravity, Gemini, Kiro, fx and the providers file's) works in
// the folder itself, so runAgent starts one there only once the owner trusted each settings file it would see, as it
// is now: trust is kept in trust.js, never in the repository, by file name, exact content and repository (PL-327), so
// a build's work trees share it and an identical file in another clone asks again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { loadConfiguredProviders } from './runner/config.js';

/**
 * Settings files and folders, relative to the folder an agent works in, that can make an agent start a process or
 * gain a tool, or let one run without asking. Instruction files (AGENTS.md, CLAUDE.md, GEMINI.md, rules) are text and
 * are not listed; Claude Code's skills and agents are, as their headers can name MCP servers and hooks.
 */
export const PROJECT_AGENT_CONFIG = [
  '.gemini/settings.json', '.gemini/extensions', // Gemini CLI and Antigravity: MCP servers, hooks, tool discovery commands, extensions
  '.gemini/policies', // Gemini CLI's workspace policies: tools allowed to run without asking
  '.kiro/settings', '.kiro/hooks', '.kiro/agents', // Kiro: MCP servers, hooks, agents with their tools
  '.amazonq/mcp.json', '.amazonq/cli-agents', // Kiro still reads Amazon Q Developer's MCP servers and agents
  'opencode.json', 'opencode.jsonc', '.opencode', // OpenCode as an ACP agent: MCP servers, plugins, tools, commands
  '.mcp.json', '.claude/settings.json', '.claude/settings.local.json', // Claude Code based ACP agents: MCP servers, hooks
  '.claude/agents', '.claude/skills', // and the MCP servers and hooks an agent's or a skill's own header names
  '.cursor/mcp.json', '.cursor/hooks.json', '.cursor/cli.json', // Cursor's agent: MCP servers, hooks, commands allowed unasked
  '.codex/config.toml', // Codex based ACP agents: MCP servers
];

// The agents whose adapter never lets a project's own settings load (see above).
const IGNORES_PROJECT_CONFIG = new Set(['claude', 'codex', 'opencode', 'pi', 'muse', 'cursor']);

/**
 * Whether the agent of this provider id can load agent settings from the folder it works in. A providers file entry
 * is an ACP agent whatever its id, even one that takes a built-in harness's place.
 */
export function loadsProjectConfig(provider) {
  if (typeof provider !== 'string' || provider === '') return false;
  return !IGNORES_PROJECT_CONFIG.has(provider) || loadConfiguredProviders().providers.some((p) => p.id === provider);
}

/**
 * The key a settings file is trusted by: its name in the folder and a hash of its exact content and of the repository
 * it is in (PL-327). The same file can point at code beside it (tools/x.mjs) that differs from one clone to another.
 */
export const AGENT_CONFIG_KEY = /^agent-config \S+ sha256:[0-9a-f]{64}$/;

const MAX_FILES = 2000;
const MAX_DEPTH = 16;
const SKIPPED = new Set(['node_modules', '.git']);
const stat = (file) => fs.statSync(file, { throwIfNoEntry: false });

/**
 * { folders, repo }: the folder, then each folder above it up to the top of its repository, and that repository;
 * only the folder, as its own repository, when it is in none. The home folder and those above it are never included:
 * settings there are the owner's own, not a project's.
 */
function foldersUp(dir) {
  const home = path.resolve(os.homedir());
  const up = [];
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (path.dirname(at) === at || holds(at, home)) return { folders: [path.resolve(dir)], repo: canonical(dir) };
    up.push(at);
    if (stat(path.join(at, '.git'))) return { folders: up, repo: repositoryOf(at) };
  }
}

// One name per folder, through links and short names, whatever case Windows was given it in.
const canonical = (dir) => {
  let real;
  try { real = fs.realpathSync.native(dir); } catch { real = path.resolve(dir); }
  return process.platform === 'win32' ? real.toLowerCase() : real;
};

/**
 * The repository whose top is `top`, named by its Git folder. A work tree's .git file names a Git folder of its own,
 * whose "commondir" names the repository's, so every work tree of a repository is that repository; a clone, or a copy
 * of the folder, has a Git folder of its own. A .git file counts only when that Git folder names this .git file back,
 * as git keeps it for each work tree, from inside the "worktrees" folder of the repository's Git folder, where a
 * folder that is not the repository cannot write: a folder unpacked from an archive could bring a .git file naming
 * another repository's, or a Git folder of its own naming another repository's as its common one. A .git that is a
 * link (a junction too) is never followed, so a folder cannot borrow another repository's Git folder or work tree.
 * Any other is the folder's own (a submodule's too). Read from the files, without starting git.
 */
function repositoryOf(top) {
  const dotGit = path.join(top, '.git');
  const own = canonical(top);
  const info = fs.lstatSync(dotGit, { throwIfNoEntry: false });
  if (!info || info.isSymbolicLink()) return own;
  if (info.isDirectory()) return canonical(dotGit);
  try {
    const gitDir = path.resolve(top, /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'))[1]);
    const back = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim());
    if (canonical(back) !== canonical(dotGit)) return own;
    const common = canonical(path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()));
    return path.dirname(canonical(gitDir)) === path.join(common, 'worktrees') ? common : own;
  } catch { return own; }
}

/** Whether `dir` is `inner` or a folder above it. */
function holds(dir, inner) {
  const rel = path.relative(dir, inner);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * A hash of every file under a settings folder, by its path inside it and its whole content, in a fixed order. Links
 * are followed, as an agent loading the folder follows them, each folder once. A folder with more than MAX_FILES files
 * (or nested deeper than MAX_DEPTH) throws: it is never taken as trusted, rather than trusted on part of it.
 */
function folderHash(root) {
  const hash = crypto.createHash('sha256');
  const seen = new Set();
  let files = 0;
  const walk = (dir, rel, depth) => {
    const real = fs.realpathSync.native(dir);
    if (seen.has(real)) return void hash.update(`${rel}\0again\0`);
    if (depth > MAX_DEPTH) throw new Error(`${rel}: too deep`);
    seen.add(real);
    const names = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (SKIPPED.has(entry.name)) continue;
      const inner = rel ? `${rel}/${entry.name}` : entry.name;
      const at = path.join(dir, entry.name);
      const kind = entry.isSymbolicLink() ? stat(at) : entry;
      if (!kind) continue; // a link to nothing loads nothing
      if (kind.isDirectory()) walk(at, inner, depth + 1);
      else if (kind.isFile()) {
        if ((files += 1) > MAX_FILES) throw new Error(`more than ${MAX_FILES} files`);
        const content = fs.readFileSync(at);
        hash.update(`${inner}\0${content.length}\0`).update(content);
      }
    }
  };
  walk(root, '', 0);
  return hash.digest('hex');
}

const hashOf = (file, isDir) => (isDir ? folderHash(file) : crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));

/**
 * The agent settings an agent working in these folders would see, in them and above them up to their repository's
 * top: [{ file, key }], `file` the absolute path and `key` what trust.js keeps. Every caller (the check before an
 * agent starts, a build's hold, the trust the owner gives) takes its keys from here, so trust is scoped to the
 * repository here alone (PL-327). A file that cannot be read counts, with a key nothing matches, so it is never taken
 * as trusted.
 */
export function agentConfigsIn(dirs) {
  const seen = new Map();
  for (const { folders, repo } of dirs.map(foldersUp)) {
    for (const dir of folders) {
      for (const rel of PROJECT_AGENT_CONFIG) {
        const file = path.join(dir, ...rel.split('/'));
        const info = stat(file);
        if (!info || seen.has(file) || !(info.isFile() || info.isDirectory())) continue;
        let digest;
        try {
          const content = hashOf(file, info.isDirectory());
          digest = crypto.createHash('sha256').update(`agent-config\0${repo}\0${content}`).digest('hex');
        } catch { digest = 'unreadable'; }
        seen.set(file, { file, key: `agent-config ${rel} sha256:${digest}` });
      }
    }
  }
  return [...seen.values()];
}
