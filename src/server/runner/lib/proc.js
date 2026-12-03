// Finding and running agent CLIs: Windows-safe, bounded, and killable as a whole tree.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS = process.platform === 'win32';
const MAX_LINE_BYTES = 32 * 1024 * 1024;
const MAX_STDERR_CHARS = 8 * 1024;
const EXIT_DRAIN_MS = 2000;

/**
 * @typedef {{ file: string, prefixArgs: string[], path?: string, viaCmd?: boolean }} Command
 */

export function envValue(env, name) {
  if (!WINDOWS) return env[name];
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : env[key];
}

function isFile(file) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (!WINDOWS) fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Looks a bare name up on PATH. A name with a separator is taken as a path. */
export function findOnPath(name, env = process.env) {
  // npm also drops an extensionless shell script next to each .cmd shim; Windows cannot run it.
  const extensions = !WINDOWS || /\.(exe|cmd|bat|com)$/i.test(name) ? [''] : ['.exe', '.cmd', '.bat', '.com'];
  const directories = /[\\/]/.test(name) ? [''] : (envValue(env, 'PATH') ?? '').split(path.delimiter).filter(Boolean);
  for (const directory of directories) {
    const base = directory === '' ? path.resolve(name) : path.join(directory.replace(/^"|"$/g, ''), name);
    for (const extension of extensions) {
      if (isFile(base + extension)) return base + extension;
    }
  }
  return null;
}

/** The program an npm shim starts, so that it can be run without cmd.exe. */
function shimTarget(shim) {
  let text;
  try {
    if (fs.statSync(shim).size > 16_384) return null;
    text = fs.readFileSync(shim, 'utf8');
  } catch {
    return null;
  }
  const match = /^(?:.*& )?"(?:(%_prog%)"\s+")?%(?:~dp0|dp0%)\\?([^"%]+)"\s+%\*\s*$/m.exec(text);
  if (!match) return null;
  const target = path.join(path.dirname(shim), match[2]);
  if (!isFile(target)) return null;
  if (!match[1] && /\.exe$/i.test(target)) return { file: target, prefixArgs: [] };
  if (!match[1] || !/\.[cm]?js$/i.test(target)) return null;
  const beside = path.join(path.dirname(shim), 'node.exe');
  return { file: isFile(beside) ? beside : process.execPath, prefixArgs: [target] };
}

/**
 * @param {string} name command name or path
 * @returns {Command|null}
 */
export function resolveCommand(name, env = process.env) {
  const found = findOnPath(name, env);
  if (found === null) return null;
  if (WINDOWS && /\.(cmd|bat)$/i.test(found)) {
    const direct = shimTarget(found);
    return direct ? { ...direct, path: found } : { file: found, prefixArgs: [], path: found, viaCmd: true };
  }
  return { file: found, prefixArgs: [], path: found };
}

const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

/** Quotes one argument for a batch file run through `cmd /d /s /c`. */
function cmdArgument(value) {
  const quoted = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`;
  // Twice: cmd.exe parses the line, then the batch file parses %* again.
  return quoted.replace(CMD_META, '^$1').replace(CMD_META, '^$1');
}

/**
 * @param {Command} command
 * @param {string[]} args
 * @param {{ cwd: string, env?: NodeJS.ProcessEnv }} options
 */
export function spawnCommand(command, args, { cwd, env = process.env }) {
  const all = [...command.prefixArgs, ...args];
  const common = { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], detached: !WINDOWS };
  if (!command.viaCmd) return spawn(command.file, all, common);
  if (all.some((arg) => /[\r\n\0]/.test(arg))) {
    throw new Error('an argument with a line break cannot be passed to a batch file');
  }
  const line = [command.file.replace(CMD_META, '^$1'), ...all.map(cmdArgument)].join(' ');
  return spawn(envValue(env, 'ComSpec') ?? 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], {
    ...common,
    windowsVerbatimArguments: true,
  });
}

/** Kills a child and everything it started. */
export function killTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  if (!WINDOWS) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const system = process.env.SystemRoot ?? 'C:\\Windows';
    const killer = spawn(path.join(system, 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    const fallback = () => {
      child.kill('SIGKILL');
      resolve();
    };
    killer.on('error', fallback);
    killer.on('exit', (code) => (code === 0 ? resolve() : fallback()));
  });
}

/** Splits a stream into lines and gives up on a line that outgrows the limit. */
export function readLines(stream, onLine, onOverflow, maxBytes = MAX_LINE_BYTES) {
  let parts = [];
  let size = 0;
  let dead = false;
  const flush = () => {
    const line = Buffer.concat(parts, size).toString('utf8').replace(/\r$/, '');
    parts = [];
    size = 0;
    if (line !== '') onLine(line);
  };
  stream.on('data', (chunk) => {
    let offset = 0;
    while (!dead && offset < chunk.length) {
      const newline = chunk.indexOf(10, offset);
      const end = newline === -1 ? chunk.length : newline;
      size += end - offset;
      if (size > maxBytes) {
        dead = true;
        parts = [];
        onOverflow();
        return;
      }
      parts.push(chunk.subarray(offset, end));
      if (newline !== -1) flush();
      offset = end + 1;
    }
  });
  stream.on('end', () => {
    if (!dead && size > 0) flush();
  });
}

/** Keeps only the end of what a stream said. */
export function tail(stream, maxChars = MAX_STDERR_CHARS) {
  let text = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    text = (text + chunk).slice(-maxChars);
  });
  // A cut-off first line could have lost the very words that mark it as secret.
  return () => (text.length < maxChars ? text : text.slice(text.indexOf('\n') + 1));
}

/** Calls back once when the process is gone and its output is read, or was held open by an orphan. */
export function whenDone(child, callback) {
  let done = false;
  let timer;
  const finish = (code, signal) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    child.stdout?.destroy();
    child.stderr?.destroy();
    callback(code, signal);
  };
  child.on('close', finish);
  child.on('exit', (code, signal) => {
    timer = setTimeout(finish, EXIT_DRAIN_MS, code, signal);
  });
}

/**
 * Runs a command to completion.
 * @param {{ command: Command, args: string[], cwd: string, env?: NodeJS.ProcessEnv, input?: string,
 *   signal?: AbortSignal, onLine?: (line: string) => void, maxLineBytes?: number }} options
 * @returns {Promise<{ code: number|null, stderr: string, overflow: boolean, spawnError: string|null }>}
 */
export function runProcess({ command, args, cwd, env, input = '', signal, onLine = () => {}, maxLineBytes }) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({ code: null, stderr: '', overflow: false, spawnError: null });
    let child;
    try {
      child = spawnCommand(command, args, { cwd, env });
    } catch (error) {
      return resolve({ code: null, stderr: '', overflow: false, spawnError: error.message });
    }
    let overflow = false;
    let spawnError = null;
    const stderr = tail(child.stderr);
    const stop = () => void killTree(child);
    readLines(
      child.stdout,
      onLine,
      () => {
        overflow = true;
        stop();
      },
      maxLineBytes,
    );
    signal?.addEventListener('abort', stop, { once: true });
    const settle = (code) => {
      signal?.removeEventListener('abort', stop);
      resolve({ code, stderr: stderr(), overflow, spawnError });
    };
    child.on('error', (error) => {
      spawnError = error.message;
      if (!child.pid) settle(null);
    });
    child.stdin.on('error', () => {}); // the agent may exit before reading everything
    child.stdin.end(input);
    whenDone(child, settle);
  });
}
