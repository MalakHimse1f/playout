// Local stdio MCP server exposing read-only project profile resources for one selected project.
// Exposes ONLY initialize, ping, resources/list, and resources/read for playout://profile/current and
// playout://profile/<digest> (and their /catalog pairs). Denies all unknown URIs. No filesystem or command tools.
import path from 'node:path';

import {
  isValidDigest,
  listProfileRevisions,
  readCurrentPointer,
  readCurrentProfile,
  readProfileRevision,
} from './profile-store.js';
import { readProject } from './store.js';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_NAME = 'playout-profile';
export const MCP_SERVER_VERSION = '1.0.0';

const URI_CURRENT = 'playout://profile/current';
const URI_CURRENT_CATALOG = 'playout://profile/current/catalog';
const URI_DIGEST_RE = /^playout:\/\/profile\/([a-f0-9]{12,64})(\/catalog)?$/;

const err = (id, code, message, data) => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: { code, message, ...(data !== undefined ? { data } : {}) },
});

const ok = (id, result) => ({
  jsonrpc: '2.0',
  id,
  result,
});

/**
 * Creates a pure JSON-RPC request handler bound to a single Playout project directory.
 * Never reads outside that project's `.playout/profile/` folder and exposes zero tools.
 */
export function createProfileMcpHandler(projectDir) {
  const root = path.resolve(projectDir);
  // Verify the selected folder is a valid Playout project at startup.
  const project = readProject(root);
  let initialized = false;

  function listResources() {
    const resources = [];
    const current = readCurrentPointer(root);
    if (current) {
      resources.push(
        {
          uri: URI_CURRENT,
          name: `${project.name} profile (current)`,
          description: `Current project profile for ${project.name} (revision ${current.digest.slice(0, 8)}).`,
          mimeType: 'text/markdown',
        },
        {
          uri: URI_CURRENT_CATALOG,
          name: `${project.name} component catalog (current)`,
          description: `Current component catalog JSON for ${project.name} (revision ${current.digest.slice(0, 8)}).`,
          mimeType: 'application/json',
        },
      );
    }
    for (const rev of listProfileRevisions(root)) {
      resources.push(
        {
          uri: `playout://profile/${rev.digest}`,
          name: `${project.name} profile (${rev.digest.slice(0, 8)})`,
          description: `Pinned profile revision ${rev.digest} (${rev.route}, ${String(rev.date).slice(0, 10)}).`,
          mimeType: 'text/markdown',
        },
        {
          uri: `playout://profile/${rev.digest}/catalog`,
          name: `${project.name} component catalog (${rev.digest.slice(0, 8)})`,
          description: `Pinned component catalog JSON for revision ${rev.digest}.`,
          mimeType: 'application/json',
        },
      );
    }
    return { resources };
  }

  function readResource(uri) {
    if (typeof uri !== 'string' || !uri.trim()) {
      return { error: { code: -32602, message: 'Resource URI is required.' } };
    }
    const clean = uri.trim();
    if (clean === URI_CURRENT || clean === URI_CURRENT_CATALOG) {
      const current = readCurrentProfile(root);
      if (!current) {
        return { error: { code: -32002, message: 'This project has no published profile yet.' } };
      }
      const isCatalog = clean === URI_CURRENT_CATALOG;
      return {
        result: {
          contents: [{
            uri: clean,
            mimeType: isCatalog ? 'application/json' : 'text/markdown',
            text: isCatalog ? current.catalogJson : current.markdown,
          }],
        },
      };
    }

    const match = URI_DIGEST_RE.exec(clean);
    if (!match) {
      return { error: { code: -32602, message: `URI "${clean}" is not allowed. Only playout://profile/current and playout://profile/<digest> (with optional /catalog) are served.` } };
    }
    const [, digest, suffix] = match;
    if (!isValidDigest(digest)) {
      return { error: { code: -32602, message: 'Invalid profile revision digest.' } };
    }
    const rev = readProfileRevision(root, digest);
    if (!rev) {
      return { error: { code: -32002, message: `Profile revision "${digest}" was not found in this project.` } };
    }
    const isCatalog = suffix === '/catalog';
    return {
      result: {
        contents: [{
          uri: clean,
          mimeType: isCatalog ? 'application/json' : 'text/markdown',
          text: isCatalog ? rev.catalogJson : rev.markdown,
        }],
      },
    };
  }

  /** Handles one decoded JSON-RPC message. Returns a response object or `null` for notifications. */
  function handleMessage(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return err(null, -32600, 'Invalid JSON-RPC request.');
    }
    const { id, method, params } = message;
    const isNotification = id === undefined;

    if (typeof method !== 'string' || !method) {
      return isNotification ? null : err(id, -32600, 'Missing JSON-RPC method.');
    }

    if (method === 'initialize') {
      initialized = true;
      const clientVersion = typeof params?.protocolVersion === 'string' ? params.protocolVersion : MCP_PROTOCOL_VERSION;
      return ok(id, {
        protocolVersion: clientVersion || MCP_PROTOCOL_VERSION,
        capabilities: {
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
      });
    }

    if (method === 'notifications/initialized' || method === 'initialized') {
      initialized = true;
      return null;
    }

    if (method === 'ping') {
      return isNotification ? null : ok(id, {});
    }

    if (method === 'resources/list') {
      return ok(id, listResources());
    }

    if (method === 'resources/templates/list') {
      return ok(id, {
        resourceTemplates: [
          {
            uriTemplate: 'playout://profile/{digest}',
            name: 'Pinned project profile',
            mimeType: 'text/markdown',
          },
          {
            uriTemplate: 'playout://profile/{digest}/catalog',
            name: 'Pinned component catalog',
            mimeType: 'application/json',
          },
        ],
      });
    }

    if (method === 'resources/read') {
      const outcome = readResource(params?.uri);
      if (outcome.error) return err(id, outcome.error.code, outcome.error.message);
      return ok(id, outcome.result);
    }

    // Explicitly expose zero tools: no filesystem browser, no command execution.
    if (method === 'tools/list') {
      return ok(id, { tools: [] });
    }

    if (method === 'tools/call') {
      return err(id, -32601, 'This MCP server is read-only and exposes no tools.');
    }

    if (isNotification) return null;
    return err(id, -32601, `Method "${method}" is not supported.`);
  }

  return {
    handleMessage,
    get initialized() { return initialized; },
    get projectDir() { return root; },
  };
}

/**
 * Runs the MCP server over stdio streams (`input`, `output`). Supports both newline-delimited JSON-RPC
 * (standard MCP stdio transport) and Content-Length framed JSON-RPC, replying in the same framing.
 */
export function runProfileMcpStdio(projectDir, { input = process.stdin, output = process.stdout, signal } = {}) {
  const handler = createProfileMcpHandler(projectDir);
  let buffer = Buffer.alloc(0);

  const writeResponse = (response, framed) => {
    if (!response) return;
    const body = JSON.stringify(response);
    if (framed) {
      const len = Buffer.byteLength(body, 'utf8');
      output.write(`Content-Length: ${len}\r\n\r\n${body}`);
    } else {
      output.write(`${body}\n`);
    }
  };

  const processBuffer = () => {
    while (buffer.length > 0) {
      // Skip leading blank lines for newline-delimited framing.
      while (buffer.length > 0 && (buffer[0] === 0x0a || buffer[0] === 0x0d)) {
        buffer = buffer.subarray(1);
      }
      if (buffer.length === 0) return;

      // Detect Content-Length header framing.
      if (buffer.subarray(0, 15).toString('ascii').toLowerCase().startsWith('content-length:')) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        const altEnd = headerEnd === -1 ? buffer.indexOf('\n\n') : -1;
        const sepIdx = headerEnd !== -1 ? headerEnd : altEnd;
        const sepLen = headerEnd !== -1 ? 4 : 2;
        if (sepIdx === -1) return; // Wait for full headers.
        const headerText = buffer.subarray(0, sepIdx).toString('ascii');
        const match = /content-length:\s*(\d+)/i.exec(headerText);
        if (!match) {
          buffer = buffer.subarray(sepIdx + sepLen);
          writeResponse(err(null, -32700, 'Invalid Content-Length header.'), true);
          continue;
        }
        const length = Number(match[1]);
        if (buffer.length < sepIdx + sepLen + length) return; // Wait for full body.
        const bodyText = buffer.subarray(sepIdx + sepLen, sepIdx + sepLen + length).toString('utf8');
        buffer = buffer.subarray(sepIdx + sepLen + length);
        try {
          const msg = JSON.parse(bodyText);
          writeResponse(handler.handleMessage(msg), true);
        } catch {
          writeResponse(err(null, -32700, 'Invalid JSON.'), true);
        }
        continue;
      }

      // Newline-delimited JSON-RPC.
      const nl = buffer.indexOf(0x0a);
      if (nl === -1) return; // Wait for full line.
      const line = buffer.subarray(0, nl).toString('utf8').trim();
      buffer = buffer.subarray(nl + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        writeResponse(handler.handleMessage(msg), false);
      } catch {
        writeResponse(err(null, -32700, 'Invalid JSON.'), false);
      }
    }
  };

  return new Promise((resolve) => {
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')]);
      processBuffer();
    };
    const done = () => {
      input.off('data', onData);
      input.off('end', done);
      input.off('close', done);
      signal?.removeEventListener('abort', done);
      resolve({ ok: true });
    };
    input.on('data', onData);
    input.once('end', done);
    input.once('close', done);
    if (signal) {
      if (signal.aborted) return done();
      signal.addEventListener('abort', done, { once: true });
    }
    input.resume?.();
  });
}
