// How permission requests from an ACP agent are answered. Anything that cannot be checked is rejected.
import { isInside } from '../lib/paths.js';

// Argument names agents use for the file a call touches (Antigravity uses the capitalized ones).
const PATH_KEYS = ['path', 'Path', 'filePath', 'file_path', 'absolute_path', 'AbsolutePath', 'TargetFile', 'TargetPath', 'DirectoryPath', 'SearchPath'];
const CWD_KEYS = ['Cwd', 'cwd', 'workingDirectory', 'working_directory'];

/** Every path the call names: its locations, its diffs and the path arguments. */
function namedPaths(call) {
  const paths = [];
  for (const location of call.locations ?? []) paths.push(location?.path);
  for (const entry of Array.isArray(call.content) ? call.content : []) {
    if (entry?.type !== 'diff') continue;
    if (entry.path !== undefined) paths.push(entry.path);
    for (const change of entry.changes ?? []) {
      paths.push(change?.path);
      if (change?.operation === 'move') paths.push(change.oldPath);
    }
  }
  for (const key of PATH_KEYS) {
    if (call.rawInput?.[key] !== undefined) paths.push(call.rawInput[key]);
  }
  return paths;
}

/**
 * @param {'none'|'read'|'write'} tools
 * @param {object} call the ACP tool call
 * @param {{ cwd: string, readRoots: string[], writeRoots?: string[] }} where `writeRoots`: cwd and the folders a write run may change
 */
export function permissionAllowed(tools, call, { cwd, readRoots, writeRoots = [cwd] }) {
  if (tools === 'none') return false;
  const paths = namedPaths(call);
  const within = (roots) => paths.every((value) => isInside(value, roots, cwd));
  switch (call.kind) {
    case 'think':
      return true;
    case 'read':
    case 'search':
      return paths.length > 0 && within(readRoots);
    case 'edit':
    case 'delete':
    case 'move':
      return tools === 'write' && paths.length > 0 && within(writeRoots);
    case 'execute': {
      if (tools !== 'write' || !within(writeRoots)) return false;
      return CWD_KEYS.every((key) => call.rawInput?.[key] === undefined || isInside(call.rawInput[key], writeRoots, cwd));
    }
    default:
      return false;
  }
}
