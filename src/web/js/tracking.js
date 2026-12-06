// A .playout/.gitignore an earlier Playout wrote (PL-143). Newer versions share more of the project's files, such as
// answered reports and taken updates, and the older rules leave them out of Git. The project says so and shows the
// update beside the file as it is; Playout writes it only when the person agrees, and never over a .gitignore a person
// edited (the server tells the two apart, src/core/project-files.js).

import { olderLeavesMovedOut } from '/core/project-files.js';
import { request } from './api.js';
import { lineDiff } from './settings/draft.js';
import { diffView } from './settings/files.js';
import { dialog, h, toast } from './ui.js';

const route = (projectId) => `/api/projects/${encodeURIComponent(projectId)}/tracking`;

/**
 * The project page's note: [bold lead, sentence]. Only a file that leaves answered reports and taken updates out of Git
 * (`movedOut`) says so; the others are told the rules changed.
 */
export const gitignoreWords = (movedOut) => movedOut
  ? ['Git leaves out some of this project’s files. ', 'An older Playout wrote this project’s .playout/.gitignore, before newer versions shared more files, such as answered reports and taken updates.']
  : ['This project’s .gitignore has older rules. ', 'An older Playout wrote this project’s .playout/.gitignore, and newer versions changed which files a project shares.'];

/** Whether to offer the update: the project's .gitignore is an older Playout's, and the person may change the project. */
export const offersGitignore = (project, me) => Boolean(project?.olderGitignore) && me?.owner !== false;

/** Whether the project's older .gitignore leaves answered reports and taken updates out of Git (the Backlog step says so). */
export const leavesMovedOut = (project, me) => offersGitignore(project, me) && project.olderGitignore.movedOut === true;

/**
 * Shows the updated rules against the project's, and writes them only on Update. Resolves true when written. `changed`
 * runs when the file is no longer the older one (written now, or edited since), so the page reads the project again.
 */
export async function reviewGitignore(projectId, changed) {
  let offer;
  try { offer = await request('GET', route(projectId)); } catch (error) { toast(error.message, { quiet: true }); return false; }
  const file = offer.files?.find((f) => f.file === '.playout/.gitignore');
  if (!file?.older) {
    // Edited or updated since the page was drawn: nothing to offer, and the page catches up.
    changed?.();
    toast('The .gitignore changed since. Nothing to update.', { quiet: true });
    return false;
  }
  const movedOut = olderLeavesMovedOut(file.current);
  // Update also writes an offered file the project lacks (its .gitattributes): shown here, since consent covers it too.
  const adds = (offer.files ?? []).filter((f) => f !== file && !f.present);
  const written = await dialog({
    title: 'Update .playout/.gitignore?',
    sub: 'Written by an older Playout, not edited since',
    wide: true,
    body: h('div.tk-dlg',
      h('p', movedOut
        ? 'An older Playout wrote this project’s .playout/.gitignore, and nobody has edited it since. Its rules leave out files newer versions share, such as answered reports and taken updates. The updated rules keep them in Git, as the project format says.'
        : 'An older Playout wrote this project’s .playout/.gitignore, and nobody has edited it since. Newer versions changed which files a project shares; the updated rules follow the project format as it is now.'),
      diffView(lineDiff(String(file.current).replace(/^﻿/, '').replace(/\r\n/g, '\n'), file.text), 'From the project’s .gitignore to the updated one'),
      adds.map((f) => [
        h('p', `The project has no ${f.file}, so Update writes it too:`),
        diffView(f.text.replace(/\n$/, '').split('\n').map((text) => ({ t: '+', text })), `${f.file}, as Update writes it`),
      ]),
      h('p.tk-k', adds.length
        ? 'Playout changes only these files and commits nothing. Files Git tracks now stay tracked. Commit the change when you are ready.'
        : 'Playout changes only this file and commits nothing. Files Git tracks now stay tracked. Commit the change when you are ready.')),
    actions: [{ label: 'Not now' }, {
      label: 'Update .gitignore',
      primary: true,
      on: async () => {
        const after = await request('POST', route(projectId), { consent: true });
        if (!after.files?.find((f) => f.file === '.playout/.gitignore')?.same) throw new Error('The .gitignore changed while you looked, so it was kept as it is.');
        return true;
      },
    }],
  });
  if (written !== true) return false;
  toast(movedOut ? '.playout/.gitignore updated. Git now sees answered reports and taken updates; commit them when you are ready.' : '.playout/.gitignore updated. Commit it when you are ready.', { ms: 7000 });
  changed?.();
  return true;
}
