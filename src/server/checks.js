// Runs only the commands configured by the project owner.
import fs from 'node:fs';
import path from 'node:path';

import { CHECK_TIMEOUT_MS, runCommand } from './command.js';
import { folders, writeScreensManifest } from './shots.js';
import { now } from './stage.js';
import { addMetric, readJson } from './store.js';
import { workDir } from './folders.js';

const LABELS = { build: 'Build', test: 'Tests', screens: 'Screenshots' };
const quote = (file) => process.platform === 'win32' ? `"${file}"` : `'${file.replaceAll("'", "'\\''")}'`;

export function stopIfAsked(ctx, stage) {
  if (ctx.signal?.aborted) throw new Error(`the ${stage} was stopped`);
}

export function checkFailure(result) {
  if (result.timed_out) return `${result.cmd} timed out`;
  if (result.code === 0) return `${result.cmd} did not take all screenshots`;
  return `${result.cmd} failed${result.code === null ? '' : ` (exit ${result.code})`}`;
}

/** The same build, test, and screenshot checks serve review and a build handed back by an agent. */
export async function runProjectChecks(ctx, { stage = 'review', shots } = {}) {
  const commands = ctx.project.settings.checks ?? {};
  const results = [];
  const send = (name, state, text, details = {}) => ctx.onEvent?.({
    type: 'check', stage, ...ctx.about, text: stage === 'build' ? `Playout: ${LABELS[name]}${text}` : `${LABELS[name]}${text}`,
    check: { name, state, command: commands[name], ...details },
  });
  for (const name of ['build', 'test', 'screens']) {
    const configured = commands[name];
    const screens = name === 'screens';
    if (!configured || (screens && stage === 'review' && !ctx.record.stage.layout)) continue;
    stopIfAsked(ctx, stage);
    const out = screens ? (stage === 'review' ? folders(ctx).shots : shots?.out) : null;
    if (out) fs.rmSync(out, { recursive: true, force: true }); // never count earlier pictures
    const why = results.some((r) => r.name === 'build' && !r.ok) ? 'the build failed' : screens && !out ? 'no screens in these work orders' : null;
    if (why) {
      results.push({ name, cmd: configured, ok: null, not_run: why, code: null, ms: 0, timed_out: false, output: '' });
      send(name, 'not_run', ` not run: ${why}`, { why });
      continue;
    }
    const command = screens ? `${configured} ${quote(shots?.file ?? writeScreensManifest(ctx))}` : configured;
    const manifest = screens && stage === 'build' ? readJson(shots.file) : null;
    send(name, 'running', `: ${command}`);
    stopIfAsked(ctx, stage);
    const result = { name, ...(await runCommand(command, { cwd: workDir(ctx.project), timeoutMs: commands.timeout_ms ?? CHECK_TIMEOUT_MS, signal: ctx.signal })) };
    if (manifest && result.ok) {
      const { screens: expected, states } = manifest;
      const missing = expected.flatMap(({ id }) => states.map(({ target, state }) => `${id}__${target}__${state}.png`))
        .filter((file) => !fs.existsSync(path.join(out, file)));
      if (missing.length) {
        result.ok = false;
        result.output += `\nScreenshots not taken: ${missing.join(', ')}`;
      }
    }
    addMetric(ctx.projectDir, ctx.featureId, { stage: `check:${name}`, at: now(), ok: result.ok, ms: result.ms });
    send(name, result.ok ? 'passed' : 'failed', ` ${result.ok ? 'passed' : result.timed_out ? 'timed out' : result.code === 0 ? 'failed (pictures missing)' : `failed (exit ${result.code})`} in ${Math.round(result.ms / 1000)} s`, { ms: result.ms });
    results.push(result);
    stopIfAsked(ctx, stage);
  }
  return results;
}

/**
 * The surface frames of a feature as one check result beside build, tests and screenshots. Nothing runs:
 * it reports the measurements of `surfaceProjection()` (src/server/capabilities.js). Null when there are no surfaces.
 */
export function surfaceCheckResult(projection) {
  const frames = projection?.frames ?? [];
  if (!frames.length) return null;
  const failing = frames.filter((f) => !f.measured?.ok);
  const lines = frames.map((f) => `${f.target} ${f.form}: ${f.measured?.ok ? 'fits' : (f.measured?.issues ?? []).map((i) => i.text).join('; ')}`);
  return { name: 'surfaces', cmd: 'Surface frames measured at native size', ok: failing.length === 0, code: failing.length ? 1 : 0, ms: 0, timed_out: false, output: lines.join('\n') };
}
