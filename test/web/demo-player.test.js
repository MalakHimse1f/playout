// PL-208 review: the clickable demo Playout builds from the drawn screens, run in a real headless browser. Taps on the
// happy paths go where the wiring says; a tap off them does nothing, even on a drawn link (the frame never leaves the
// demo). And nothing a person reads still calls it a "working prototype" or "Make it work".
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { AUTOPILOT_TOOLS, demoHtml } from '../../src/core/autopilot.js';
import { withPicker } from '../../src/server/concepts.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

const SCREENS = [
  { id: 'ledger', html: '<!doctype html><html><body><p data-el="balance">$2,999.79</p><button data-el="plan">Plan</button><a data-el="help" href="help.html">Help</a><a data-el="gear" href="settings.html">Settings</a></body></html>' },
  { id: 'plan', html: '<body><form><input data-el="amount"><button data-el="save">Save</button></form></body>' },
  { id: 'settings', html: '<body><button data-el="close">Close</button></body>' },
];
const WIRING = { start: 'ledger', taps: [
  { screen: 'ledger', el: 'plan', go: 'plan' },
  { screen: 'plan', el: 'save', go: 'ledger', set: [{ screen: 'ledger', el: 'balance', text: '$2,510.79' }] },
  { screen: 'ledger', el: 'gear', go: 'settings' },
  { screen: 'settings', el: 'close', go: 'back' },
] };

// Taps through the demo once it is shown; each step's screen and balance go into the title, which the dump keeps.
const PROBE = `<script>addEventListener('DOMContentLoaded',()=>setTimeout(()=>{const log=[];const at=()=>[...document.querySelectorAll('[data-el]')].map((e)=>e.dataset.el)[0]+':'+(document.querySelector('[data-el="balance"]')?.textContent??'');
const tap=(el)=>{document.querySelector('[data-el="'+el+'"]').click();log.push(el+'>'+at());};
log.push('start>'+at());tap('help');tap('plan');tap('save');tap('gear');tap('close');
setTimeout(()=>{document.title='probe:'+JSON.stringify(log);},300);},50));</script>`;

test('the demo goes where its taps say, keeps canned texts, and a tap on an unwired link stays on the demo', { skip }, async (t) => {
  const dir = tempDir(t);
  write(dir, { 'demo.html': demoHtml(SCREENS, WIRING, 'Runway').replace('</head>', `${PROBE}</head>`) });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    '--virtual-time-budget=3000', `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'demo.html')).href,
  ], { timeout: 60_000 });
  const probe = /<title>probe:([^<]*)<\/title>/.exec(stdout)?.[1];
  assert.ok(probe, `the demo is still the page after every tap: ${stdout.slice(0, 300)}`);
  assert.deepEqual(JSON.parse(probe.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&amp;/g, '&')), [
    'start>balance:$2,999.79',
    'help>balance:$2,999.79', // a drawn link off the happy path does nothing
    'plan>amount:',
    'save>balance:$2,510.79', // saving a planned purchase changes the balance shown
    'gear>close:',
    'close>balance:$2,510.79', // back, and the canned text stays
  ]);
});

/** Runs a page in the headless browser and returns the JSON its probe left in the title. */
async function probeOf(t, html) {
  const dir = tempDir(t);
  write(dir, { 'demo.html': html });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu', '--disable-background-networking', '--no-first-run',
    '--virtual-time-budget=3000', `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'demo.html')).href,
  ], { timeout: 60_000 });
  const probe = /<title>probe:([^<]*)<\/title>/.exec(stdout)?.[1];
  assert.ok(probe, `the demo is still the page after every tap: ${stdout.slice(0, 300)}`);
  return JSON.parse(probe.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&'));
}

// PL-234: canned text on a field, back after a tap that goes to an earlier screen, and the screen a tap was made on.
const FLOW = [
  { id: 'home', html: '<body><h1 data-el="title">Home</h1><button data-el="to-ledger">Ledger</button></body>' },
  { id: 'ledger', html: '<body><button data-el="back">Back</button><button data-el="add">Add</button><button data-el="tab-home">Home</button></body>' },
  { id: 'add', html: '<body><input data-el="price"><button data-el="save">Save</button><button data-el="tab-home">Home</button></body>' },
  { id: 'review', html: '<body><input data-el="amount" value="$0.00"><textarea data-el="note"></textarea><button data-el="done">Done</button><button data-el="tab-home">Home</button></body>' },
];
const FLOW_WIRING = { start: 'home', taps: [
  { screen: 'home', el: 'to-ledger', go: 'ledger' },
  { screen: 'ledger', el: 'back', go: 'back' },
  { screen: 'ledger', el: 'add', go: 'add' },
  { screen: 'ledger', el: 'tab-home', go: 'home' },
  { screen: 'add', el: 'save', go: 'review', set: [{ screen: 'review', el: 'amount', text: '$489.00' }, { screen: 'review', el: 'note', text: 'New tires' }] },
  { screen: 'add', el: 'tab-home', go: 'home' },
  { screen: 'review', el: 'done', go: 'ledger' },
  { screen: 'review', el: 'tab-home', go: 'home' },
] };
const FLOW_PROBE = `<script>addEventListener('DOMContentLoaded',()=>setTimeout(()=>{const log=[];const picks=[];
addEventListener('message',(e)=>{if(e.data&&e.data.playout==='pick')picks.push(e.data.el+'@'+e.data.screen);});
const on=()=>[...document.querySelectorAll('[data-el]')].map((e)=>e.dataset.el)[0];
const tap=(el)=>{const e=document.querySelector('[data-el="'+el+'"]');if(e)e.click();log.push(el+'>'+(e?on():'missing'));};
tap('to-ledger');tap('add');tap('save');
const f=(el)=>document.querySelector('[data-el="'+el+'"]')?.value;log.push('fields:'+f('amount')+'|'+f('note'));
tap('done');tap('back');tap('to-ledger');tap('add');tap('tab-home');
setTimeout(()=>{document.title='probe:'+JSON.stringify({log,picks});},300);},50));</script>`;

test('PL-234: canned text on a field shows as its value, back after going to an earlier screen goes where it came from, and a tap names its screen', { skip }, async (t) => {
  const { log, picks } = await probeOf(t, withPicker(demoHtml(FLOW, FLOW_WIRING, 'Runway'), true).replace('</head>', `${FLOW_PROBE}</head>`));
  assert.deepEqual(log, [
    'to-ledger>back',
    'add>price',
    'save>amount',
    'fields:$489.00|New tires', // Save's canned texts show in the review screen's fields
    'done>back', // Done goes on to the ledger, which is already in the history
    'back>title', // so back from it goes home, where the ledger was reached from, not to the review screen
    'to-ledger>back',
    'add>price',
    'tab-home>title',
  ]);
  assert.deepEqual(picks, ['to-ledger@home', 'add@ledger', 'save@add', 'done@review', 'back@ledger', 'to-ledger@home', 'add@ledger', 'tab-home@add'],
    'each tap names the screen it was made on, so the spec can follow the screen shown');
});

/** The text of a source file without its comments, so only what a person can read is left. */
const code = (file) => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((line) => !/^\s*\/\//.test(line)).map((line) => line.replace(/\s\/\/ .*$/, '')).join('\n');

test('nothing a person reads still says "working prototype", "working app" or "Make it work"', () => {
  const OLD = /working (?:prototype|app)|make it work/i;
  for (const file of ['src/web/js/concepts/canvas.js', 'src/web/js/concepts/model.js', 'src/server/concepts.js', 'src/server/concept-app.js', 'src/server/concept-change.js', 'src/web/js/state.js']) {
    const hit = code(file).split('\n').find((line) => OLD.test(line));
    assert.equal(hit, undefined, `${file}: ${hit?.trim()}`);
  }
  for (const tool of AUTOPILOT_TOOLS) assert.doesNotMatch(`${tool.name} ${tool.what} ${tool.how}`, OLD, tool.id);
});
