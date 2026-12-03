// What product asks engineering for, the same wherever it is asked: a sign-off, or an exception to the limit.

import { h, toast } from '../ui.js';

/** Who answers for engineering: the person holding that seat here, if somebody does. */
export const engineerName = (state) => [state.me, ...(state.people ?? [])].find((p) => p?.seat === 'engineering')?.name ?? 'engineering';

export async function askSignoff(actions, get, decision, option, flag) {
  if (await actions.applyOp('requestSignoff', decision, option, flag)) toast(`Sign-off requested from ${engineerName(get())}`);
}

export async function askException(actions, get) {
  if (await actions.applyOp('requestException')) toast(`Exception requested from ${engineerName(get())}`);
}

export const signoffButton = (actions, get, decision, option, flag) =>
  h('button.btn.sm', { type: 'button', data: { k: `ask-${decision}-${flag}` }, onclick: () => askSignoff(actions, get, decision, option, flag) }, 'Request sign-off');
