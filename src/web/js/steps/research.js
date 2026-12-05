// Research: what `ground` found (stack, navigation, components and how each is known) and what `research`
// found (summary, findings, what is settled). Every line carries its footing.
// Left: an outline. Center: the document. Right: the selected line, with its source.

import { webReference } from '/core/discovery.js';
import { stateBlock } from '../chrome.js';
import { infoCard } from '../layout/info-card.js';
import { createResearchCount } from '../research/count.js';
import { clear, footingTag, h, icon, plural } from '../ui.js';
import { lookedAs, providerName } from './common.js';

const KIND = { sdk: 'Platform SDK', 'design-system': 'Design system', custom: 'Built in the app' };
const FOOTING_TEXT = {
  read: 'Read from a file in the repository, or from a web page it names.',
  stated: 'Stated by a person, in the brief or the project files.',
  assumed: 'Assumed from the platform’s usual way of building. Engineering confirms or corrects it at hand-off.',
};

/**
 * How the findings on the page were looked up, as the run recorded it. A run written before that says so only
 * when the web was asked for and missed (`note`); otherwise it shows in the findings: from memory, every one is
 * assumed and cites no page.
 */
function lookedUp(record) {
  const { research } = record.stage;
  if (!research) return null;
  const run = (record.runs ?? []).findLast((x) => x.stage === 'research' && x.ok);
  const said = lookedAs(run);
  const missed = said ? said.wanted && !said.web : run?.note?.startsWith('asked for "web" research');
  if (missed) return `Researched from memory. ${run.lookup_why ?? `The ${providerName({ id: run.provider })} route had no web mode when this ran`}.`;
  const web = said ? said.web : research.findings.some((f) => f.footing !== 'assumed' || f.sources?.some((s) => /^https?:\/\//.test(s.ref ?? '')));
  return web ? 'Researched on the web. A finding marked read names the pages it came from.' : 'Researched without reading any web page, so every finding is assumed.';
}

/** True when the research read nothing: it ran without the web and no finding names a source. */
function readNothing(record) {
  const findings = record.stage.research?.findings ?? [];
  return findings.length > 0 && findings.every((f) => !f.sources?.length) && !lookedAs((record.runs ?? []).findLast((x) => x.stage === 'research' && x.ok))?.web;
}
const NOTHING_READ = 'Nothing was read in this mode, so no finding has a source.';

export default {
  id: 'research',
  label: 'Research',

  status(view, state) {
    const job = state?.job;
    if (job?.state === 'running' && ['ground', 'research'].includes(job.stage)) return 'running';
    if (!view) return 'empty';
    if (view.has.research) return 'done';
    return view.has.ground ? 'ready' : 'empty';
  },

  mount(ctx) {
    const { left, center, right, state, frame } = ctx;
    let selected = null; // { kind, id }
    const ending = createResearchCount();

    const outline = h('div.pane-b');
    left.append(h('div.pane-h', h('h2', 'Research'), h('p', 'What the agents found, and how it is known')), outline);
    const docIn = h('div.doc-in.rs');
    const doc = h('div.doc', docIn);
    center.append(doc);

    // ---------- the lines, each with an id, a section, and what the right pane shows ----------
    function linesOf(record) {
      const g = record.stage.ground, r = record.stage.research;
      const L = [];
      if (g) {
        g.stack.forEach((x, i) => L.push({ sec: 'stack', kind: 'stack', id: `stack-${i}`, footing: x.footing, title: x.v, k: x.k, ref: x.ref }));
        L.push({ sec: 'nav', kind: 'nav', id: 'nav', footing: g.navigation.footing, title: g.navigation.pattern, places: g.navigation.places, ref: g.navigation.ref });
        g.catalog.forEach((x, i) => L.push({ sec: 'catalog', kind: 'component', id: `c-${i}`, footing: x.footing, title: x.name, node: x.node, built: x.built_with, ckind: x.kind, limits: x.limits, ref: x.ref }));
        g.conventions.forEach((x) => L.push({ sec: 'conv', kind: 'convention', id: `cv-${x.id}`, footing: x.footing, title: x.text, ref: x.ref }));
      }
      if (r) {
        r.findings.forEach((x) => L.push({ sec: 'findings', kind: 'finding', id: `f-${x.id}`, footing: x.footing, title: x.claim, detail: x.detail, sources: x.sources }));
        r.settled.forEach((x) => L.push({ sec: 'settled', kind: 'settled', id: `s-${x.id}`, footing: x.footing, title: x.text, source: x.source }));
      }
      return L;
    }

    const SECTIONS = [
      { id: 'summary', title: 'Summary', from: 'research' },
      { id: 'findings', title: 'Findings', from: 'research', lead: 'What can change a decision. Each keeps its sources.' },
      { id: 'settled', title: 'Settled by convention', from: 'research', lead: 'Answered without asking you. Listed so you can disagree.' },
      { id: 'stack', title: 'How it is built', from: 'ground' },
      { id: 'nav', title: 'Navigation', from: 'ground' },
      { id: 'catalog', title: 'Components', from: 'ground', lead: 'What each part of a screen is built with, and how that is known.' },
      { id: 'conv', title: 'Conventions', from: 'ground' },
      { id: 'risk', title: 'Risk areas', from: 'ground' },
    ];

    function row(line) {
      const on = selected?.id === line.id;
      const pick = () => select(line);
      if (line.kind === 'component') {
        return h(`button.rw${on ? '.on' : ''}`, { type: 'button', data: { line: line.id }, onclick: pick },
          footingTag(line.footing), h('b', line.title, h('small', line.built)), h('em', line.node));
      }
      if (line.kind === 'stack') return h(`button.rw${on ? '.on' : ''}`, { type: 'button', data: { line: line.id }, onclick: pick }, footingTag(line.footing), h('b', h('span.k', line.k), line.title), h('em', line.ref ?? ''));
      if (line.kind === 'finding') {
        return h(`button.rw${on ? '.on' : ''}`, { type: 'button', data: { line: line.id }, onclick: pick },
          footingTag(line.footing), h('b', line.title, line.detail ? h('small.clamp', line.detail) : null), h('em', readNothing(state.get().view.record) ? '' : plural(line.sources?.length ?? 0, 'source')));
      }
      if (line.kind === 'settled') return h(`button.rw${on ? '.on' : ''}`, { type: 'button', data: { line: line.id }, onclick: pick }, footingTag(line.footing), h('b', line.title, h('small', line.source)), h('em', ''));
      if (line.kind === 'nav') {
        return h(`button.rw${on ? '.on' : ''}`, { type: 'button', data: { line: line.id }, onclick: pick },
          footingTag(line.footing), h('b', line.title, h('span.chips.rs-places', line.places.map((p) => h('span.chip.on', p)))), h('em', line.ref ?? ''));
      }
      return h(`button.rw${on ? '.on' : ''}`, { type: 'button', data: { line: line.id }, onclick: pick }, footingTag(line.footing), h('b', line.title), h('em', line.ref ?? ''));
    }

    // ---------- the document ----------
    function paintDoc() {
      const s = state.get();
      const view = s.view;
      const record = view?.record;
      const running = s.job?.state === 'running' && ['ground', 'research'].includes(s.job.stage);
      if (!record) return;
      const g = record.stage.ground, r = record.stage.research;
      if (!g && !r) {
        clear(docIn, running ? runningBlock(s) : stateBlock({
          glyph: 'search', title: 'Nothing found yet',
          text: 'Research reads the project and the brief, then lists what it found with how each line is known. It starts from the brief.',
          acts: [h('button.btn.pri', { type: 'button', onclick: () => ctx.actions.run({ from: 'ground', to: 'facts' }) }, 'Run research'), h('button.btn', { type: 'button', onclick: () => frame.go('brief') }, 'Read the brief first')],
        }));
        paintOutline([]);
        return;
      }
      const lines = linesOf(record);
      const count = (f) => lines.filter((l) => l.footing === f).length;
      const by = (sec) => lines.filter((l) => l.sec === sec);
      const head = h('header',
        h('div.doc-k', h('span', 'Research'), h('span', '·'), h('b', record.title)),
        h('h1', 'What research found'),
        h('p.doc-l', r?.summary ?? 'The project has been read. The feature itself has not been researched yet.'),
        h('div.rs-count',
          h('span', footingTag('read'), ` ${count('read')}`),
          h('span', footingTag('stated'), ` ${count('stated')}`),
          h('span', footingTag('assumed'), ` ${count('assumed')}`),
          h('p', view.footing),
          view.groundCurrent ? null : h('p.bl-warn', h('b', 'Out of date. '), 'The targets changed which kit builds this feature. The next run reads the project again.'),
          r ? h('p.rs-mode', icon('search'), h('span', lookedUp(record))) : null),
        running ? h('div.rs-live', h('i.job-dot'), h('span.mono', s.job.line || 'Working')) : null);
      const sections = SECTIONS.filter((sec) => sec.id !== 'summary').map((sec) => {
        const has = sec.from === 'ground' ? g : r;
        if (!has) {
          return h('section', { id: `rs-${sec.id}`, data: { sec: sec.id } }, h('h2', sec.title),
            h('p.rs-none', sec.from === 'research' ? (running ? 'Researching now.' : 'Not researched yet. Run research from the brief.') : 'The project has not been read yet.'));
        }
        if (sec.id === 'risk') {
          return h('section', { id: 'rs-risk', data: { sec: 'risk' } }, h('h2', sec.title, h('em', String(g.risk_areas.length))),
            g.risk_areas.length ? h('ul.rs-risk', g.risk_areas.map((t) => h('li', t))) : h('p.rs-none', 'None named.'),
            [...(g.notes ?? []), ...(r?.notes ?? [])].length ? h('div.rs-notes', h('h3', 'Notes'), h('ul', [...g.notes, ...(r?.notes ?? [])].map((t) => h('li', t)))) : null);
        }
        const items = by(sec.id);
        return h('section', { id: `rs-${sec.id}`, data: { sec: sec.id } },
          h('h2', sec.title, h('em', String(items.length))),
          sec.lead ? h('p', sec.id === 'findings' && readNothing(record) ? `What can change a decision. ${NOTHING_READ}` : sec.lead) : null,
          items.length ? h('div.rows', items.map(row)) : h('p.rs-none', 'Nothing here.'));
      });
      const infoSec = g
        ? h('section', { id: 'rs-info', data: { sec: 'info' } },
          h('h2', 'What layout works from'),
          h('p', 'Targets, components, navigation, text size, right to left, longest language, brand and accessibility, each with its footing.'),
          infoCard(record, s.project?.settings))
        : null;
      clear(docIn, head, ...sections, infoSec, ending.section(view), h('footer.rs-next',
        h('p', !s.view.has.facts ? 'Next, the facts: who it is for, what should change, what data it can use, where it ships.'
          : s.view.facts.some((f) => record.facts[f.id]?.state !== 'confirmed') ? 'The facts are ready for you to confirm.' : 'The facts are confirmed.'),
        h('button.btn.pri', { type: 'button', onclick: () => frame.go('decide') }, 'Go to Decide', icon('arrow'))));
      paintOutline(lines);
      spy();
    }

    function runningBlock(s) {
      return h('div.rs-wait',
        h('div.doc-k', h('span', 'Research'), h('span', '·'), h('b', 'running')),
        h('h1', 'Reading the project'),
        h('div.rs-live', h('i.job-dot'), h('span.mono', s.job?.line || 'Starting')),
        h('div.skel-rows', { style: { padding: '8px 0' } }, [80, 64, 92, 48, 70, 56].map((w) => h('span.skel', { style: { width: `${w}%` } }))));
    }

    // ---------- left: the outline ----------
    let outlineKey = '';
    function paintOutline(lines) {
      const s = state.get();
      const record = s.view?.record;
      const key = lines.map((l) => l.id).join() + (selected?.id ?? '');
      if (key === outlineKey && outline.firstChild) return;
      outlineKey = key;
      if (!lines.length) {
        clear(outline, h('p.pane-note', s.job?.state === 'running' ? 'The outline fills in as research finishes.' : 'Nothing to outline yet. Research starts from the brief.'));
        return;
      }
      const count = (sec) => lines.filter((l) => l.sec === sec).length;
      const item = (id, title, n, sub) => h(`button.oti${sub ? '.sub' : ''}`, { type: 'button', data: { go: id }, onclick: () => jump(id) }, h('strong', title, n != null ? h('em', String(n)) : null));
      clear(outline,
        record?.stage.research ? [
          h('h4', 'The feature'),
          h('div.ot', item('summary', 'Summary'), item('findings', 'Findings', count('findings')),
            ...lines.filter((l) => l.sec === 'findings').slice(0, 8).map((l) => h(`button.oti.sub${selected?.id === l.id ? '.on' : ''}`, { type: 'button', onclick: () => select(l, true) }, h('strong', h('span.ell', l.title)))),
            item('settled', 'Settled by convention', count('settled')), item('left', 'What is left to decide')),
        ] : null,
        h('h4', 'The project'),
        h('div.ot', item('stack', 'How it is built', count('stack')), item('nav', 'Navigation'), item('catalog', 'Components', count('catalog')), item('conv', 'Conventions', count('conv')), item('risk', 'Risk areas', record?.stage.ground?.risk_areas.length), record?.stage.ground ? item('info', 'What layout works from') : null));
    }

    function jump(id) {
      const target = id === 'summary' ? docIn.firstElementChild : docIn.querySelector(`#rs-${id}`);
      target?.scrollIntoView({ block: 'start' });
    }

    // the outline follows the scroll
    let spyOn = null;
    function spy() {
      const secs = [...docIn.querySelectorAll('section[data-sec]')];
      const top = doc.scrollTop + 80;
      let cur = doc.scrollTop < 40 ? 'summary' : secs.filter((x) => x.offsetTop <= top).at(-1)?.dataset.sec ?? 'summary';
      if (doc.scrollTop + doc.clientHeight >= doc.scrollHeight - 4) cur = secs.at(-1)?.dataset.sec ?? cur;
      if (cur === spyOn) return;
      spyOn = cur;
      for (const b of outline.querySelectorAll('[data-go]')) b.classList.toggle('on', b.dataset.go === cur);
    }
    doc.addEventListener('scroll', () => requestAnimationFrame(spy), { passive: true });

    // ---------- selection and the right pane ----------
    function select(line, scroll = false) {
      selected = selected?.id === line.id ? null : { id: line.id };
      for (const b of docIn.querySelectorAll('.rw')) b.classList.toggle('on', b.dataset.line === selected?.id);
      outlineKey = '';
      paintOutline(linesOf(state.get().view.record));
      spyOn = null;
      spy();
      paintRight();
      if (scroll && selected) docIn.querySelector(`[data-line="${CSS.escape(line.id)}"]`)?.scrollIntoView({ block: 'center' });
    }

    function paintRight() {
      const s = state.get();
      const record = s.view?.record;
      if (!record) return;
      const line = selected && linesOf(record).find((l) => l.id === selected.id);
      if (line) return clear(right, ...detail(line), h('div.sec-act', h('button.btn.wide', { type: 'button', onclick: () => select(line) }, 'Close')));
      const lines = linesOf(record);
      const n = (f) => lines.filter((l) => l.footing === f).length;
      clear(right,
        h('div.sec', h('div.sec-k', 'How it is known'), h('h3', lines.length ? `${plural(lines.length, 'line')}, each with its footing` : 'Every line says how it is known'),
          h('ul.rs-legend',
            ['read', 'stated', 'assumed'].map((f) => h('li', footingTag(f), h('span', FOOTING_TEXT[f]), h('b', String(n(f))))))),
        s.view.assumptions.length ? h('div.sec', { style: { '--d': 1 } }, h('h4', `${plural(s.view.assumptions.length, 'assumption')} for engineering`),
          h('ul.kv', s.view.assumptions.slice(0, 6).map((a) => h('li', a.text))),
          s.view.assumptions.length > 6 ? h('p', { style: { marginTop: '6px' } }, `And ${s.view.assumptions.length - 6} more.`) : null) : null,
        h('div.sec', { style: { '--d': 2 } }, h('h4', 'Select a line'), h('p', 'Pick a finding or a component to see where it came from.')),
        record.stage.research ? h('div.sec-act', h('button.btn.pri.wide', { type: 'button', onclick: () => frame.go('decide') }, 'Go to Decide')) : null);
    }

    function detail(line) {
      const how = h('div.sec', { style: { '--d': 2 } }, h('h4', 'How it is known'),
        h('div.rs-how', footingTag(line.footing), h('span', FOOTING_TEXT[line.footing] ?? '')),
        line.ref ? h('ul.src', h('li', h('code', line.ref))) : null);
      const kinds = { stack: 'Stack', nav: 'Navigation', component: 'Component', convention: 'Convention', finding: 'Finding', settled: 'Settled by convention' };
      const head = h('div.sec', h('div.sec-k', h('span', kinds[line.kind]), line.kind === 'component' ? h('span.tag', KIND[line.ckind] ?? line.ckind) : footingTag(line.footing)),
        h('h3', line.kind === 'stack' ? `${line.k}: ${line.title}` : line.title));
      if (line.kind === 'component') {
        return [head,
          h('div.sec', { style: { '--d': 1 } }, h('dl.rs-dl',
            h('dt', 'Node'), h('dd.mono', line.node),
            h('dt', 'Built with'), h('dd', line.built),
            line.limits ? [h('dt', 'Limits'), h('dd', line.limits)] : null)),
          how];
      }
      if (line.kind === 'finding') {
        return [head,
          line.detail ? h('div.sec', { style: { '--d': 1 } }, h('p.rs-detail', line.detail)) : null,
          h('div.sec', { style: { '--d': 2 } }, h('h4', 'Sources'),
            line.sources?.length ? h('ul.src', line.sources.map((source) => {
              const url = webReference(source.ref);
              return h('li', url ? h('a.lk', { href: url, target: '_blank', rel: 'noopener noreferrer' }, source.title) : h('span', source.title),
                source.ref ? h('code', { style: { display: 'block' } }, source.ref) : null);
            })) : h('p', readNothing(state.get().view.record) ? NOTHING_READ : 'No source given.'),
            h('div.rs-how', { style: { marginTop: '12px' } }, footingTag(line.footing), h('span', FOOTING_TEXT[line.footing] ?? '')))];
      }
      if (line.kind === 'settled') return [head, h('div.sec', { style: { '--d': 1 } }, h('h4', 'Source'), h('p', line.source)), how];
      if (line.kind === 'nav') return [head, h('div.sec', { style: { '--d': 1 } }, h('h4', 'Places'), h('div.chips', line.places.map((p) => h('span.chip.on', p)))), how];
      return [head, how];
    }

    state.select((s) => [s.view, s.job?.state, s.job?.stage], () => { paintDoc(); paintRight(); });
    state.select((s) => s.job?.line, () => {
      const live = docIn.querySelector('.rs-live .mono');
      if (live) live.textContent = state.get().job?.line || 'Working';
    }, { now: false });
  },
};
