// What holds for the allowance wherever it is read or changed. Nothing here touches the page.

/** Whose the allowance is, as it reads in "allowance 10 days, …": 'the default', 'set by Lane', or ''. */
export const allowanceFrom = (allowance) => (allowance?.default ? 'the default' : allowance?.by ? `set by ${allowance.by}` : '');

export const canChangeAllowance = (me) => Boolean(me?.owner && ['engineering', 'lead'].includes(me.seat));

/** Why the draft needs a new basis. The server refuses the same. */
export function basisProblem(base, draft) {
  const was = base.allowance ?? {}, now = draft.allowance ?? {};
  if (['n', 'basis', 'route', 'default'].every((k) => now[k] === was[k]) && (base.unit ?? 'days') === (draft.unit ?? 'days')) return null;
  const said = String(now.basis ?? '').trim();
  if (!said) return 'Say what the new allowance is based on.';
  if (said === String(was.basis ?? '').trim() || said.startsWith('The default.')) return 'Change the basis too: say what the new limit rests on.';
  return null;
}

/**
 * Who, when and whether it is still the default, as a draft's allowance should hold them: a real change
 * carries `who` and `today` and is no longer the default; without one, what is saved stands.
 */
export function stampOf(base, draft, who, today) {
  const was = base.allowance ?? {}, now = draft.allowance ?? {};
  const moved = ['n', 'basis', 'route'].some((k) => (now[k] ?? null) !== (was[k] ?? null)) || (draft.unit ?? 'days') !== (base.unit ?? 'days');
  return moved ? { by: who ?? was.by, on: today ?? was.on, default: undefined } : { by: was.by, on: was.on, default: was.default };
}
