// Where a request to skip a playbook step stands, for the person looking at it: what it asks, which approvals it
// still needs, whether this person can give one, and what to tell them when they cannot. No page code here, so it
// is tested on its own. Each approval comes from a different person in their own seat.

export const STEP_NAME = { layout: 'Layout', scope: 'Scope', backlog: 'Backlog' };
const SEAT = { product: 'Product', engineering: 'Engineering', lead: 'Lead' };
export const roleName = (role) => SEAT[role] ?? (String(role).charAt(0).toUpperCase() + String(role).slice(1));
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

/**
 * departureState(d, { seat, name }) → { what, pending, status, required, approvals, waiting, canAct, note }
 * `canAct`: this person's seat is one the request waits on. `note`: why they cannot act, or what happens next.
 */
export function departureState(d, { seat, name } = {}) {
  const required = d.requiredRoles?.length ? d.requiredRoles : ['product', 'engineering'];
  const approvals = d.approvals ?? {};
  const waiting = required.filter((r) => !approvals[r]);
  const pending = d.status === 'pending';
  const what = d.step ? `Skip ${STEP_NAME[d.step] ?? d.step}` : `Set aside ${d.rule}`;
  const mine = Object.values(approvals).find((a) => a.by === name && a.seat === seat);
  // The Owner approves for every required role at once (PL-612).
  const canAct = pending && (seat === 'owner' || (required.includes(seat) && !approvals[seat]));
  const status = !pending ? (d.status === 'approved' ? 'approved' : 'turned down')
    : `waiting for ${waiting.length === 1 ? 'one approval' : `${waiting.length} approvals`}`;
  const lower = (r) => roleName(r).toLowerCase();
  let note = null;
  if (pending && mine) note = `You approved as ${lower(mine.role ?? mine.seat)}. ${and(waiting.map(roleName))} approves next, from their own seat.`;
  else if (pending && seat === 'lead' && waiting.some((r) => r === 'product' || r === 'engineering')) note = 'As lead you cannot approve. Switch your seat to product or engineering, and a second person approves from the other.';
  else if (pending && !canAct) note = `Waiting for ${and(waiting.map(lower))}.`;
  return { what, pending, status, required, approvals, waiting, canAct, note };
}
