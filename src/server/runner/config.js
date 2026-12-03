// Extra ACP agents from providers.json in Playout's home folder ($PLAYOUT_HOME, else ~/.playout), or from $PLAYOUT_PROVIDERS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { playoutHome } from '../store.js';

const RESERVED = ['claude', 'codex', 'antigravity', 'gemini'];
const ID = /^[A-Za-z0-9][\w.-]{0,60}$/;

/** agy updates itself in place unless told not to, which breaks the install T3 Code checks. Never let a run do that. */
const AGY = /^(agy|antigravity)(\.exe|\.cmd)?$/i;
const strings = (value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : []);

/**
 * Warnings never quote the file: it may hold keys.
 * @returns {{ providers: object[], warnings: string[] }}
 */
export function loadConfiguredProviders(env = process.env, home = os.homedir()) {
  const file = env.PLAYOUT_PROVIDERS || path.join(playoutHome(env, home), 'providers.json');
  let list;
  try {
    list = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).providers;
    if (!Array.isArray(list)) throw new SyntaxError('no providers array');
  } catch (error) {
    if (error.code === 'ENOENT' && !env.PLAYOUT_PROVIDERS) return { providers: [], warnings: [] };
    const why = error.code ?? 'not valid JSON with a "providers" array';
    return { providers: [], warnings: [`providers file ${file} ignored: ${why}`] };
  }
  const providers = [];
  const warnings = [];
  list.forEach((entry, index) => {
    const valid =
      ID.test(entry?.id ?? '') &&
      !RESERVED.includes(entry.id) &&
      !providers.some((other) => other.id === entry.id) &&
      (entry.kind ?? 'acp') === 'acp' &&
      typeof entry.command === 'string' &&
      entry.command !== '';
    if (!valid) {
      warnings.push(`providers file entry ${index + 1} ignored: it needs a new id, kind "acp" and a command`);
      return;
    }
    providers.push({
      id: entry.id,
      command: entry.command,
      args: strings(entry.args),
      env: {
        ...Object.fromEntries(Object.entries(entry.env ?? {}).map(([key, value]) => [key, String(value)])),
        ...(AGY.test(path.basename(entry.command.replaceAll('\\', '/'))) ? { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } : {}),
      },
      models: strings(entry.models),
      efforts: strings(entry.efforts),
      modelOption: typeof entry.modelOption === 'string' ? entry.modelOption : 'model',
      effortOption: typeof entry.effortOption === 'string' ? entry.effortOption : 'thought_level',
      authMethod: typeof entry.authMethod === 'string' ? entry.authMethod : undefined,
    });
  });
  return { providers, warnings };
}
