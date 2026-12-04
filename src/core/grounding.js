// An observed screen can establish what a pose looks like before the proposal changes it.
export const EXISTING_SHELLS = ['docked-sidebar', 'left-drawer', 'right-drawer', 'single-pane'];

export const shellLabel = (shell) => ({
  'docked-sidebar': 'Sidebar beside the content',
  'left-drawer': 'Drawer from the left',
  'right-drawer': 'Drawer from the right',
  'single-pane': 'Single pane',
})[shell] ?? '';

export function existingScreen(ground, source) {
  return source ? (ground?.existing_screens ?? []).find((screen) => screen.id === source) ?? null : null;
}

export function evidenceForPose(ground, pose) {
  if (!pose) return { source: null, available: false };
  const source = existingScreen(ground, pose.based_on);
  const key = `${pose.target}/${pose.state}`;
  const available = (ground?.existing_screens ?? []).some(({ poses, footing }) => footing === 'read' && poses?.includes(key));
  return { source, available };
}

export function matchesShell(wire, shell) {
  if (!wire) return false;
  const sidebar = wire.panes?.some(({ role }) => role === 'sidebar');
  const edge = wire.sheet?.edge;
  if (shell === 'docked-sidebar') return Boolean(sidebar);
  if (shell === 'left-drawer') return edge === 'left';
  if (shell === 'right-drawer') return edge === 'right';
  return !sidebar && !edge && !(wire.panes?.length > 1);
}
