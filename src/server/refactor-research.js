// Refactor UI/UX (PL-196): research how other apps do a feature the person already has, and where theirs breaks
// convention. One run per feature, shaped like concept autopilot (autopilot.js): run.json says what each worker is doing
// now, and every change goes out with the job.
//
//   1. Start: the person names the feature, what bothers them, the library and their screens (the running app's address,
//      which is their go-ahead to capture it, or uploads). Playout makes a feature for it.
//   2. Access check: with Mobbin, Playout checks its own connection (mobbin.js) before anything runs. Without access the
//      run waits for the person: connect and recheck, see plans, or continue with web sources.
//   3. Research: capture the current screens, find flows on Mobbin, find examples on the web and read the conventions
//      (workers in parallel), collect the example images, then compare.
//   4. Output under .playout/features/<id>/refactor/: research.md, findings.json, images/ (with sources) and board.json
//      in the refactor board's shape (PL-197, docs/REPOSITORY-FORMAT.md section 5).
//
//   POST /api/projects/:p/refactors                   { about, bothers?, library, app? }: the feature and its run
//   POST /api/projects/:p/features/:f/refactor/uploads { name, data (base64 PNG or JPEG) }: one of the person's screens
//   POST /api/projects/:p/features/:f/refactor/start   { choice?: 'recheck' | 'web' }: check access, then research
//   GET  /api/projects/:p/features/:f/refactor/run     run.json as the page shows it
import fs from 'node:fs';
import path from 'node:path';

import { canBrowse } from '../core/discovery.js';
import {
  ACCESS_OUTCOMES, BOARD_LIMITS, LIBRARIES, MAX_APPS, MAX_UPLOADS, REFACTOR_SHAPES, boardOf, budgetProblems, captureProblems,
  compareProblems, exampleProblems, libraryById, refactorBrief, slugOf,
} from '../core/refactor.js';
import { appAddress, captureApp } from './capture.js';
import { workspace } from './folders.js';
import { registerHttpPackage } from './http.js';
import { checkMobbin, searchMobbin } from './mobbin.js';
import { createFeature } from './pipeline.js';
import { block, guide, steering } from './prompt.js';
import { askForShape, emit, now, recordRun, routeFor, summary, useCore } from './stage.js';
import { readRefactorRun, refactorFolder, refactorFolderProblem, runFile, writeOwnFile } from './refactor-run.js';
import { readJson, writeFileAtomic, writeJson } from './store.js';

export { readRefactorRun, refactorFolder };

const UPLOAD_BYTES = 1_500_000;
const IMAGE_BYTES = 6_000_000;
const IMAGES_PER_APP = 4;

/** The image type of a file's first bytes: png, jpg, gif or webp, else null. */
export function imageKind(bytes) {
  if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 6 && bytes.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

const system = (name) => `${steering()}\n\n${guide(`stages/${name}.md`)}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One image from the web into images/, checked to be an image and kept small. Null when it could not be. */
async function download(url, file, { fetch = globalThis.fetch, signal } = {}) {
  try {
    const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(20_000), headers: { 'user-agent': 'Playout refactor research (local, one person)' } });
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    const kind = bytes.length <= IMAGE_BYTES && imageKind(bytes);
    if (!kind) return null;
    const name = `${file}.${kind}`;
    return { name, bytes };
  } catch { return null; }
}

/** Runs `work` over `items`, at most `n` at a time. */
async function pool(items, n, work) {
  const out = new Array(items.length);
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (at < items.length) { const i = at++; out[i] = await work(items[i], i); }
  }));
  return out;
}

export async function runRefactorResearch(ctx) {
  const started = Date.now();
  const dir = refactorFolder(ctx.projectDir, ctx.featureId);
  const imagesDir = path.join(dir, 'images');
  // Nothing is written, or cleaned up, through a link out of the feature's folder.
  const folderProblem = refactorFolderProblem(ctx.projectDir, ctx.featureId);
  if (folderProblem) return { ok: false, result: { state: 'failed' }, error: folderProblem };
  const run = readJson(path.join(dir, 'run.json'), null);
  if (!run) throw new Error('This feature has no refactor to research.');
  const about = run.about;
  const useMobbin = run.library === 'mobbin' && run.choice !== 'web' && run.access?.ok;
  Object.assign(run, { state: 'running', started: now(), finished: null, now: [], steps: [], error: undefined, counts: null, captureMisses: undefined });
  const asks = [];
  const stopped = () => Boolean(ctx.signal?.aborted);
  const core = await useCore(ctx);
  const shapeOf = (name) => block('output shape', core.describe(REFACTOR_SHAPES[name]));
  const route = routeFor(ctx, 'research');
  const web = canBrowse(route.provider) ? { tools: 'web', repairTools: 'none' } : { tools: 'none' };
  const space = workspace(ctx.project, { sources: true });
  const fetcher = ctx.deps?.fetch ?? globalThis.fetch;

  emit(ctx, 'stage-start', 'refactor', `${route.provider} ${route.model ?? ''} ${route.effort ?? ''}`.trim());
  const save = (text) => {
    writeJson(path.join(dir, 'run.json'), run);
    ctx.onEvent?.({ type: 'status', stage: 'refactor', text: text ?? run.now.at(-1)?.label ?? 'Refactor research', refactor: readRefactorRun(ctx.projectDir, ctx.featureId) });
  };
  const begin = (id, label, worker) => {
    run.steps.push({ id, label, state: 'running', worker });
    run.now.push({ worker, label, since: now() });
    save(label);
  };
  const relabel = (worker, label) => {
    const live = run.now.find((n) => n.worker === worker);
    if (live) live.label = label;
    save(label);
  };
  const end = (id, state, label) => {
    const step = run.steps.find((s) => s.id === id);
    Object.assign(step, { state, ...(label ? { label } : {}) });
    run.now = run.now.filter((n) => n.worker !== step.worker);
    save(step.label);
  };
  const close = (state, error) => {
    run.state = state;
    run.finished = now();
    run.now = [];
    if (error) run.error = error;
    for (const step of run.steps) if (step.state === 'running') step.state = state === 'stopped' ? 'stopped' : 'failed';
    save(state === 'done' ? 'Refactor research finished' : state === 'stopped' ? 'Refactor research stopped' : error);
    if (asks.length) {
      const entry = recordRun(ctx, { stage: 'refactor', started, asks, ok: state === 'done', errors: error ? [error] : [] });
      emit(ctx, 'stage-end', 'refactor', summary(entry));
    }
    return { ok: state === 'done', result: { state, ...run.counts }, error };
  };
  try {
    return await drive();
  } catch (error) {
    if (run.state === 'running') return close('failed', `Refactor research failed: ${error.message}`);
    throw error;
  }

  async function drive() {
    // What the product is comes from its code (the capture plan reads it); until then, and without a capture, its name.
    let product = ctx.project.name || null;
    const brief = () => block('Feature to refactor', { product, feature: about, what_bothers_the_person: run.bothers || null, platforms: ctx.project.settings.targets?.map((t) => t.id) ?? [] });

    // A new run starts from the person's uploads only: images an earlier run collected or captured go, so two runs never mix.
    const kept = new Set((run.uploads ?? []).map((u) => u.file));
    for (const name of fs.existsSync(imagesDir) ? fs.readdirSync(imagesDir) : []) if (!kept.has(name)) fs.rmSync(path.join(imagesDir, name), { force: true });

    // 1. The person's current screens: uploads are already in images/; the running app is captured now.
    begin('capture', `Capturing your ${about} screens`, 'capture');
    const yours = (run.uploads ?? []).map((u) => ({ id: u.id, title: u.title, image: `images/${u.file}` }));
    if (run.app) {
      const plan = await askForShape(ctx, {
        label: 'capture', route, system: system('capture'), shape: REFACTOR_SHAPES.capture, check: captureProblems,
        tools: space ? 'read' : 'none', cwd: space?.cwd, addDirs: space?.others,
        prompt: [brief(), block('app address', run.app), shapeOf('capture')].join('\n\n'),
      });
      asks.push(plan);
      if (stopped()) return close('stopped');
      if (plan.ok) {
        if (plan.value.product?.trim()) product = plan.value.product.trim().slice(0, 200);
        writeJson(path.join(dir, 'capture.json'), { app: run.app, ...plan.value }); // how the screens were reached, to capture them again
        const capture = ctx.deps?.captureApp ?? captureApp;
        const shots = await capture({
          base: run.app, plan: plan.value, outDir: imagesDir, signal: ctx.signal,
          onState: (state, i) => relabel('capture', `Capturing your ${about} screens: ${state.title} (${i + 1} of ${plan.value.states.length})`),
        });
        for (const shot of shots) if (shot.file) yours.push({ id: shot.id, title: shot.title, image: `images/${path.basename(shot.file)}` });
        run.captureMisses = shots.filter((s) => s.error).map((s) => `${s.title}: ${s.error}`);
      } else run.captureMisses = [`No capture plan: ${plan.errors.at(-1) ?? 'no reply'}`];
    }
    if (stopped()) return close('stopped');
    if (!yours.length) return close('failed', `None of your ${about} screens could be captured. Upload screenshots and start again.`);
    end('capture', 'done', `Captured ${yours.length} of your screens`);

    // 2. Workers in parallel: Mobbin's flows then web examples; the conventions alongside.
    const mobbinFlows = [];
    const examplesWork = (async () => {
      if (useMobbin) {
        begin('mobbin', `Finding ${about} flows on Mobbin`, 'mobbin');
        try {
          const flows = await searchMobbin(ctx.deps?.mobbin ?? {}, about, { limit: 4, intent: `Compare our ${about} with how other apps do it.` });
          mobbinFlows.push(...flows.filter((f) => f.screens.length).slice(0, MAX_APPS));
          end('mobbin', 'done', `Found ${plural(mobbinFlows.length, 'flow')} on Mobbin`);
        } catch (error) {
          end('mobbin', 'failed', `Mobbin search failed: ${error.message}`);
        }
        if (stopped()) return null;
      }
      begin('examples', `Finding how other apps do ${about}`, 'examples');
      const examplesPrompt = [brief(), block('mode', web.tools === 'web' ? 'web' : 'recall'),
        mobbinFlows.length ? block('Already found on Mobbin', mobbinFlows.map((f) => ({ app: f.app, flow: f.title, platform: f.platform, link: f.url, steps: f.screens.map((s) => s.title) }))) : null,
        block('apps wanted', Math.max(3, MAX_APPS - mobbinFlows.length)), shapeOf('examples')].filter(Boolean).join('\n\n');
      const examplesAsk = (prompt) => askForShape(ctx, {
        label: 'examples', route, system: system('examples'), shape: REFACTOR_SHAPES.examples, ...web, prompt,
        check: (v) => exampleProblems(v, { mobbinApps: mobbinFlows.length, sources: false }),
      });
      let ask = await examplesAsk(examplesPrompt);
      asks.push(ask);
      if (stopped()) return null;
      // Drawn from one source: asked once more, with the same tools, for apps from another. A reply that still has one
      // source is kept rather than failing the run: a repair without the web could only make a second source up.
      const thin = ask.ok ? exampleProblems(ask.value, { mobbinApps: mobbinFlows.length }) : [];
      if (thin.length) {
        relabel('examples', 'Looking for a second source of examples');
        const again = await examplesAsk([examplesPrompt,
          block('Your examples', ask.value),
          block('Problems', thin.map((p) => `${p.path}: ${p.msg}`)),
          'Find apps from another source (another gallery, help centers or teardowns), replacing ones from the first where needed. Reply with all the examples again.'].join('\n\n'));
        asks.push(again);
        if (stopped()) return null;
        if (again.ok && !exampleProblems(again.value, { mobbinApps: mobbinFlows.length }).length) ask = again;
      }
      end('examples', ask.ok ? 'done' : 'failed', ask.ok ? `Found ${plural(ask.value.apps.length, 'app')} on the web` : 'Web examples could not be found');
      return ask.ok ? ask.value : { apps: [], sources: [] };
    })();
    const conventionsWork = (async () => {
      begin('conventions', `Reading the conventions for ${about}`, 'conventions');
      const ask = await askForShape(ctx, {
        label: 'conventions', route, system: system('conventions'), shape: REFACTOR_SHAPES.conventions, ...web,
        prompt: [brief(), block('mode', web.tools === 'web' ? 'web' : 'recall'), shapeOf('conventions')].join('\n\n'),
      });
      asks.push(ask);
      if (stopped()) return null;
      end('conventions', ask.ok ? 'done' : 'failed', ask.ok ? `Read ${plural(ask.value.patterns.length, 'convention')}` : 'Conventions could not be read');
      return ask.ok ? ask.value : { patterns: [], sources: [] };
    })();
    const [examples, conventions] = await Promise.all([examplesWork, conventionsWork]);
    if (stopped()) return close('stopped');

    // The apps: Mobbin's first, then the web's, one entry per app name.
    const apps = [];
    const seen = new Set();
    for (const f of mobbinFlows) {
      if (seen.has(f.app.toLowerCase())) continue;
      seen.add(f.app.toLowerCase());
      apps.push({ name: f.app, platform: f.platform, what: f.title, source: { name: 'Mobbin', url: f.url ?? 'https://mobbin.com' }, steps: f.screens.map((s) => ({ title: s.title, page: s.page ?? f.url, image: s.image })) });
    }
    for (const a of examples.apps) {
      if (seen.has(a.name.toLowerCase()) || apps.length >= MAX_APPS) continue;
      seen.add(a.name.toLowerCase());
      apps.push(a);
    }
    if (apps.length < 2) return close('failed', `Too few examples of ${about} were found to compare (${apps.length}).`);

    // 3. The examples' images, with their sources. A step without an image keeps its link.
    begin('images', `Collecting screens of ${plural(apps.length, 'app')}`, 'images');
    const collected = await pool(apps.map((app) => app.steps.slice(0, IMAGES_PER_APP).map((step, i) => ({ app, step, i }))).flat(), 6, async ({ app, step, i }) => {
      const url = appAddress(step.image);
      const got = url && (await download(url.href, `${slugOf(app.name, 'app')}-${i + 1}`, { fetch: fetcher, signal: ctx.signal }));
      if (got) { fs.mkdirSync(imagesDir, { recursive: true }); writeOwnFile(path.join(imagesDir, got.name), got.bytes); }
      return { app: app.name, i, image: got ? `images/${got.name}` : null };
    });
    const imageOf = (name, i) => collected.find((c) => c.app === name && c.i === i)?.image ?? null;
    const shown = collected.filter((c) => c.image).length;
    end('images', 'done', `Collected ${plural(shown, 'screen')} of other apps`);
    if (stopped()) return close('stopped');

    // 4. The comparison: the orchestrator looks at the person's screens and the examples, and lines them up by step.
    begin('compare', `Comparing ${plural(apps.length, 'app')} with your ${about}`, 'orchestrator');
    const appsOut = apps.map((a) => ({
      name: a.name, platform: a.platform, what: a.what, source: a.source, different: '',
      screens: a.steps.slice(0, IMAGES_PER_APP).map((s, i) => ({ id: `s${i + 1}`, title: s.title, image: imageOf(a.name, i), source: { name: a.source.name, url: s.page ?? a.source.url } })),
    }));
    const known = { screens: yours.map((s) => s.id), apps: new Map(appsOut.map((a) => [a.name, a.screens.map((s) => s.id)])) };
    const comparePrompt = [brief(),
      block('Your screens', yours.map((s) => ({ id: s.id, title: s.title, file: s.image }))),
      block('Examples', appsOut.map((a) => ({ app: a.name, platform: a.platform, what: a.what, source: a.source, screens: a.screens.map((s) => ({ id: s.id, title: s.title, page: s.source.url, file: s.image })) }))),
      block('Conventions', conventions.patterns),
      block('board limits', BOARD_LIMITS),
      shapeOf('compare')].join('\n\n');
    const compareAsk = (prompt) => askForShape(ctx, {
      label: 'compare', route, system: system('compare'), shape: REFACTOR_SHAPES.compare, check: (v) => compareProblems(v, known),
      tools: 'read', cwd: dir, addDirs: space ? [space.cwd, ...space.others] : undefined, prompt,
    });
    const compared = await compareAsk(comparePrompt);
    asks.push(compared);
    if (stopped()) return close('stopped');
    if (!compared.ok) return close('failed', `Comparing failed: ${compared.errors.at(-1) ?? 'no reply'}`);
    let c = compared.value;
    // Over the board's limits: asked once to cut it down. What is still over is trimmed when the board is written.
    const over = budgetProblems(c);
    if (over.length) {
      relabel('orchestrator', 'Cutting the board down to what matters most');
      const cut = await compareAsk([comparePrompt,
        block('Your comparison', c),
        block('Over the board\'s limits', over.map((p) => `${p.path}: ${p.msg}`)),
        'Cut the comparison down to the board limits: keep what matters most, first, and move the rest to markdown. Reply with the whole comparison again.'].join('\n\n'));
      asks.push(cut);
      if (stopped()) return close('stopped');
      if (cut.ok) c = cut.value;
    }
    const different = new Map(c.apps.map((a) => [a.name.toLowerCase(), a.different]));
    for (const a of appsOut) a.different = different.get(a.name.toLowerCase()) ?? '';
    const board = boardOf({
      about, updated: now(), question: c.question, takeaway: c.takeaway, yours, apps: appsOut, steps: c.steps, order: c.apps.map((a) => a.name),
      cells: c.apps.flatMap((a) => a.cells.map((cell) => ({ app: a.name, ...cell }))), findings: c.findings,
    });
    end('compare', 'done', `Found ${plural(board.findings.length, 'finding')} across ${plural(board.steps.length, 'step')}`);

    // 5. The files.
    const sources = [...examples.sources, ...conventions.sources, ...conventions.patterns.flatMap((p) => p.sources)];
    const unique = [...new Map(sources.filter((s) => s.ref).map((s) => [s.ref, s])).values()];
    const link = (s) => (s.url ? `[${s.name}](${s.url})` : s.name);
    const markdown = [
      `# Refactor research: ${about}`,
      run.bothers ? `What bothers the owner: ${run.bothers}` : null,
      c.question ? `**${c.question.trim()}** ${c.takeaway?.trim() ?? ''}`.trim() : null,
      c.markdown.trim(),
      '## Your screens',
      yours.map((s) => `- **${s.title}** (\`${s.id}\`): ${s.image}`).join('\n'),
      '## Examples and their sources',
      appsOut.map((a) => [`### ${a.name}${a.platform ? ` (${a.platform})` : ''}`, a.what, a.different ? `What it does differently: ${a.different}` : null, `Source: ${link(a.source)}`,
        a.screens.map((s) => `- ${s.title}: ${s.image ?? 'no image kept'} (${link(s.source)})`).join('\n')].filter(Boolean).join('\n\n')).join('\n\n'),
      '## Sources',
      unique.map((s) => `- [${s.title}](${s.ref})`).join('\n') || '- None: the conventions are written from what the agent knows, so they are assumed.',
    ].filter(Boolean).join('\n\n');
    writeFileAtomic(path.join(dir, 'research.md'), `${markdown}\n`);
    writeJson(path.join(dir, 'findings.json'), {
      about, bothers: run.bothers || null, product, question: c.question, takeaway: c.takeaway, yours, apps: appsOut,
      steps: c.steps, findings: c.findings, conventions: conventions.patterns, sources: unique,
    });
    writeJson(path.join(dir, 'board.json'), board);
    run.counts = { screens: yours.length, apps: apps.length, images: shown, findings: board.findings.length };
    return close('done');
  }
}

// ---------- the HTTP package ----------

const isText = (v, max) => typeof v === 'string' && v.trim() && v.length <= max;

/** Checks access when the run needs it and starts the research, or leaves the run waiting for the person's choice. */
async function checkThenStart(request, helpers, { dir, p, f }, choice) {
  const file = runFile(dir, f);
  const run = readJson(file, null);
  if (!run) throw helpers.missing('This feature has no refactor.');
  if (helpers.runningOf({ project: p, feature: f }).length) throw helpers.conflict('Research is already running for this feature.');
  if (choice === 'web') run.choice = 'web';
  if (run.library === 'mobbin' && run.choice !== 'web') {
    run.state = 'checking';
    writeJson(file, run);
    const check = helpers.deps.checkMobbin ?? checkMobbin;
    run.access = await check(helpers.deps.mobbin ?? {});
    if (!run.access.ok) {
      run.state = 'waiting';
      writeJson(file, run);
      helpers.announce(dir, p, f, request.person.name);
      return { refactor: readRefactorRun(dir, f) };
    }
  }
  run.state = 'running';
  writeJson(file, run);
  const reply = helpers.featureJob({ ...request, params: { p, f } }, 'refactor', 'refactor', (ctx) => runRefactorResearch(ctx), { stage: 'refactor' });
  return { ...reply, refactor: readRefactorRun(dir, f) };
}

export const refactorResearchPackage = {
  name: 'refactor-research',
  routes: [
    {
      method: 'POST',
      path: '/api/projects/:p/refactors',
      action: 'feature.add',
      async handler(request, helpers) {
        const { params, body = {}, person } = request;
        const dir = helpers.projectDirOf(params.p);
        const project = helpers.projectOf(dir);
        if (!workspace(project, { sources: true })) throw helpers.conflict('Refactor UI/UX is for a project with code. Add its code folder in Settings first.');
        const { about, bothers, library = 'mobbin', app } = body;
        if (!isText(about, 120)) throw helpers.bad('Say which feature to refactor ("about"), in up to 120 characters.');
        if (bothers != null && (typeof bothers !== 'string' || bothers.length > 2000)) throw helpers.bad('"bothers" is text of up to 2000 characters.');
        if (!libraryById(library)) throw helpers.bad(`"library" is one of ${LIBRARIES.map((l) => l.id).join(', ')}.`);
        if (app != null && app !== '' && !appAddress(app)) throw helpers.bad('The app address starts with http:// or https://.');
        const record = await createFeature(dir, {
          brief: refactorBrief({ about, bothers }), title: `Refactor ${about.trim()}`, size: 'improvement', mode: 'standard',
          who: { by: person.name, seat: person.seat }, deps: helpers.deps,
        });
        writeJson(runFile(dir, record.id), { about: about.trim(), bothers: bothers?.trim() || '', library, app: app ? appAddress(app).href : null, uploads: [], choice: null, access: null, state: 'new', now: [], steps: [] });
        helpers.announce(dir, params.p, record.id, person.name);
        return { record, refactor: readRefactorRun(dir, record.id) };
      },
    },
    {
      method: 'POST',
      path: '/api/projects/:p/features/:f/refactor/uploads',
      action: 'run',
      handler({ params, body = {} }, helpers) {
        const dir = helpers.projectDirOf(params.p);
        const f = helpers.featureOf(dir, params.f);
        const file = runFile(dir, f);
        const folderProblem = refactorFolderProblem(dir, f);
        if (folderProblem) throw helpers.conflict(folderProblem);
        const run = readJson(file, null);
        if (!run) throw helpers.missing('This feature has no refactor.');
        if (!['new', 'waiting'].includes(run.state)) throw helpers.conflict('Screens are added before research starts.');
        if ((run.uploads ?? []).length >= MAX_UPLOADS) throw helpers.bad(`Up to ${MAX_UPLOADS} screens.`);
        const bytes = typeof body.data === 'string' ? Buffer.from(body.data, 'base64') : Buffer.alloc(0);
        const kind = imageKind(bytes);
        if (!kind || !['png', 'jpg'].includes(kind)) throw helpers.bad('A screen is a PNG or JPEG image.');
        if (bytes.length > UPLOAD_BYTES) throw helpers.bad('A screen is at most 1.5 MB.');
        const n = (run.uploads ?? []).length + 1;
        const name = `yours-upload-${n}.${kind}`;
        const images = path.join(refactorFolder(dir, f), 'images');
        fs.mkdirSync(images, { recursive: true });
        writeOwnFile(path.join(images, name), bytes);
        const title = typeof body.name === 'string' && body.name.trim() ? body.name.trim().replace(/\.(png|jpe?g)$/i, '').slice(0, 80) : `Screen ${n}`;
        run.uploads = [...(run.uploads ?? []), { id: `upload-${n}`, title, file: name }];
        writeJson(file, run);
        return { refactor: readRefactorRun(dir, f) };
      },
    },
    {
      method: 'POST',
      path: '/api/projects/:p/features/:f/refactor/start',
      action: 'run',
      async handler(request, helpers) {
        const { params, body = {} } = request;
        const dir = helpers.projectDirOf(params.p);
        const f = helpers.featureOf(dir, params.f);
        if (body.choice != null && !['recheck', 'web'].includes(body.choice)) throw helpers.bad('"choice" is "recheck" or "web".');
        const folderProblem = refactorFolderProblem(dir, f);
        if (folderProblem) throw helpers.conflict(folderProblem);
        const run = readJson(runFile(dir, f), null);
        if (run && !run.app && !(run.uploads ?? []).length) throw helpers.bad('Give the address of your running app or upload screenshots of it first.');
        return checkThenStart(request, helpers, { dir, p: params.p, f }, body.choice);
      },
    },
    {
      method: 'GET',
      path: '/api/projects/:p/features/:f/refactor/run',
      action: 'read',
      handler({ params }, helpers) {
        const dir = helpers.projectDirOf(params.p);
        const f = helpers.featureOf(dir, params.f);
        return { refactor: readRefactorRun(dir, f), outcomes: ACCESS_OUTCOMES, libraries: LIBRARIES };
      },
    },
  ],
};

export function registerRefactorResearchServer() {
  registerHttpPackage(refactorResearchPackage);
}
