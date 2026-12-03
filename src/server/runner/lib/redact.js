// Anything that might carry a credential is dropped line by line before it reaches a log or an error.

const SECRET_LINE = new RegExp(
  [
    'token=',
    '(?:access|refresh|id|auth)_token',
    '\\bbearer\\s',
    'authorization\\s*[:=]',
    'api[_-]?key',
    'client_secret',
    'password',
    'cookie\\s*[:=]',
    '[?&](?:key|token|code|state|secret|sig)=',
    '\\bya29\\.',
    '\\bsk-[A-Za-z0-9_-]{8,}',
    '\\beyJ[A-Za-z0-9_-]{20,}\\.',
    'authenticate the ACP server',
    '__PLAYOUT_AUTH_URL__',
  ].join('|'),
  'i',
);

/** @param {unknown} text */
export function redact(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => (SECRET_LINE.test(line) ? '[redacted]' : line))
    .join('\n');
}
