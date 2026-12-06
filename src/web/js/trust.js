// PL-148: before Playout runs commands it did not see the owner set on this computer (a cloned project's, or ones a
// pull changed), it shows them and asks; and before an agent loads agent settings a project folder brings (PL-316).
// The server refuses the build or review with reason "untrusted-commands" and the commands; trusting them here records
// exactly those texts, and the caller starts again.

import { visibleCommand } from '../../core/command-text.js';
import { api } from './api.js';
import { dialog, h } from './ui.js';

const NAMES = { setup: 'Setup', build: 'Build', test: 'Tests', screens: 'Screenshots' };

/** "checks.build" → "Build", "checks.folders.API.test" → "Tests in API", "checks.allow" → "Agents may run". */
export function commandLabel(where) {
  if (where === 'checks.allow') return 'Agents may run';
  if (where === 'agent-config') return 'Agent settings';
  const folder = /^checks\.folders\.(.+)\.(setup|build|test)$/.exec(where);
  if (folder) return `${NAMES[folder[2]]} in ${visibleCommand(folder[1])}`;
  return NAMES[where.replace(/^checks\./, '')] ?? where;
}

/**
 * Shows the untrusted commands from a refusal ({ project, action, commands: [{ where, command, file? }] }) and asks
 * the owner to trust them. Agent settings an agent would load in the project's folders (PL-316) come as
 * { where: 'agent-config', command: <key>, file }: the file is shown, and its key, which names its exact content and
 * its repository (PL-327), is what is trusted. Resolves true once they are trusted, false when the owner said not now.
 */
export async function askTrust({ project, action, commands }) {
  const many = commands.length > 1;
  const settings = commands.filter((c) => c.where === 'agent-config').length;
  const runs = commands.length - settings;
  const trusted = await dialog({
    title: settings ? `Trust ${many ? 'these' : 'this'} from the project?` : `Trust ${many ? 'these commands' : 'this command'}?`,
    sub: `${many ? 'They came' : 'It came'} with the project’s files. Playout has not ${settings ? 'used' : 'run'} ${many ? 'them' : 'it'} on this computer.`,
    cls: 'tr-dlg',
    body: h('div.tr-b',
      runs ? h('p.tr-p', `Playout runs ${runs > 1 ? 'these commands' : 'this command'} with a shell on this computer, with your access, when it builds and checks this project. Trust ${runs > 1 ? 'them' : 'it'} only if you know what ${runs > 1 ? 'they do' : 'it does'}.`) : null,
      settings ? h('p.tr-p', `An agent such as Gemini, Antigravity or Kiro loads ${settings > 1 ? 'these agent settings' : 'this agent settings file'} when it works in the project. Agent settings can start MCP servers, hooks and tools on this computer, with your access. Trust ${settings > 1 ? 'them' : 'it'} only if you know what ${settings > 1 ? 'they do' : 'it does'}.`) : null,
      h('dl.tr-list', { data: { k: 'tr-list' } }, commands.flatMap(({ where, command, file }) => [h('dt', commandLabel(where)), h('dd', h('code', visibleCommand(file ?? command)))])),
      h('p.tr-p.dimmer', `Playout asks again if any of them changes, for example after a pull. ${runs ? 'To change the commands, open the project settings, under Checks.' : 'To change agent settings, edit those files.'}`)),
    actions: [
      { label: 'Not now', focus: true },
      { label: action === 'review' ? 'Trust and review' : 'Trust and build', primary: true, on: async () => { await api.trustCommands(project, commands.map((c) => c.command)); return true; } },
    ],
  });
  return trusted === true;
}
