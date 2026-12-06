// Checks: the commands that prove built work, and what else a build agent may run.
// The server only lets an agent run plain commands, so the page says so while the person types.

import { h, icon } from '../ui.js';
import { PLAIN_COMMAND } from './model.js';
import { note, reflect, repaint, row, sectionBox } from './parts.js';

const COMMANDS = [
  { id: 'build', name: 'Build', about: 'Compiles the work. A failure here stops the review.', hint: 'npm run build' },
  { id: 'test', name: 'Test', about: 'Runs the tests.', hint: 'npm test' },
  { id: 'screens', name: 'Screenshots', about: 'Produces the pictures the review compares with the layout.', hint: './scripts/screens.sh' },
];

// Not run by agents, so not held to plain commands: it prepares a build's new work tree (PL-092).
const SETUP = { id: 'setup', name: 'Setup', about: 'Prepares a build\'s new work tree, which has none of the files git ignores (node_modules, .env). Runs there once before the agent starts, with PLAYOUT_OWNER_DIR set to your folder. Agents never run it.', hint: 'npm ci' };

// The intro says who runs what: commandsFor (server/build.js) offers agents the build, test and screenshot
// commands and never setup, so the intro must not say every command is offered (PL-149).
export const CHECKS_LEAD = 'Run in the repository after a build. Build agents may run the build, test and screenshot commands to check their own work. Setup runs before the agent starts, and agents cannot run it.';

const RULE = 'Plain commands only: letters, numbers, spaces and . / - _. For pipes, quotes, = or &&, put them in a script and name the script.';

export function checksSection(ctx) {
  const { el, body } = sectionBox({ id: 'checks', title: 'Checks', file: 'playout.json', lead: CHECKS_LEAD });
  const draft = () => ctx.drafts().settings;

  const fields = COMMANDS.map((c) => {
    const input = h('input.in.mono', { spellcheck: false, data: { k: `ck-${c.id}`, block: `check:${c.id}` }, attrs: { 'aria-label': `${c.name} command`, placeholder: c.hint, 'aria-describedby': `ck-${c.id}-say`, autocapitalize: 'off' } });
    input.addEventListener('input', () => draft().set(['checks', c.id], input.value.trim() || undefined));
    // A trailing space is typing in progress: the field keeps it, the file does not.
    const say = h('small.sx-under', { id: `ck-${c.id}-say` });
    body.append(row(c.name, c.about, input, say));
    return { c, input, say };
  });
  const setup = h('input.in.mono', { spellcheck: false, data: { k: 'ck-setup', block: 'check:setup' }, attrs: { 'aria-label': 'Setup command', placeholder: SETUP.hint, autocapitalize: 'off' } });
  setup.addEventListener('input', () => draft().set(['checks', 'setup'], setup.value.trim() || undefined));
  body.append(row(SETUP.name, SETUP.about, setup));

  // With several folders the commands above are the first folder's; each other folder has its own (PL-029).
  const others = h('div.ck-folders');
  body.append(others);
  let othersKey = null;
  let otherFields = [];
  const paintOthers = (labels) => {
    otherFields = labels.slice(1).flatMap((label) => [...COMMANDS.slice(0, 2), SETUP].map((c) => {
      const input = h('input.in.mono', { spellcheck: false, data: { k: `ck-${label}-${c.id}`, block: `check:${label}:${c.id}` }, attrs: { 'aria-label': `${c.name} command in ${label}`, placeholder: c.hint, autocapitalize: 'off' } });
      input.addEventListener('input', () => draft().set(['checks', 'folders', label, c.id], input.value.trim() || undefined));
      return { label, c, input, say: h('small.sx-under') };
    }));
    repaint(others, labels.length > 1 ? [
      note(`The commands above are the first folder's, now ${labels[0]}: moving another folder to first place gives it these commands. Another folder's commands run in that folder when a build changes it. A changed folder with none shows as not covered.`, 'folder'),
      ...labels.slice(1).map((label) => row(label, 'Build, test and setup commands for this folder.', ...otherFields.filter((f) => f.label === label).flatMap((f) => [f.input, f.say]))),
    ] : []);
  };

  const list = h('div.ck-allow');
  const add = h('input.in.mono', { spellcheck: false, attrs: { 'aria-label': 'Another command a build agent may run', placeholder: 'swift build', autocapitalize: 'off' } });
  const addSay = h('small.sx-under', { attrs: { role: 'status' } });
  const addNow = () => {
    const cmd = add.value.trim().replace(/\s+/g, ' ');
    if (!cmd) return add.focus();
    if (!PLAIN_COMMAND.test(cmd)) { addSay.textContent = `"${cmd}" is not a plain command. ${RULE}`; addSay.classList.add('bad'); return add.focus(); }
    const now = draft().now.checks?.allow ?? [];
    if (!now.includes(cmd)) draft().set(['checks', 'allow'], [...now, cmd]);
    add.value = '';
    addSay.textContent = '';
    add.focus();
  };
  add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addNow(); } });
  add.addEventListener('input', () => { addSay.textContent = ''; addSay.classList.remove('bad'); });
  const addRow = h('div.sx-inline', add, h('button.btn.sm', { type: 'button', onclick: addNow }, 'Allow'));

  body.append(
    row('Also allowed', 'Extra command prefixes a build agent may run, such as a code generator.', list, addRow, addSay),
    note(RULE, 'rules'));

  function sync() {
    const checks = draft().now.checks ?? {};
    const dis = ctx.readOnly();
    const labels = (draft().now.folders ?? []).map((f) => f.label).filter(Boolean);
    if (labels.join('\n') !== othersKey) { othersKey = labels.join('\n'); paintOthers(labels); }
    for (const { label, c, input, say } of otherFields) {
      const value = checks.folders?.[label]?.[c.id] ?? '';
      if (document.activeElement !== input) reflect(input, value);
      input.readOnly = dis;
      const bad = c !== SETUP && Boolean(value) && !PLAIN_COMMAND.test(value);
      input.setAttribute('aria-invalid', String(bad));
      say.classList.toggle('bad', bad);
      say.textContent = bad ? `Not a plain command. ${RULE}` : '';
    }
    for (const { c, input, say } of fields) {
      const value = checks[c.id] ?? '';
      if (document.activeElement !== input) reflect(input, value);
      input.readOnly = dis;
      const bad = value && !PLAIN_COMMAND.test(value);
      const kept = bad && value === draft().base.checks?.[c.id];
      input.setAttribute('aria-invalid', String(Boolean(bad)));
      say.classList.toggle('bad', Boolean(bad));
      say.textContent = !bad ? '' : kept ? 'The review runs this, but a build agent is not allowed to: it is not a plain command.' : `Not a plain command. ${RULE}`;
    }
    if (document.activeElement !== setup) reflect(setup, checks.setup ?? '');
    setup.readOnly = dis;
    const allow = checks.allow ?? [];
    repaint(list, allow.length
      ? h('ul.pb-stops', allow.map((cmd, i) => h('li', { data: { block: `allow:${cmd}` } }, h('span.mono', cmd), PLAIN_COMMAND.test(cmd) ? null : h('i.tag', 'ignored: not plain'), dis ? null : h('button.pb-x', { type: 'button', data: { k: `allow-${i}` }, attrs: { 'aria-label': `Stop allowing ${cmd}` }, onclick: () => draft().set(['checks', 'allow'], allow.filter((_, k) => k !== i)) }, icon('x')))))
      : h('span.sx-quiet', 'Nothing beyond the build, test and screenshot commands.'));
    addRow.hidden = dis;
    if (!ctx.project().hasRepo) list.append(note('There is no folder yet, so nothing runs until one is set above.', 'folder'));
  }

  return { id: 'checks', el, body, sync };
}
