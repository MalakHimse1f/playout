// Built-in ACP agents. How T3 Code (MIT) installs and starts Antigravity informed this; no code is copied.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { withoutEnv } from './lib/execute.js';
import { envValue, resolveCommand } from './lib/proc.js';

const WINDOWS = process.platform === 'win32';
const RELEASE_ID = /^[a-f0-9]{64}$/;

// Keys and project settings that would move the run off the signed-in Google account.
const REMOVED_ENV = [
  'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION',
  'GOOGLE_CLOUD_QUOTA_PROJECT', 'GOOGLE_GENAI_USE_VERTEXAI', 'GCLOUD_PROJECT', 'CLOUDSDK_CORE_PROJECT',
  'AGY_ACP_CCPA_PROJECT', 'AGY_ACP_ENABLE_OAUTH', 'GEMINI_HOME', 'AGY_ACP_FORCE_FILE_STORAGE',
  'AGY_CLI_DISABLE_AUTO_UPDATE', 'BROWSER', 'PYTHONUNBUFFERED', 'ELECTRON_RUN_AS_NODE', 'CHROME_CRASHPAD_PIPE_NAME',
];

function readJson(file) {
  try {
    if (fs.statSync(file).size > 8192) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

const isDirectory = (directory) => fs.statSync(directory, { throwIfNoEntry: false })?.isDirectory() === true;
const entries = (directory) => {
  try {
    return fs.readdirSync(directory);
  } catch {
    return [];
  }
};

/**
 * A completely installed T3 Code runtime release, or null. `{ changed: true }` when the release was installed but its
 * executable no longer matches the install record (agy replaced itself, say): Playout does not run it.
 */
function release(root, id) {
  if (!RELEASE_ID.test(id)) return null;
  const directory = path.join(root, 'versions', id);
  const record = readJson(path.join(directory, '.install-complete.json'));
  const name = WINDOWS ? 'agy.exe' : 'antigravity';
  if (record?.releaseId !== id || record.executable?.name !== name) return null;
  const file = path.join(directory, name);
  if (fs.statSync(file, { throwIfNoEntry: false })?.size !== record.executable.bytes) return { changed: true };
  return { path: file, version: String(record.version) };
}

/** The release T3 Code marks active, else the newest complete one. */
function managedRuntime(t3Home) {
  const root = path.join(t3Home, 'tools', 'antigravity-acp', `${process.platform}-${process.arch}`);
  const active = release(root, readJson(path.join(root, 'active.json'))?.releaseId ?? '');
  if (active?.path) return active;
  const found = entries(path.join(root, 'versions')).map((id) => release(root, id)).filter(Boolean);
  const newest = found
    .filter((one) => one.path)
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
  return newest ?? (active?.changed || found.some((one) => one.changed) ? { changed: true } : null);
}

/** T3 Code names each profile after a hash of its provider instance id. Only existence is checked. */
function t3Profile(t3Home) {
  const root = path.join(t3Home, 'userdata', 'providers', 'antigravity');
  const usable = (name) => isDirectory(path.join(root, name, 'antigravity-acp'));
  const standard = crypto.createHash('sha256').update('antigravity').digest('hex');
  if (usable(standard)) return path.join(root, standard);
  const newest = entries(root)
    .filter(usable)
    .sort((a, b) => fs.statSync(path.join(root, b)).mtimeMs - fs.statSync(path.join(root, a)).mtimeMs)[0];
  return newest ? path.join(root, newest) : null;
}

const quote = (value) => `'${value.replaceAll("'", `'"'"'`)}'`;

/** agy opens its sign-in page through $BROWSER. This one only reports it, so a run never pops a browser. */
function silentBrowser() {
  const node = WINDOWS ? process.execPath.replaceAll('\\', '/') : process.execPath;
  // No ';' or path separator may appear: Python splits BROWSER on it.
  const source = 'process.stderr.write("__PLAYOUT_AUTH_URL__\\n")';
  return [node, '-e', source, '--', '%s'].map(quote).join(' ');
}

/**
 * `agy` on PATH, else the runtime T3 Code manages; with T3 Code's signed-in profile when there is one.
 */
export function antigravityInstall(env = process.env, home = os.homedir()) {
  const t3Home = envValue(env, 'T3CODE_HOME') || path.join(home, '.t3');
  let command = resolveCommand('agy', env);
  let version = null;
  let changed = false;
  if (!command) {
    const managed = managedRuntime(t3Home);
    changed = Boolean(managed?.changed);
    if (managed?.path) {
      command = { file: managed.path, prefixArgs: [], path: managed.path };
      version = managed.version;
    }
  }
  const profile = envValue(env, 'PLAYOUT_ANTIGRAVITY_HOME') || t3Profile(t3Home);

  const baseEnv = {
    ...withoutEnv(env, REMOVED_ENV),
    AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    BROWSER: silentBrowser(),
    PYTHONUNBUFFERED: '1',
    ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
  };
  const notes = [];
  if (profile) {
    Object.assign(baseEnv, {
      GEMINI_HOME: profile,
      AGY_ACP_FORCE_FILE_STORAGE: '1',
      // agy then keeps the sign-in in the profile's file instead of the keyring entry all profiles share.
      SSH_CONNECTION: env.SSH_CONNECTION || '127.0.0.1 0 127.0.0.1 0',
    });
    notes.push('uses the Antigravity profile T3 Code signed in; each run leaves its session there');
    const configured = ['hooks.json', 'mcp_config.json'].some(
      (name) => (fs.statSync(path.join(profile, 'config', name), { throwIfNoEntry: false })?.size ?? 0) > 2,
    );
    if (configured) notes.push('that profile has global hooks or MCP servers, which the agent will load');
  } else {
    notes.push("no T3 Code profile found; uses the CLI's own sign-in");
  }

  return {
    command,
    path: command?.path ?? null,
    version,
    args: profile ? ['acp', '--gemini-dir', profile, '--app-data-dir', 'antigravity-acp'] : ['acp'],
    baseEnv,
    env: {},
    modelOption: 'model',
    effortOption: 'thought_level',
    authMethod: 'oauth-personal',
    authEagerly: true,
    // agy writes anywhere under the temp directory without asking permission.
    privateTemp: true,
    signInHint: 'Sign in to Antigravity (in T3 Code: Settings, Providers).',
    note: command ? `${notes.join('; ')}; sign-in is checked on first run`
      : changed ? 'The Antigravity runtime T3 Code manages changed on disk after it was installed, so Playout will not run it. Reinstall it in T3 Code’s Antigravity setup.'
        : 'Antigravity runtime not found: no `agy` on PATH and none installed by T3 Code',
  };
}

/** The Gemini CLI in ACP mode, when installed. `help` is the output of `gemini --help`. */
export function geminiInstall(command, help = '') {
  return {
    command,
    path: command.path,
    version: null,
    // Older releases only know the experimental spelling.
    args: /(^|\s)--acp\b/m.test(help) || !help.includes('--experimental-acp') ? ['--acp'] : ['--experimental-acp'],
    env: {},
    modelOption: 'model',
    effortOption: 'thought_level',
    authMethod: 'oauth-personal',
    signInHint: 'Run `gemini` once and sign in.',
    note: 'sign-in is checked on first run',
  };
}
