#!/usr/bin/env node
// Prints the numbers of one or more attempts: node tools/measure/summary.mjs <attempt folder> [more folders]
import fs from 'node:fs';
import path from 'node:path';

const seconds = (ms) => `${Math.round(ms / 1000)} s`;
const minutes = (ms) => `${(ms / 60000).toFixed(1)} min`;

function byStage(runs) {
  const stages = new Map();
  for (const run of runs) {
    const sum = stages.get(run.stage) ?? { ms: 0, tokens: 0, output: 0, runs: 0, calls: 0, failed: 0, firstTry: 0, model: run.model };
    sum.ms += run.ms;
    sum.tokens += run.usage.total;
    sum.output += run.usage.output;
    sum.runs += 1;
    sum.calls += run.tries ?? 1;
    sum.failed += run.ok ? 0 : 1;
    sum.firstTry += (run.errors ?? []).filter((e) => !e.startsWith('after repair')).length;
    stages.set(run.stage, sum);
  }
  return stages;
}

for (const folder of process.argv.slice(2)) {
  const a = JSON.parse(fs.readFileSync(path.join(folder, 'attempt.json'), 'utf8'));
  console.log(`attempt ${a.id}: ${a.ok ? 'ok' : `FAILED at ${a.failure?.at}: ${a.failure?.error}`}`);
  console.log(`config ${JSON.stringify(a.config)}`);
  const cost = a.cost_usd === null ? 'not reported' : `$${a.cost_usd.toFixed(2)}`;
  console.log(`wall time ${minutes(a.ms)}; tokens ${a.tokens.total} (output ${a.tokens.output}); cost ${cost}`);
  for (const [stage, s] of byStage(a.stages)) {
    const failed = s.failed ? `, ${s.failed} FAILED` : '';
    console.log(
      `  ${stage.padEnd(10)} ${seconds(s.ms).padStart(7)} ${String(s.tokens).padStart(9)} tokens ${String(s.output).padStart(7)} out  ` +
        `${s.runs} run(s), ${s.calls} call(s), ${s.firstTry} first-try error(s)${failed}  ${s.model ?? ''}`,
    );
  }
  if (a.build) {
    const count = (list) => (list ?? []).length;
    console.log(
      `  work orders built ${a.build.built.length}, left open ${a.build.open.flatMap((o) => o.orders).length}, left for a person ${a.build.skipped.length}` +
        (a.build.stopped ? `, stopped at ${count(a.build.stopped)}${count(a.build.stopped) ? ` (${a.build.stopped.join(', ')})` : ''}, never started ${count(a.build.never)}` : ''),
    );
    for (const open of a.build.open) console.log(`    open ${open.orders.join(', ')}: ${open.why}`);
  }
  for (const check of a.checks) {
    console.log(`  check ${check.name}: ${check.not_run ? `not run (${check.not_run})` : `${check.ok ? 'ok' : 'FAILED'} in ${seconds(check.ms)}`}`);
  }
  console.log(`  part ids found ${a.parts.found} of ${a.parts.total}; screenshots ${a.shots.ok} of ${a.shots.total}`);
  const judges = path.join(folder, 'judges');
  if (!fs.existsSync(judges)) continue;
  for (const file of fs.readdirSync(judges).filter((f) => f.endsWith('.json')).sort()) {
    try {
      const verdict = JSON.parse(fs.readFileSync(path.join(judges, file), 'utf8'));
      const scores = Object.entries(verdict.scores).map(([name, score]) => `${name} ${score}`).join(', ');
      console.log(`  judge ${file.replace('.json', '').padEnd(7)} ${scores}`);
    } catch (error) {
      console.log(`  judge ${file}: unreadable (${error.message})`);
    }
  }
}
