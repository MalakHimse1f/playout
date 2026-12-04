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
let page = model.screens[0].id;
let pose = model.poses[0].key;
let last = [];
let tick = null;
let shown = null;

function option(label, value) { return new Option(label, value); }
screens.replaceChildren(...model.screens.map(({ name, id }) => option(name, id)));
poses.replaceChildren(...model.poses.map(({ label, key }) => option(label, key)));
journeys.replaceChildren(...model.journeys.map(({ label }, i) => option(label, i)));
poses.hidden = model.poses.length < 2;
journeys.hidden = model.journeys.length < 2;
play.disabled = !model.journeys.length;
const outgoing = () => model.flows.filter((flow) => flow.from === page && byId.get(flow.to)?.frames[pose]);

function stop() {
  clearTimeout(tick);
  tick = null;
  play.textContent = 'Play';
}
function show(id, remember = true) {
  if (remember && id !== page) last.push(page);
  page = id;
  const item = byId.get(page);
  const drawing = item.frames[pose];
  frame.innerHTML = drawing?.html ?? '';
  shown = drawing;
  screens.value = page;
  back.disabled = !last.length;
  status.textContent = drawing ? item.name : 'This screen has no drawing in this pose.';
  const links = outgoing();
  actions.replaceChildren(...links.map((flow) => {
    const button = document.createElement('button');
    button.textContent = flow.action;
    button.onclick = () => { stop(); show(flow.to); };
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
}
function fit() {
  if (!shown) return;
  const style = getComputedStyle(stage);
  const width = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const size = Math.max(1, Math.min(model.em, width / shown.w, height / shown.h));
  frame.style.fontSize = size + 'px';
}
new ResizeObserver(fit).observe(stage);

function usePart(event) {
  const part = event.target.closest('[data-wf-tap]');
  const flow = part && outgoing().find((link) => link.part === part.dataset.part);
  if (!flow) return;
  event.preventDefault();
  stop();
  show(flow.to);
  screens.focus({ preventScroll: true });
}
frame.addEventListener('click', usePart);
frame.addEventListener('keydown', (event) => {
  if (['Enter', ' '].includes(event.key) && !event.target.matches('button,a,input')) usePart(event);
});
screens.onchange = () => { stop(); show(screens.value); };
poses.onchange = () => { stop(); pose = poses.value; show(page, false); };
journeys.onchange = stop;
back.onclick = () => { stop(); if (last.length) show(last.pop(), false); };
play.onclick = () => {
  if (tick !== null) { stop(); return; }
  const journey = model.journeys[Number(journeys.value) || 0];
  if (!journey) return;
  last = [];
  let index = 0;
  play.textContent = 'Pause';
  const step = () => {
    show(journey.screens[index++]);
    if (index < journey.screens.length) tick = setTimeout(step, 1500);
    else stop();
  };
  step();
};
show(page, false);
