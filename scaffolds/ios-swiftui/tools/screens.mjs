#!/usr/bin/env node
// Screenshots of the app in demo mode: node tools/screens.mjs <screens.json>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const build = path.join(root, '.build');
const products = path.join(build, 'DerivedData/Build/Products/Debug-iphonesimulator');

// `rotate` is what we ask for. For the Duo, `display` and `rotation` are what the simulator
// must then report; `hinge` is in degrees.
const duo = (hinge, display, rotate, rotation, landscape) => ({ hinge, display, rotate, rotation, landscape });
const TARGETS = {
  iphone: {
    device: 'iPhone 17',
    states: {
      portrait: { rotate: 'portrait', landscape: false },
      landscape: { rotate: 'landscapeLeft', landscape: true },
    },
  },
  duo: {
    device: 'iPhone Duo',
    states: {
      closed: duo(0, 'LCD', 'portrait', 'rot0', false),
      'closed-landscape': duo(0, 'LCD', 'landscape-left', 'rot270', true),
      'open-landscape': duo(180, 'LCD-1', 'portrait', 'rot90', true),
      'open-portrait': duo(180, 'LCD-1', 'landscape-left', 'rot0', false),
    },
  },
};
const PICKER = ['portrait', 'landscape-left', 'pud', 'landscape-right'];

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 });
  } catch (error) {
    const output = (error.stderr || error.message).trim();
    const detail = output.split('\n').slice(0, 5).join(' ');
    throw new Error(`${path.basename(command)} ${args.slice(0, 3).join(' ')}: ${detail}`, { cause: output });
  }
}
const simctl = (...args) => run('xcrun', ['simctl', ...args]);

function readInput(file) {
  const input = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!input.out || !input.states?.length || !input.screens?.length) throw new Error('needs "out", "states" and "screens"');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.today)) throw new Error('"today" must be yyyy-MM-dd');
  for (const { target, state } of input.states) {
    if (!TARGETS[target]?.states[state]) throw new Error(`unknown state ${target}/${state}`);
  }
  for (const { id, route } of input.screens) {
    if (!/^[\w-]+$/.test(id) || !route?.startsWith('/')) throw new Error(`bad screen: ${JSON.stringify({ id, route })}`);
  }
  return input;
}

function builtApp() {
  run(path.join(root, 'tools/build.sh'), []);
  const name = fs.readdirSync(products).find((entry) => entry.endsWith('.app'));
  const app = path.join(products, name);
  const bundleId = run('plutil', ['-extract', 'CFBundleIdentifier', 'raw', path.join(app, 'Info.plist')]).trim();
  return { app, bundleId };
}

function duoHelper() {
  const source = path.join(root, 'tools/duo.m');
  const binary = path.join(build, 'duo-helper');
  if (!fs.existsSync(binary) || fs.statSync(binary).mtimeMs < fs.statSync(source).mtimeMs) {
    run('xcrun', ['--sdk', 'iphonesimulator', 'clang', '-mios-simulator-version-min=27.0', '-fobjc-arc',
      '-framework', 'Foundation', '-framework', 'IOKit', source, '-o', binary]);
  }
  return binary;
}

function findDevice(name) {
  const { devices } = JSON.parse(simctl('list', 'devices', 'available', '-j'));
  const { runtimes } = JSON.parse(simctl('list', 'runtimes', '-j'));
  const found = Object.entries(devices)
    .flatMap(([runtime, list]) => list.map((d) => ({ ...d, os: runtimes.find((r) => r.identifier === runtime)?.version })))
    .filter((d) => d.name === name)
    .sort((a, b) => (b.state === 'Booted') - (a.state === 'Booted') || b.os.localeCompare(a.os, undefined, { numeric: true }));
  if (!found.length) throw new Error(`no simulator named "${name}"; create it in Xcode`);
  return { name, udid: found[0].udid, os: found[0].os, wasBooted: found[0].state === 'Booted' };
}

async function prepare(device, { app, bundleId }) {
  const { udid } = device;
  if (!device.wasBooted) simctl('bootstatus', udid, '-b');
  simctl('status_bar', udid, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100',
    '--dataNetwork', 'wifi', '--wifiBars', '3', '--cellularBars', '4');
  simctl('ui', udid, 'appearance', 'light');
  simctl('install', udid, app);
  // The first launch after a boot or install is slow enough to look "settled" on the home screen.
  simctl('launch', '--terminate-running-process', udid, bundleId);
  await sleep(3000);
}

function release(device) {
  try {
    if (device.wasBooted) return void simctl('status_bar', device.udid, 'clear');
    if (device.name === TARGETS.duo.device) {
      const helper = duoHelper();
      simctl('spawn', device.udid, helper, 'rotate', 'portrait');
      simctl('spawn', device.udid, helper, 'hinge', '0');
    }
    simctl('shutdown', device.udid);
  } catch (error) {
    console.error(`cleanup of ${device.name}: ${error.message}`);
  }
}

const hingeAngle = (device) => Number(simctl('spawn', device.udid, duoHelper(), 'read').trim());

function displayRotation(device, display) {
  const file = path.join(build, 'displays.json');
  run('xcrun', ['devicectl', 'device', 'info', 'displays', '--device', device.udid, '--quiet', '--json-output', file]);
  return JSON.parse(fs.readFileSync(file, 'utf8')).result.displays.find((d) => d.name === display)?.currentOrientation;
}

async function fold(device, spec) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (Math.abs(hingeAngle(device) - spec.hinge) <= 2) return;
    simctl('spawn', device.udid, duoHelper(), 'hinge', String(spec.hinge));
    await sleep(1500);
  }
  if (Math.abs(hingeAngle(device) - spec.hinge) <= 2) return;
  throw new Error(`the hinge did not move to ${spec.hinge} degrees. Fold the Duo by hand in Device Hub, `
    + 'or check tools/duo.m against this Xcode version');
}

async function rotate(device, spec) {
  if (spec.hinge === undefined) {
    run('xcrun', ['devicectl', 'device', 'orientation', 'set', '--device', device.udid, '--quiet', spec.rotate]);
    return;
  }
  // The Duo's picker rotates relative to its previous value, so if something else rotated the
  // device, another value is the one that lands. Try each until the display reports the goal.
  for (const value of [null, spec.rotate, ...PICKER]) {
    if (value) {
      simctl('spawn', device.udid, duoHelper(), 'rotate', value);
      await sleep(1000);
    }
    if (displayRotation(device, spec.display) === spec.rotation) return;
  }
  throw new Error(`the ${spec.display} display never reported ${spec.rotation}`);
}

function capture(device, spec, file) {
  simctl('io', device.udid, 'screenshot', ...(spec.display ? [`--display=${spec.display}`] : []), file);
  return fs.readFileSync(file);
}

/** Captures until two frames in a row are identical. False means something kept moving. */
async function settle(device, spec, file) {
  const deadline = Date.now() + 10_000;
  let previous = capture(device, spec, file);
  while (Date.now() < deadline) {
    await sleep(400);
    const current = capture(device, spec, file);
    if (current.equals(previous)) return true;
    previous = current;
  }
  return false;
}

function actualPosture(device, spec) {
  const hinge = hingeAngle(device);
  const display = hinge === 0 ? 'LCD' : 'LCD-1';
  const rotation = displayRotation(device, display);
  const state = Object.entries(TARGETS.duo.states)
    .find(([, s]) => s.hinge === hinge && s.rotation === rotation)?.[0] ?? 'other';
  return { state, hinge, display, rotation };
}

async function shoot(device, spec, { bundleId }, screen, today, file, entry) {
  if (spec.hinge !== undefined && device.folded !== entry.state) {
    await fold(device, spec);
    device.folded = entry.state;
  }
  const launched = simctl('launch', '--terminate-running-process', device.udid, bundleId,
    '-demo', '1', '-route', screen.route, '-today', today);
  const pid = Number(launched.split(':').pop());
  await sleep(700);
  await rotate(device, spec);
  await sleep(300);
  entry.settled = await settle(device, spec, file);
  try {
    process.kill(pid, 0); // simulator apps are host processes
  } catch {
    fs.rmSync(file); // a picture of the home screen is not a shot of the app
    throw new Error('the app exited after launch (crash?)');
  }
  const png = fs.readFileSync(file);
  entry.width = png.readUInt32BE(16);
  entry.height = png.readUInt32BE(20);
  if (spec.hinge !== undefined) {
    entry.posture = actualPosture(device, spec);
    if (entry.posture.state !== entry.state) {
      device.folded = null; // something else moved it; fold again for the next shot
      throw new Error(`shot is in posture "${entry.posture.state}"`);
    }
  }
  if ((entry.width > entry.height) !== spec.landscape) throw new Error('screenshot has the wrong orientation');
}

async function main() {
  const [inputFile] = process.argv.slice(2);
  if (!inputFile) throw new Error('usage: node tools/screens.mjs <screens.json>');
  const input = readInput(inputFile);
  const out = path.resolve(input.out);
  fs.mkdirSync(out, { recursive: true });

  const shots = input.states.flatMap(({ target, state }) => input.screens.map((screen) => ({
    screen, entry: { screen: screen.id, route: screen.route, target, state, ok: false, file: `${screen.id}__${target}__${state}.png` },
  })));
  for (const { entry } of shots) fs.rmSync(path.join(out, entry.file), { force: true });

  const devices = new Map();
  let built;
  let buildError;
  try {
    built = builtApp();
  } catch (error) {
    buildError = new Error("build failed; run tools/build.sh");
    console.error(error.cause ?? error.message);
  }
  try {
    for (const { screen, entry } of shots) {
      const spec = TARGETS[entry.target].states[entry.state];
      const started = Date.now();
      try {
        if (buildError) throw buildError;
        const name = TARGETS[entry.target].device;
        if (!devices.has(name)) {
          const device = findDevice(name);
          devices.set(name, device);
          device.ready = prepare(device, built);
        }
        const device = devices.get(name);
        await device.ready;
        Object.assign(entry, { device: device.name, os: device.os });
        const shotStarted = Date.now();
        await shoot(device, spec, built, screen, input.today, path.join(out, entry.file), entry);
        entry.ms = Date.now() - shotStarted;
        entry.ok = true;
      } catch (error) {
        entry.error = error.message;
        entry.ms = Date.now() - started;
        if (!fs.existsSync(path.join(out, entry.file))) entry.file = null;
      }
      const note = entry.ok ? (entry.settled ? '' : ' (still moving)') : ` FAILED: ${entry.error}`;
      console.log(`${screen.id} ${entry.target}/${entry.state} ${entry.ms} ms${note}`);
    }
  } finally {
    devices.forEach(release);
  }

  fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify(shots.map((s) => s.entry), null, 2) + '\n');
  const failed = shots.filter((s) => !s.entry.ok).length;
  console.log(`screens: ${shots.length - failed} taken, ${failed} failed, in ${out}`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
