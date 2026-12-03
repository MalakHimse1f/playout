// The spec templates a project can write with (spec 8.5): the built-in ones and the team's own files under
// .playout/. A card chooses one. The editor starts a new file from a built-in one, or edits a file there is.
// Choosing goes into the settings draft; saving a template file happens at once.

import { fill } from '/core/render.js';
import { api } from '../api.js';
import { actions } from '../state.js';
import { dialog, h, toast } from '../ui.js';
import { joinWords, templateName } from '../steps/common.js';
import { BUILTIN_TEMPLATES, nearTemplate } from './model.js';

const isBuiltIn = (id) => Object.hasOwn(BUILTIN_TEMPLATES, id);
const own = (ctx) => ctx.project()?.templates ?? [];
const inFolder = (id) => id.startsWith('templates/');

/** The file the project reads right now, when it is one of its own and the server found it. */
const loaded = (project) => (typeof project?.settings?.templateText === 'string' ? project.settings.playbook?.template : null);

/** Neither built in nor a file the project has: writing the spec would fail. */
export function isMissing(ctx, id) {
  return !isBuiltIn(id) && !own(ctx).includes(id) && loaded(ctx.project()) !== id;
}

// ---------- the text of the project's own files, for their cards ----------

const texts = new Map(); // "project/file" → text, or null when it could not be read
const asked = new WeakMap(); // project object → files already asked for

function textOf(ctx, file, arrived) {
  const project = ctx.project();
  if (loaded(project) === file) return project.settings.templateText;
  const key = `${project.id}/${file}`;
  if (!ctx.readOnly() && inFolder(file)) {
    const done = asked.get(project) ?? asked.set(project, new Set()).get(project);
    if (!done.has(file)) {
      done.add(file);
      api.readTemplate(project.id, file).then(
        (reply) => { if (texts.get(key) !== reply.text) { texts.set(key, reply.text); arrived(); } },
        () => { if (!texts.has(key)) { texts.set(key, null); arrived(); } });
    }
  }
  return texts.get(key);
}

/** A few lines that tell two templates apart: the headings, or else the first lines. */
function glance(text) {
  const plain = (line) => line.replace(/\{\{\s*[#^/]?\s*([\w.]+)\s*\}\}/g, (_, name) => `{${name.split('.').at(-1).toLowerCase()}}`);
  const lines = String(text).split(/\r?\n/);
  // A heading that is only a value, such as the title, says nothing about the template.
  const heads = lines.filter((l) => /^#{1,3} /.test(l)).map((l) => plain(l.replace(/^#+ /, ''))).filter((h2) => !/^\{\w+\}\.? ?(\{\w+\})?$/.test(h2));
  if (heads.length < 2) return plain(lines.filter((l) => l.trim()).slice(0, 4).join('\n'));
  return [...heads.slice(0, 4), heads.length > 4 ? `and ${heads.length - 4} more` : null].filter(Boolean).join('\n');
}

// ---------- the cards ----------

/**
 * The cards: built-in templates, then the project's own files, then the one named if it is none of these.
 * `arrived` is called when the text of a file comes in, so the cards can be drawn again.
 */
export function templateCards(ctx, current, choose, arrived) {
  const builtIn = ctx.kits()?.templates?.length ? [...ctx.kits().templates] : Object.keys(BUILTIN_TEMPLATES);
  const order = Object.keys(BUILTIN_TEMPLATES);
  builtIn.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const files = [...own(ctx)];
  if (!isBuiltIn(current) && !files.includes(current) && !isMissing(ctx, current)) files.push(current);
  const dis = ctx.readOnly();

  return [...builtIn, ...files].map((id) => {
    const mine = !isBuiltIn(id);
    const name = BUILTIN_TEMPLATES[id]?.name ?? templateName(id);
    let sample = BUILTIN_TEMPLATES[id]?.sample;
    if (mine) {
      const text = textOf(ctx, id, arrived);
      sample = typeof text === 'string' ? glance(text) : text === null ? 'The file could not be read.' : 'Your own template.';
    }
    const editable = !dis && (!mine || inFolder(id));
    return h(`div.pb-card${id === current ? '.on' : ''}`,
      h(`button.pb-tpl${id === current ? '.on' : ''}`, { type: 'button', data: { k: `tpl-${id}` }, attrs: { role: 'radio', 'aria-checked': String(id === current) }, onclick: () => choose(id) },
        h('b', name), mine ? h('code', `.playout/${id}`) : null, h('pre', sample)),
      editable
        ? h('div.pb-card-f', h('button.lk', {
          type: 'button', data: { k: `tpl-edit-${id}` }, attrs: { 'aria-label': mine ? `Edit the template ${name}` : `Copy ${name} and edit it` },
          onclick: () => openEditor(ctx, mine ? { file: id, current } : { from: id, current }, choose),
        }, mine ? 'Edit' : 'Copy and edit'))
        : mine && !dis ? h('div.pb-card-f', h('span', 'Edit this file in your editor.')) : null);
  });
}

/** Said where a project names a template there is no file for, with the way out. */
export function missingTemplate(ctx, current, choose) {
  if (!ctx.project() || !isMissing(ctx, current)) return null;
  const near = nearTemplate(current);
  const picks = [...new Set([near, 'gwt'].filter(Boolean))];
  return h('div.su-refused', { attrs: { role: 'alert' } },
    h('span', h('b', `The spec template “${current}” is missing. `),
      `There is no file .playout/${current} in this project, so the spec cannot be written. Add the file, or choose another template.`),
    ctx.readOnly() ? null : h('div.pb-missing-acts', picks.map((id, i) => h(`button.btn.sm${i ? '' : '.pri'}`, { type: 'button', data: { k: `tpl-use-${id}` }, onclick: () => choose(id) }, `Use ${templateName(id)}`))));
}

// ---------- a mistake the server does not catch ----------

// Every list a template can repeat holds records (render.js, contextOf), so {{.}} inside one prints
// "[object Object]". The value: a field of that list to name instead. A screen's states are plain text.
const RECORD_LISTS = {
  ready: 'label', failing: 'label', background: 'question', scenarios: 'title', byConvention: 'title', slice2: 'title', open: 'title',
  outOfScope: 'name', screens: 'name', parts: 'name', settled: 'text', comments: 'text', openComments: 'text', signoffs: 'option',
  exceptions: 'why', assumptions: 'text', states: 'text',
};

/** A sentence about lines that would print "[object Object]" in the spec, or null. */
export function printsObjects(text) {
  const open = [];
  const lists = new Set();
  for (const [, mark, name] of String(text).matchAll(/\{\{\s*([#^/]?)\s*([\w.]+)\s*\}\}/g)) {
    if (mark === '/') open.pop();
    else if (mark) open.push({ mark, name });
    else if (name === '.') {
      const list = open.findLast((s) => s.mark === '#')?.name;
      if (Object.hasOwn(RECORD_LISTS, list ?? '') && !(list === 'states' && open.some((s) => s.name === 'screens'))) lists.add(list);
    }
  }
  if (!lists.size) return null;
  const [first] = lists;
  const named = lists.size > 3 ? [...[...lists].slice(0, 2), `${lists.size - 2} other lists`] : [...lists];
  return `{{.}} inside ${joinWords(named)} would print “[object Object]” in the spec. Name a field there instead, such as {{${RECORD_LISTS[first]}}} in ${first}.`;
}

// ---------- the editor ----------

const kept = new Map(); // "project/file or from" → what was typed and not saved
const lf = (text) => String(text).replace(/\r\n/g, '\n');
const bare = (file) => file.replace(/^templates\//, '').replace(/\.md$/, '');

function freeName(files, stem) {
  let name = stem;
  for (let i = 2; files.includes(`templates/${name}.md`); i++) name = `${stem}-${i}`;
  return name;
}

/** What is wrong with the template's tags, or null. */
function syntax(text) {
  try { fill(text, {}); return null; } catch (error) { return error.message.replace(/^Template: /, ''); }
}

/** `from`: a built-in id to start a new file from. `file`: a file of the project to edit. */
async function openEditor(ctx, { file = null, from = null, current }, choose) {
  const project = ctx.project();
  let disk = null; // the file as it was read: { text, crlf }
  let start;
  try {
    if (file) {
      const reply = await api.readTemplate(project.id, file);
      disk = { text: lf(reply.text), crlf: reply.text.includes('\r\n') };
      start = disk.text;
    } else {
      start = lf((await import(`/kits/templates/${from}.js`)).default);
    }
  } catch (error) {
    toast(file ? error.message : `The built-in template ${templateName(from)} did not load. Reload the page and try again.`, { quiet: true });
    return;
  }

  const key = `${project.id}/${file ?? `new:${from}`}`;
  const before = kept.get(key);
  const first = { name: file ? bare(file) : freeName(own(ctx), 'ours'), text: start };
  const name = h('input.in.mono', { value: before?.name ?? first.name, maxLength: 80, attrs: { 'aria-label': 'File name', spellcheck: 'false', autofocus: file ? null : true } });
  const area = h('textarea.ta.mono.pb-ed-text', { value: before?.text ?? first.text, attrs: { rows: 18, 'aria-label': 'Template text', spellcheck: 'false', autofocus: file ? true : null } });
  area.setSelectionRange(0, 0); // opens at the top of the file
  const check = h('small.pb-ed-check', { attrs: { 'aria-live': 'polite' } });
  const paintCheck = () => {
    const wrong = syntax(area.value) ?? printsObjects(area.value);
    check.textContent = !area.value.trim() ? 'The template is empty.' : wrong ?? 'The tags open and close as they should.';
    check.classList.toggle('bad', Boolean(wrong) || !area.value.trim());
  };
  const keep = () => {
    if (area.value === first.text && name.value === first.name) kept.delete(key);
    else kept.set(key, { name: name.value, text: area.value });
    paintCheck();
  };
  area.addEventListener('input', keep);
  name.addEventListener('input', keep);
  paintCheck();
  const restored = before ? h('p.pb-ed-kept', h('span', 'This is what you typed before and did not save.'),
    h('button.lk', { type: 'button', onclick: () => { name.value = first.name; area.value = first.text; keep(); restored.hidden = true; area.focus(); } }, file ? 'Read the file again' : 'Start over')) : null;

  const inUse = file && ctx.project().settings?.playbook?.template === file;
  const result = await dialog({
    title: file ? `Edit ${templateName(file)}` : 'New spec template',
    sub: file
      ? `.playout/${file}. Saving changes the file at once.${inUse ? ' The project writes its spec with it.' : ''}`
      : `A copy of ${templateName(from)}. Change it, then save it as a file of this project.`,
    wide: true,
    cls: 'pb-ed-dlg',
    body: h('div.pb-ed',
      restored,
      file ? null : h('div.field', h('label', 'File name'), h('div.pb-ed-name', h('code', '.playout/templates/'), name, h('code', '.md'))),
      h('div.field', h('span.lbl', 'Template'), area,
        h('small', '{{name}} puts in a value. {{#list}} to {{/list}} repeats for each item. What Playout guarantees is added below your text when it leaves it out.'),
        check)),
    actions: [
      { label: 'Cancel', on: () => 'cancel' },
      {
        label: file ? 'Save template' : 'Save and choose', primary: true,
        on: async () => {
          const stem = file ? bare(file) : name.value.trim().replace(/\.md$/i, '');
          const target = file ?? `templates/${stem}.md`;
          if (!stem) { name.focus(); throw new Error('Give the file a name.'); }
          if (!area.value.trim()) { area.focus(); throw new Error('The template is empty.'); }
          // Read again first: a file that changed meanwhile is not replaced unseen.
          const fresh = await api.project(project.id);
          if (!file && (fresh.templates ?? []).some((t) => t.toLowerCase() === target.toLowerCase())) {
            name.focus();
            throw new Error(`There is already a template called ${stem}. Pick another name, or edit that one.`);
          }
          if (file && (fresh.templates ?? []).includes(file)) {
            const now = lf((await api.readTemplate(project.id, file)).text);
            if (now !== disk.text) {
              disk.text = now;
              throw new Error('The file changed on disk since you opened it. Press Save again to replace it.');
            }
          }
          const text = `${area.value.replace(/\n+$/, '')}\n`;
          await api.writeTemplate(project.id, target, disk?.crlf ? text.replace(/\n/g, '\r\n') : text);
          texts.set(`${project.id}/${target}`, text);
          kept.delete(key);
          await actions.openProject(project.id, { quiet: true });
          return { saved: target };
        },
      },
    ],
  });

  if (result?.saved) {
    if (file) toast(`Saved .playout/${result.saved}`);
    else {
      choose(result.saved);
      toast(`Saved .playout/${result.saved}. Save the settings to write specs with it.`, { ms: 5200 });
    }
    // The card that was just saved takes the focus.
    requestAnimationFrame(() => document.querySelector(`[data-k="${CSS.escape(`tpl-${result.saved}`)}"]`)?.focus({ preventScroll: true }));
  } else if (result === 'cancel') kept.delete(key);
  else if (kept.has(key)) toast('What you typed is kept. Open the template again to carry on.', { quiet: true });
}
