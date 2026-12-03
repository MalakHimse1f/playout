import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Resolves links of the part of a path that exists; null when that cannot be proven. */
function canonical(file) {
  let current = file;
  const missing = [];
  for (;;) {
    try {
      return path.resolve(fs.realpathSync.native(current), ...missing);
    } catch (error) {
      if (error.code !== 'ENOENT') return null;
    }
    try {
      fs.lstatSync(current);
      return null; // a dangling link could point anywhere
    } catch (error) {
      if (error.code !== 'ENOENT') return null;
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    missing.unshift(path.basename(current));
    current = parent;
  }
}

/**
 * The absolute, link-free form of a path an agent named, or null when it cannot be trusted.
 * @param {unknown} value
 * @param {string} base directory that relative paths start from
 */
export function resolveAgentPath(value, base) {
  if (typeof value !== 'string' || value.trim() === '' || value.includes('\0') || value.startsWith('~')) return null;
  let file = value;
  if (/^file:/i.test(file)) {
    try {
      file = fileURLToPath(file);
    } catch {
      return null;
    }
  } else if (/^[a-z][a-z0-9+.-]+:/i.test(file)) {
    return null;
  }
  // `..` after a link means something else to the file system than to string joining: refuse it.
  if (file.split(/[\\/]/).includes('..')) file = path.resolve(base, file);
  return canonical(path.isAbsolute(file) ? path.resolve(file) : path.resolve(base, file));
}

/**
 * @param {unknown} value
 * @param {string[]} roots
 * @param {string} base
 */
export function isInside(value, roots, base) {
  const file = resolveAgentPath(value, base);
  if (file === null) return false;
  return roots.some((root) => {
    const real = canonical(path.resolve(root));
    if (real === null) return false;
    const relative = path.relative(real, file);
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  });
}
