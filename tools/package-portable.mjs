import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.resolve(process.argv[2] ?? 'Playout.zip');
const paths = [
  'Start Playout.cmd', 'Start Playout.command', 'README.md', 'THIRD_PARTY_NOTICES.md',
  'package.json', 'package-lock.json', 'bin', 'docs', 'guidance', 'kits', 'samples',
  'scaffolds', 'skills', 'src', 'tools', 'vendor',
];
const result = spawnSync('git', [
  'archive', '--format=zip', '--prefix=Playout/', `--output=${output}`, 'HEAD', '--', ...paths,
], { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(output);
