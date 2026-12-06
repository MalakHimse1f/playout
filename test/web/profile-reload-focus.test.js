import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

// PL-130: every action that reloads Settings > Profile redraws the whole view. Focus goes back to the control
// that was used (or the one that took its place), and a correction typed but not sent stays in its box.
test('reloading the profile view keeps focus on the control used and keeps unsent corrections', { skip }, async (t) => {
  const dir = tempDir(t);
  const state = new URL('../../src/web/js/state.js', import.meta.url).href;
  const profile = new URL('../../src/web/js/settings/profile.js', import.meta.url).href;
  const imports = {
    '/core/': new URL('../../src/core/', import.meta.url).href,
    [state]: pathToFileURL(path.join(dir, 'state.mjs')).href,
  };
  write(dir, {
    'state.mjs': `export const getState = () => ({ me: { name: 'Morgan', seat: 'engineering', owner: true }, project: { id: 'habits' } });
    export const STAGE_NAMES = {};
    export function routingFor() {}
    export function registerDeriveSelector() {}`,
    'reload.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { profileSection } from ${JSON.stringify(profile)};
        requestAnimationFrame = (callback) => setTimeout(callback, 16);
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const $ = (k) => document.querySelector('[data-k="' + k + '"]');
        const focused = () => document.activeElement?.closest?.('[data-k]')?.dataset.k ?? document.activeElement?.tagName;
        const button = (label) => [...document.querySelectorAll('.dlg button')].find((b) => b.textContent.startsWith(label));
        // A keyboard press on a focused button: focus it, then the click Enter fires.
        const press = (el) => { el.focus(); el.click(); };
        const type = (el, text) => { el.focus(); el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };

        const doc = (digest, reason) => ({ v: 1, appName: 'Habits', route: 'interview', date: '2026-12-05T00:00:00Z', author: 'Morgan', reason,
          parentDigest: null, stack: [{ id: 'framework', key: 'Framework', value: 'React', evidence: { kind: 'assumed', basis: 'unspecified default' } }],
          designSystem: { name: 'unknown', package: 'unknown', tokens: 'unknown', docs: 'unknown', evidence: { kind: 'assumed', basis: 'unspecified default' } },
          navigation: { pattern: 'unknown', places: [], evidence: { kind: 'assumed', basis: 'unspecified default' } },
          conventions: [], riskAreas: [], catalog: [], digest });
        const first = doc('aaaaaaaaaaaaaaaaaaaaaaaa', 'First');
        const second = doc('bbbbbbbbbbbbbbbbbbbbbbbb', 'Second');
        let folders = [{ label: 'web', path: '../web', primary: true, revision: 'r1' }];
        let proposals = [];
        fetch = async (url, options = {}) => {
          await wait(30);
          if (options.method === 'POST') {
            if (url.endsWith('/profile/export')) {
              const body = JSON.parse(options.body);
              return new Response(JSON.stringify(body.folders
                ? { destinations: body.folders.map((f) => ({ label: f.label, written: ['a'] })) }
                : { written: ['a', 'b'] }));
            }
            if (url.endsWith('/profile/proposals')) {
              proposals = [{ id: 'p1', status: 'open', kind: 'undo', by: 'Morgan', seat: 'engineering', baseDigest: second.digest,
                candidate: { route: 'undo', reason: 'Restore an earlier profile revision' }, diff: { added: [], changed: [], removed: [] } }];
              return new Response(JSON.stringify({ proposal: proposals[0] }));
            }
            if (url.includes('/apply')) { proposals = []; return new Response(JSON.stringify({ ok: true })); }
            return new Response('{}');
          }
          return new Response(JSON.stringify({
            appName: 'Habits', hasRepo: true, repoRevision: 'r1', exportFolders: folders,
            current: { profile: second, footingLine: '', routeLabel: 'Interview' },
            selected: { profile: second, footingLine: '', routeLabel: 'Interview', markdown: '' },
            revisions: [{ digest: second.digest, route: 'interview', date: second.date, author: 'Morgan', reason: 'Second' },
              { digest: first.digest, route: 'interview', date: first.date, author: 'Morgan', reason: 'First' }],
            proposals, openProposalsCount: proposals.length, mcpCommand: 'playout mcp', mcpUri: 'playout://profile', scanCommand: 'playout profile scan',
          }));
        };
        const me = { name: 'Morgan', seat: 'engineering', owner: true };
        const section = profileSection({ project: () => ({ id: 'habits' }), me: () => me, drafts: {}, point() {} });
        document.body.append(section.el);
        section.sync();
        await wait(150);
        const result = {};

        // Export to the only code folder, from the keyboard.
        $('pr-builder-access').click();
        await wait(50);
        press($('pr-export-repo'));
        await wait(300);
        result.exportOne = focused();

        // Export through the dialog when there are two code folders.
        folders = [...folders, { label: 'api', path: '../api', primary: false, revision: 'r1' }];
        await section.refresh(null);
        press($('pr-export-repo'));
        await wait(100);
        button('Export profile').click();
        await wait(300);
        button('Done').click();
        await wait(300);
        result.exportDialog = focused();

        // Restore an earlier revision: the Restore button is still there after the reload.
        $('pr-revisions').click();
        await wait(50);
        press($('pr-undo-' + first.digest));
        await wait(300);
        result.restore = focused();

        // Accept (publish) the restore proposal: its card goes away, so focus lands on the section, not the page.
        type($('pa-why-p1'), 'Back to the first one');
        press($('pa-apply-p1'));
        await wait(300);
        result.accept = focused();
        result.acceptInView = section.el.contains(document.activeElement);

        // A correction typed but not sent survives repaints: typing in the catalog filter, and a settings sync.
        press($('pr-corr-stack:framework'));
        await wait(50);
        type($('pc-val-stack-framework'), 'Preact');
        type($('pc-why-stack-framework'), 'package.json says so');
        type($('pr-cat-filter'), 'x');
        await wait(50);
        section.sync();
        await wait(50);
        result.correction = [$('pc-val-stack-framework')?.value, $('pc-why-stack-framework')?.value];
        // Another reload, from the keyboard on Restore, keeps it too.
        press($('pr-undo-' + first.digest));
        await wait(300);
        result.correctionAfterReload = [$('pc-val-stack-framework')?.value, $('pc-why-stack-framework')?.value];
        // Cancel discards it: opening the box again starts from the current value.
        $('pc-cancel-stack-framework').click();
        await wait(50);
        $('pr-corr-stack:framework').click();
        await wait(50);
        result.afterCancel = [$('pc-val-stack-framework')?.value, $('pc-why-stack-framework')?.value];
        // Sending it closes the box: focus goes back to the link that opened it.
        type($('pc-val-stack-framework'), 'Preact');
        type($('pc-why-stack-framework'), 'package.json says so');
        press($('pc-save-stack-framework'));
        await wait(300);
        result.sent = focused();

        // Only typed text is kept: a box opened and hidden untouched shows the entry's new value once it changed.
        $('pr-corr-stack:framework').click();
        await wait(50);
        $('pr-corr-stack:framework').click();
        await wait(50);
        second.stack[0].value = 'Vue';
        await section.refresh(null);
        $('pr-corr-stack:framework').click();
        await wait(50);
        result.untouchedAfterChange = $('pc-val-stack-framework')?.value;
        $('pc-cancel-stack-framework').click();
        await wait(50);

        // A button drawn disabled while its action runs gets focus back once the reload draws it enabled.
        $('pr-freshness').click();
        await wait(50);
        press($('pr-check-now'));
        await wait(300);
        result.checkNow = focused();

        document.querySelector('output').textContent = JSON.stringify(result);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=10000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'reload.html')).href,
  ], { timeout: 60_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1]);
  assert.equal(result.error, undefined);
  assert.equal(result.exportOne, 'pr-export-repo', 'focus is on the export button again after an export to one folder');
  assert.equal(result.exportDialog, 'pr-export-repo', 'focus is on the export button again after the export dialogs close');
  assert.equal(result.restore, `pr-undo-${'a'.repeat(24)}`, 'focus is on the Restore button again');
  assert.equal(result.acceptInView, true, 'publishing a proposal leaves focus in the profile view');
  assert.deepEqual(result.correction, ['Preact', 'package.json says so'], 'an unsent correction survives a repaint');
  assert.deepEqual(result.correctionAfterReload, ['Preact', 'package.json says so'], 'an unsent correction survives a reload');
  assert.deepEqual(result.afterCancel, ['React', ''], 'Cancel discards the unsent correction');
  assert.equal(result.sent, 'pr-corr-stack:framework', 'after sending, focus is on the link that opened the correction');
  assert.equal(result.untouchedAfterChange, 'Vue', 'a correction box opened but not typed in shows the current value after the profile changed');
  assert.equal(result.checkNow, 'pr-check-now', 'focus is on Check for changes now again');
});
