const model = JSON.parse(document.querySelector('#model').textContent);
const byId = new Map(model.screens.map((item) => [item.id, item]));
const stage = document.querySelector('main');
const frame = document.querySelector('#frame');
const screens = document.querySelector('#screens');
const poses = document.querySelector('#poses');
const journeys = document.querySelector('#journeys');
const actions = document.querySelector('#actions');
const status = document.querySelector('#nextLabel');
const play = document.querySelector('#play');
const back = document.querySelector('#back');
const next = document.querySelector('#next');
const zoom = document.querySelector('#zoom');
const scrollBox = document.querySelector('#scrollBox');
const scroller = document.querySelector('#scroll');
let actualSize = false;
let page = model.screens[0].id;
let pose = model.poses[0].key;
let last = [];
let tick = null;
let run = null;
let shown = null;

function option(label, value) { return new Option(label, value); }
screens.replaceChildren(...model.screens.map(({ name, id }) => option(name, id)));
poses.replaceChildren(...model.poses.map(({ label, key }) => option(label, key)));
journeys.replaceChildren(...model.journeys.map(({ label }, i) => option(label, i)));
poses.hidden = model.poses.length < 2;
journeys.hidden = model.journeys.length < 2;
play.disabled = next.disabled = !model.journeys.length;
const outgoing = () => model.flows.filter((flow) => flow.from === page && byId.get(flow.to)?.frames[pose]);

function pause() {
  clearTimeout(tick);
  tick = null;
  play.textContent = run ? 'Resume' : 'Play';
}
function stop() {
  run = null;
  pause();
}
// part: the control the user just used, kept focused when it is on the new screen. scroll: where Back returns to.
function show(id, remember = true, { part, scroll } = {}) {
  if (remember && id !== page) last.push({ id: page, scroll: actualSize ? stage.scrollTop : undefined });
  page = id;
  const item = byId.get(page);
  const drawing = item.frames[pose];
  const overlay = '.wf-alert, .wf-sheet';
  const before = new Set([...frame.querySelectorAll('[data-part]')].map((element) => element.dataset.part));
  frame.innerHTML = drawing?.html ?? '';
  shown = drawing;
  // A screen whose parts move as it scrolls starts still; the wheel, a finger or Scroll plays it.
  stillFrame(frame);
  scrollBox.hidden = !drawing?.scroll;
  scroller.max = String(drawing?.scroll ?? 320);
  scroller.value = '0';
  frame.classList.toggle('scrolls', Boolean(drawing?.scroll));
  screens.value = page;
  back.disabled = !last.length;
  status.textContent = drawing ? item.name : 'This screen has no drawing in this pose.';
  const links = outgoing();
  actions.replaceChildren(...links.map((flow) => {
    const button = document.createElement('button');
    button.textContent = flow.action;
    button.onclick = () => follow(flow);
    return button;
  }));
  for (const element of frame.querySelectorAll('[data-wf-tap]')) {
    const flow = links.find(({ part }) => part === element.dataset.part);
    if (!flow) { element.removeAttribute('data-wf-tap'); continue; }
    if (!element.matches('button, a, input')) {
      element.tabIndex = 0;
      element.setAttribute('role', 'button');
    }
    element.setAttribute('aria-label', flow.action);
  }
  fit();
  const panel = actualSize && frame.querySelector(overlay);
  // Without a panel (or a part) there is no control to keep focused: `panel && part && …` would be `false`, which `?.` calls.
  const control = panel && part ? [...frame.querySelectorAll('[data-wf-tap]')].find((element) => element.dataset.part === part) : null;
  control?.focus({ preventScroll: true });
  if (actualSize && scroll !== undefined) stage.scrollTop = scroll;
  else if (panel) {
    const fresh = [panel, ...panel.querySelectorAll('[data-part]')].filter((element) => !before.has(element.dataset.part));
    reveal(control, fresh.length ? fresh : [panel]);
  } else stage.scrollTo(0, 0);
  return panel;
}
// Scrolls the canvas so the elements sit in the part of it the window shows. When they do not fit,
// shows their top, moved only as far as keeps the focused control in view.
function reveal(focused, elements) {
  const moving = frame.getAnimations({ subtree: true });
  for (const animation of moving) animation.currentTime = animation.effect.getComputedTiming().endTime;
  const rects = [focused, ...elements].filter(Boolean).map((element) => element.getBoundingClientRect());
  for (const animation of moving) animation.currentTime = 0;
  const box = stage.getBoundingClientRect();
  const top = Math.max(box.top, 0) + 12;
  const bottom = Math.min(box.bottom, innerHeight) - 12;
  const wantTop = Math.min(...rects.map((rect) => rect.top));
  const wantBottom = Math.max(...rects.map((rect) => rect.bottom));
  let move = wantTop < top || wantBottom - wantTop > bottom - top ? wantTop - top : Math.max(0, wantBottom - bottom);
  if (focused) move = Math.max(move, rects[0].bottom - bottom);
  stage.scrollTop += move;
}
function fit() {
  if (!shown) return;
  if (actualSize) { frame.style.fontSize = model.em + 'px'; return; }
  const style = getComputedStyle(stage);
  const width = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const size = Math.max(1, Math.min(model.em, width / shown.w, height / shown.h));
  frame.style.fontSize = size + 'px';
}
new ResizeObserver(fit).observe(stage);
zoom.onclick = () => {
  actualSize = !actualSize;
  stage.classList.toggle('actual-size', actualSize);
  stage.tabIndex = actualSize ? 0 : -1;
  zoom.textContent = actualSize ? 'Fit to window' : 'Actual size';
  if (!actualSize) stage.scrollTo(0, 0);
  fit();
};

function follow(flow) {
  stop();
  const panel = show(flow.to, true, { part: flow.part });
  if (!panel) screens.focus();
  else if (!frame.contains(document.activeElement)) stage.focus({ preventScroll: true });
}
function usePart(event) {
  if (dragged) return;
  const part = event.target.closest('[data-wf-tap]');
  const flow = part && outgoing().find((link) => link.part === part.dataset.part);
  if (!flow) return;
  event.preventDefault();
  follow(flow);
}
frame.addEventListener('click', usePart);
// PL-195: scrolling over the device scrolls its screen and plays each behavior there.
function scrollScreen(y) {
  if (!shown?.scroll) return;
  scroller.value = String(scrollFrame(frame, Math.min(shown.scroll, y)));
}
scroller.addEventListener('input', () => scrollScreen(scroller.valueAsNumber));
frame.addEventListener('wheel', (event) => {
  if (!shown?.scroll || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  scrollScreen(Number(scroller.value) + event.deltaY * pointsPerPixel(frame));
}, { passive: false });
let finger = null;
let dragged = false; // a finger that scrolled the screen does not also tap what it lifted from
frame.addEventListener('pointerdown', (event) => {
  if (shown?.scroll && event.pointerType !== 'mouse') finger = { y: event.clientY, from: Number(scroller.value) };
});
frame.addEventListener('pointermove', (event) => {
  if (!finger) return;
  if (Math.abs(event.clientY - finger.y) > 6) dragged = true;
  scrollScreen(finger.from - (event.clientY - finger.y) * pointsPerPixel(frame));
});
for (const type of ['pointerup', 'pointercancel']) {
  frame.addEventListener(type, () => { finger = null; setTimeout(() => { dragged = false; }); });
}
frame.addEventListener('keydown', (event) => {
  if (['Enter', ' '].includes(event.key) && !event.target.matches('button,a,input')) usePart(event);
});
screens.onchange = () => { stop(); show(screens.value); };
poses.onchange = () => { stop(); pose = poses.value; show(page, false); };
journeys.onchange = stop;
back.onclick = () => {
  stop();
  if (!last.length) return;
  const { id, scroll } = last.pop();
  show(id, false, { scroll });
};
function startJourney() {
  const journey = model.journeys[Number(journeys.value) || 0];
  if (!journey) return;
  last = [];
  run = { screens: journey.screens, index: 1 };
  show(journey.screens[0], false);
}
function advance() {
  if (!run) return;
  const id = run.screens[run.index++];
  show(id);
  if (run.index >= run.screens.length) stop();
}
function playNext() {
  advance();
  if (run) tick = setTimeout(playNext, 1500);
}
next.onclick = () => {
  if (!run) startJourney();
  pause();
  advance();
};
play.onclick = () => {
  if (tick !== null) { pause(); return; }
  if (!run) startJourney();
  if (!run) return;
  play.textContent = 'Pause';
  tick = setTimeout(playNext, 1500);
};
show(page, false);
