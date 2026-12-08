// A stand-in builder that speaks Claude Code's stream-json, so builds from the phone run through the real runner
// (spawn, events, stop). It makes one tiny commit on the branch it is given. A prompt that says "hang" makes it
// write its pid and a child's pid, then wait, so a test can stop it and check that no process is left.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';

if (!process.argv.includes('-p')) process.exit(0); // the test runner loads every file here; only a build runs it

let prompt = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) prompt += chunk;
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const say = (text) => out({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const git = (...args) => execFileSync('git', ['-c', 'user.name=Stand-in', '-c', 'user.email=stand-in@example.invalid', '-c', 'commit.gpgsign=false', ...args], { stdio: 'ignore' });

out({ type: 'system', subtype: 'init', model: 'stand-in' });
const id = /^Build ([A-Z]+-\d+):/m.exec(prompt)?.[1] ?? 'item';
const rules = fs.existsSync('CLAUDE.md') ? fs.readFileSync('CLAUDE.md', 'utf8').trim() : 'none';
say(`Read the rules: ${rules}`);
say(`Allowed: ${process.argv.filter((a) => a.startsWith('Bash(')).join(' ')}`);
fs.writeFileSync(`${id}.txt`, `${id} built by the stand-in\n`);
// An item that "files an item" makes the build edit BACKLOG.md too: a new row after the table's last (PL-418).
if (/\bfiles an item\b/.test(prompt)) {
  const lines = fs.readFileSync('BACKLOG.md', 'utf8').split('\n');
  const last = lines.findLastIndex((l) => l.startsWith('| ['));
  lines.splice(last + 1, 0, '| [SS-009](work/SS-009/) | Filed by the stand-in | Bug | Queued |');
  fs.writeFileSync('BACKLOG.md', lines.join('\n'));
}
// One that "sets a status" also sets SS-001's Status cell on the branch.
if (/\bsets a status\b/.test(prompt)) {
  fs.writeFileSync('BACKLOG.md', fs.readFileSync('BACKLOG.md', 'utf8').replace(/(\| \[SS-001\]\(work\/SS-001\/\) \| [^|]+\| Bug \| )[^|]+\|/, '$1Installed |'));
}
git('add', '-A');
git('commit', '-m', `${id}: stand-in change`);
say(`Committed ${id}.txt`);

if (/\bhang\b/.test(prompt)) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  // Written whole and then renamed, so a test that sees the file never reads it half written.
  const pids = process.env.STAND_IN_PIDS ?? 'pids.txt';
  fs.writeFileSync(`${pids}.part`, `${process.pid} ${child.pid}`);
  fs.renameSync(`${pids}.part`, pids);
  say('Waiting');
  setInterval(() => {}, 1000);
} else {
  out({ type: 'result', subtype: 'success', is_error: false, result: 'done', num_turns: 1, usage: {} });
}
