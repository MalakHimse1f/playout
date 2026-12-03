// A way from one step to a place inside another: a spec thumbnail to a screen on Layout,
// a screen's scenario to its lines in the Spec. The target waits here until the step mounts and takes it.

let waiting = null;

/** Goes to `step` and asks it to show `target`, for example { screen, state } or { scenario }. */
export function jump(frame, step, target) {
  waiting = { step, ...target };
  frame.go(step);
}

/** What the step was asked to show, once. Null when it was opened plainly. */
export function takeJump(step) {
  if (waiting?.step !== step) return null;
  const target = waiting;
  waiting = null;
  return target;
}
