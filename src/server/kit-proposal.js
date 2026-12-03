import { lookup } from 'node:dns/promises';
import { realpath, stat, readFile } from 'node:fs/promises';
import https from 'node:https';
import { BlockList } from 'node:net';
import path from 'node:path';
import { KIT_ID } from '../core/kit-checks.js';
import { checkCandidate, listKits, readKitRevision, storeRevision } from './component-kits.js';
import { askForShape, emit, routeFor, summary } from './stage.js';
import { safeEvidence } from './settings-log.js';

const guide = new URL('../../guidance/stages/component-kit.md', import.meta.url);
const schemaFile = new URL('../../kits/components/schema.json', import.meta.url);
const referenceFile = new URL('../../kits/components/swiftui.json', import.meta.url);
const max = 96 * 1024;
const extensions = /\.(?:json|md|mdx|txt|html|css|csv|ya?ml|tsx?|jsx?|swift)$/i;
const privateNet = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) privateNet.addSubnet(ip, bits);

const cleanText = (text) => text.split(/\r?\n/).map((line) => safeEvidence({ line }).line).join('\n');

async function readPublic(source, signal) {
  const url = new URL(source);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.port) throw new Error('The URL needs to be public HTTPS without credentials or a query.');
  const { address } = await lookup(url.hostname, { family: 4 });
  if (privateNet.check(address)) throw new Error('The URL needs to resolve to a public address.');
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const text = await new Promise((resolve, reject) => {
    https.get(url, {
      signal: requestSignal, agent: false, family: 4, autoSelectFamily: false,
      lookup: (_host, _options, done) => done(null, address, 4),
    }, (response) => {
      if (response.statusCode !== 200 || !/^(?:text\/|application\/(?:[\w.+-]*\+)?json\b)/i.test(response.headers['content-type'] ?? '')) {
        response.resume();
        reject(new Error('The URL did not return a readable static page or JSON.'));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > max) { response.destroy(new Error('The static source is too large.')); return; }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
  url.hash = '';
  // Storybook's viewer often returns an empty runtime shell. Only the static text is evidence.
  const body = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<[^>]*>/g, ' ').trim();
  if (body.length < 100 || (/storybook/i.test(body) && !/\b(?:component|button|controls|tokens|spacing)\b/i.test(body))) throw new Error('This Storybook needs a static story export.');
  return { location: url.href, text: body };
}

async function readSource(project, { source, attachment }, signal) {
  if (attachment) return { location: `Attachment: ${attachment.name}`, text: attachment.text };
  if (/^[a-z]+:\/\//i.test(source)) {
    if (project.settings.research !== 'web') throw new Error('Web access is off for this project.');
    return readPublic(source, signal);
  }
  if (path.isAbsolute(source) || source.includes(':') || !extensions.test(source)) throw new Error('Give a project-relative text source.');
  const root = await realpath(project.dir);
  const file = await realpath(path.resolve(root, source));
  const rel = path.relative(root, file);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) || !extensions.test(file)) throw new Error('The source must be inside the project.');
  const info = await stat(file);
  if (!info.isFile() || info.size > max) throw new Error('Use a text source up to 96 KB.');
  return { location: rel.split(path.sep).join('/'), text: await readFile(file, { encoding: 'utf8', signal }) };
}

export function kitRequest(body) {
  const said = typeof body.said === 'string' ? body.said.trim() : '';
  const source = typeof body.source === 'string' ? body.source.trim() : '';
  const attachment = body.attachment;
  const attached = !attachment || (typeof attachment.name === 'string' && /^[^\\/:?*<>|"]{1,150}$/.test(attachment.name) && extensions.test(attachment.name)
    && typeof attachment.text === 'string' && Buffer.byteLength(attachment.text) <= max);
  if (!said || said.length > 8000 || source.length > 1200 || !attached || (!source && !attachment)) return null;
  return { said, source, attachment, ...(typeof body.previous === 'string' && KIT_ID.test(body.previous) ? { previous: body.previous } : {}) };
}

export async function runKitProposal(ctx, request) {
  const started = Date.now();
  emit(ctx, 'status', 'component-kit', 'Reading the supplied source');
  let evidence;
  try {
    evidence = await readSource(ctx.project, request, ctx.signal);
    if (!evidence.text.trim() || evidence.text.includes('\0') || /-----BEGIN [^-]*PRIVATE KEY-----/.test(evidence.text)) throw new Error('The source is unavailable.');
    evidence = { location: cleanText(evidence.location), text: cleanText(evidence.text) };
  } catch {
    return { ok: false, error: 'The source could not be read. Attach a static story, token file or pasted design notes. Public HTTPS also needs web access enabled in Settings.' };
  }
  ctx.signal.throwIfAborted();
  const [system, schema, shipped] = await Promise.all([readFile(guide, 'utf8'), readFile(schemaFile, 'utf8'), readFile(referenceFile, 'utf8').then(JSON.parse)]);
  const prior = request.previous ? await readKitRevision(ctx.project, request.previous, ctx.deps?.kitOptions) : null;
  const kit = { ...shipped, catalog: shipped.catalog.filter((part) => ['button', 'field'].includes(part.node)) };
  const existing = listKits(ctx.project).kits.map(({ id }) => id);
  const prompt = [
    `Request: ${cleanText(request.said)}`, `Target states: ${JSON.stringify(ctx.project.settings.targets)}`,
    `IDs already in use: ${existing.join(', ')}`, `Schema: ${schema}`, `Shipped example: ${JSON.stringify(kit)}`,
    `Source actually opened: ${evidence.location}\n<source-evidence>\n${evidence.text}\n</source-evidence>`,
    prior ? `Earlier revision: ${JSON.stringify(prior.kit)}\nExact prior check findings: ${JSON.stringify(prior.report?.checks)}` : null,
  ].filter(Boolean).join('\n\n');
  emit(ctx, 'status', 'component-kit', 'Drafting a revision from the supplied evidence');
  const label = 'component-kit';
  const ask = await askForShape(ctx, { label, route: { ...routeFor(ctx, label), repair: false }, system, prompt, shape: { kit: 'any' }, tools: 'none' });
  const { ok, usage, tries, provider, model, effort, cost_usd } = ask;
  const entry = { stage: label, at: new Date(started).toISOString(), ok, provider, model, effort, ms: Date.now() - started, usage, cost_usd, tries, errors: [] };
  ctx.report(entry, summary(entry));
  ctx.signal.throwIfAborted();
  if (!ok || !ask.value.kit || typeof ask.value.kit !== 'object' || Array.isArray(ask.value.kit)) {
    return { ok: false, error: 'The agent did not return a component kit JSON object. Try again with a smaller source.', result: { entry } };
  }
  emit(ctx, 'status', label, 'Checking the candidate’s specimens');
  const candidate = { ...ask.value.kit, sources: [evidence.location] };
  if (Array.isArray(candidate.catalog)) await checkCandidate(ctx.project, candidate, ctx.deps?.kitOptions);
  ctx.signal.throwIfAborted();
  const id = storeRevision(ctx.project, candidate);
  const checked = await readKitRevision(ctx.project, id, ctx.deps?.kitOptions);
  return { ok: true, result: { id, digest: checked.digest, entry } };
}
