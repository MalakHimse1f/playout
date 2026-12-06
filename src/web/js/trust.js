// PL-148: before Playout runs commands it did not see the owner set on this computer (a cloned project's, or ones a
// pull changed), it shows them and asks. The server refuses the build or review with reason "untrusted-commands" and
// the commands; trusting them here records exactly those texts, and the caller starts again.

import { visibleCommand } from '../../core/command-text.js';
import { api } from './api.js';
import { dialog, h } from './ui.js';

const NAMES = { setup: 'Setup', build: 'Build', test: 'Tests', screens: 'Screenshots' };

/** "checks.build" → "Build", "checks.folders.API.test" → "Tests in API", "checks.allow" → "Agents may run". */
export function commandLabel(where) {
  if (where === 'checks.allow') return 'Agents may run';
  const folder = /^checks\.folders\.(.+)\.(setup|build|test)$/.exec(where);
  if (folder) return `${NAMES[folder[2]]} in ${visibleCommand(folder[1])}`;
  return NAMES[where.replace(/^checks\./, '')] ?? where;
}

/**
 * Shows the untrusted commands from a refusal ({ project, action, commands: [{ where, command }] }) and asks the owner
 * to trust them. Resolves true once they are trusted, false when the owner said not now.
 */
export async function askTrust({ project, action, commands }) {
  const many = commands.length > 1;
  const trusted = await dialog({
    title: `Trust ${many ? 'these commands' : 'this command'}?`,
    sub: `${many ? 'They came' : 'It came'} with the project’s files. Playout has not run ${many ? 'them' : 'it'} on this computer.`,
    cls: 'tr-dlg',
    body: h('div.tr-b',
      h('p.tr-p', `Playout runs ${many ? 'these' : 'this'} with a shell on this computer, with your access, when it builds and checks this project. Trust ${many ? 'them' : 'it'} only if you know what ${many ? 'they do' : 'it does'}.`),
      h('dl.tr-list', { data: { k: 'tr-list' } }, commands.flatMap(({ where, command }) => [h('dt', commandLabel(where)), h('dd', h('code', visibleCommand(command)))])),
      h('p.tr-p.dimmer', 'Playout asks again if any of them changes, for example after a pull. To change them, open the project settings, under Checks.')),
    actions: [
      { label: 'Not now', focus: true },
      { label: action === 'review' ? 'Trust and review' : 'Trust and build', primary: true, on: async () => { await api.trustCommands(project, commands.map((c) => c.command)); return true; } },
    ],
  });
  return trusted === true;
}
