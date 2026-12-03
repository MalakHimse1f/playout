// Ported from T3 Code (MIT), packages/shared/src/semver.ts at pingdotgg/t3code 7b7ca65f9a. See THIRD_PARTY_NOTICES.md.
// Only what the compatibility check uses: the range test, unchanged in behavior.

/** Whether `rawVersion` is inside `range` ("^1.2", ">=1.4.5 <2", "=1.4.5 || =1.4.1"). */
export function satisfiesSemverRange(rawVersion, range) {
  const normalizedVersion = String(rawVersion).trim().replace(/^v/, '');
  const versionMatch = normalizedVersion.match(
    /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
  );
  if (!versionMatch) return false;
  const version = { major: Number(versionMatch[1]), minor: Number(versionMatch[2] || 0), patch: Number(versionMatch[3] || 0) };

  return String(range).split('||').some((group) => {
    const comparators = group.trim().replace(/(\^|>=|>|<=|<|=)\s+(?=v?\d)/g, '$1').split(/\s+/).filter(Boolean);
    if (comparators.length === 0) return false;
    return comparators.every((comparator) => {
      const match = comparator.trim().match(/^(\^|>=|>|<=|<|=)?\s*v?(\d+(?:\.\d+){0,2})$/);
      if (!match) return false;
      const targetMatch = match[2].match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
      if (!targetMatch) return false;
      const target = { major: Number(targetMatch[1]), minor: Number(targetMatch[2] || 0), patch: Number(targetMatch[3] || 0) };
      const compared = version.major !== target.major ? (version.major > target.major ? 1 : -1)
        : version.minor !== target.minor ? (version.minor > target.minor ? 1 : -1)
          : version.patch !== target.patch ? (version.patch > target.patch ? 1 : -1) : 0;
      switch (match[1] || '=') {
        case '^':
          if (compared < 0) return false;
          if (target.major > 0 || targetMatch[2] === undefined) return version.major === target.major;
          if (target.minor > 0 || targetMatch[3] === undefined) return version.major === 0 && version.minor === target.minor;
          return version.major === 0 && version.minor === 0 && version.patch === target.patch;
        case '>=': return compared >= 0;
        case '>': return compared > 0;
        case '<=': return compared <= 0;
        case '<': return compared < 0;
        case '=': return compared === 0;
        default: return false;
      }
    });
  });
}
