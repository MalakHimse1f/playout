# src/web: the Playout web app

The app has no build step and no dependencies. It uses plain ES modules and CSS, and `node bin/playout.js serve` serves it.
The page lives at `/`, the app files at `/web/…`, and the shared record logic at `/core/…`, which the server and this app both import.

## Files

```
index.html            loads the CSS files and js/app.js
css/tokens.css        colors, type, spacing, radii, shadows, motion timings, z layers. Change values here, nowhere else.
css/app.css           base, top bar, steps, buttons, tags, panes, canvas, document, lists, forms, dialogs, toasts, job strip, states, breakpoints
css/<area>.css        one per area: home, project, brief, research. Add one per new step.
js/app.js             routes (History API), view swaps, boot
js/api.js             one function per server route, ApiError, the event stream with reconnect
js/state.js           the store, the derived view, the actions, job tracking
js/ui.js              h(), icons, motion helpers, popover, menu, dialog, toast, keys, formatting
js/chrome.js          top bar, seat and name control, people list, empty and loading blocks
js/frame.js           the workspace frame: top bar with steps, three panes, drawer, job strip
js/steps/index.js     the step registry
js/steps/<id>.js      one module per step (brief, research; placeholder.js stands in for the rest)
js/steps/common.js    pieces shared by steps: the Project pane, agents section, target and provider names
js/views/home.js      the project list and the "New project" dialog
js/views/project.js   one project's features, "New feature", and the settings page (one function per section)
js/views/project-backlog.js  a code folder's BACKLOG.md rows on the project page, read only rows with their reason
```

## Routes

`/` home · `/p/:project` project · `/p/:project/settings[/:section]` settings · `/p/:project/f/:feature[/:step]` workspace.
With no step in the URL, the frame opens the step that is running or needs you, or else the step after the last one done.

## The step contract

A step is a module `{ id, label, status(view, state), mount(ctx) }`. Register it in `js/steps/index.js`; the order comes from `playbook.steps`.

- `status` returns one of `'ready'`, `'needs you'`, `'running'` or `'done'` (or `null`), and the top bar draws its mark. `view` is the derived view (below). It may be null while the record loads.
- `mount(ctx)` fills three empty panes. It may return a cleanup function.
  - `ctx.left`, `ctx.center`, `ctx.right` are the pane elements.
  - `ctx.drawer` has `open({ title, sub, body, foot })` and `close()`.
  - `ctx.state` has `get()`, `select(selector, fn)` and `subscribe(fn)`. Its subscriptions end on their own when the step unmounts.
  - `ctx.actions` holds the store's actions.
  - `ctx.frame` has `{ projectId, featureId, step, go(stepId), openLeft(), closeLeft(), onCleanup(fn) }`.
- At 1120 px and below, the left pane becomes a drawer. It is the same element, so a step needs no code for this. At 760 px and below, the right pane stacks under the center.
- The frame handles the step's enter and leave motion. Use `enter(el, { i })` for anything a step adds later.

To build decide, scope, layout, spec or backlog:

1. Write `js/steps/<id>.js` and `css/<id>.css`.
2. Link the CSS from `index.html`.
3. Replace the `placeholder(...)` line in `steps/index.js`.

`brief.js` shows a canvas step. `research.js` shows a document step with an outline and a detail pane.

## The store

`state.js` holds one object:

```
{ me, providers, kits, projects, project, feature: { id, record, log, files }, view, job, backlogs, people, conn, loading, errors }
```

- `view = derive(record, settings)` is computed from `/core/record.js` each time the record changes. It is never stored on the server. It holds:
  - `has` (which stages have run), `facts`, `decisions`, `path`, `totals`, `scenarios` (slice 1 and 2), `ready`
  - `options`: a Map from decision id to `[{ option, cost, ruledOut, needsSignoff, chosen, proposed }]`
  - `footing`, `assumptions`, `specVersion`
- Change the record only with `actions.applyOp(op, ...args)`. It never throws. When the server refuses with 409, a quiet toast shows the server's own sentence and the call returns `null`. When it succeeds, the record is fetched again.
- `actions.run({ from, to } | { stage } | { auto: true })` starts agents. The job strip and step marks follow `state.job`:

  ```
  { id, state: 'running'|'done'|'failed'|'stopped', stage, plan, stages: { [stage]: 'waiting'|'running'|'done'|'failed' },
    line, provider, model, effort, started, ended, entries, tokens, error, request }
  ```
- The event stream belongs to the frame:
  - `record` events fetch the record again.
  - `job` events fold into `state.job`.
  - `presence` events fill `people`; you are not in that list.
- For fixtures or tests, `playout.actions._event('job', {...})` sends an event through the same path as the stream.
- In the browser console, `playout.state()` shows the store.

## ui.js helpers

- **Building nodes.** `h('tag.class', props, ...children)` builds elements and never parses HTML. Props cover `text`, `on*`, `data`, `style`, `attrs`, and DOM properties.
  - Text from a record, a project file or an agent goes in as a child, or through `prose(text)` for Markdown-style text.
  - If you ever must build an HTML string, use `esc()`. Never put a record's text into `innerHTML`.
- **Motion.** `spring(k, c)` turns a real damped spring into CSS `linear()`. `--spring` and `--glide` are installed at boot.
  - `enter(el)` and `leave(el)` blur in and out.
  - `flip(els, mutate)` animates layout changes. `swap(el, ...)` replaces content with a short crossfade. `bump(el)` gives a small spring pulse.
  - Everything respects prefers-reduced-motion.
- **Overlays.**
  - `popover(anchor, content)` and `menu(anchor, items)`.
  - `dialog({ title, sub, body, actions })` returns a promise and traps focus. ⌘/Ctrl+Enter runs the primary action.
  - `toast(message, { quiet, action })`.
- **Keys.** `keys('mod+enter', fn)` registers a shortcut and returns a function that removes it. Shortcuts pause while a dialog is open.
- **Words and numbers.** `plural`, `relTime`, `clock`, `compact`, `initials`, `shortDir`, `footingTag(footing)`, `whoChip(person)`, `seatName`.

## Look and words

- Black, white and gray on a dot grid. The fun is in motion (springs, glides, blur on enter and leave), never in decoration.
- Selected, hover and focus states stay quiet: a hairline or a soft gray fill. A selected row is never filled in color and outlined.
- Footing always looks the same:
  - read: a solid outline
  - stated: a gray fill
  - assumed: a dashed outline

  Use `footingTag()`.
- Every view has empty, loading and error states, and each one offers a way on: "Try again", or a link back.
- Copy uses plain words and short sentences, in American spelling. No em dashes, no exclamation marks.

## Running it

```
PLAYOUT_HOME=<scratch folder> node bin/playout.js serve --port 4801
```

Setting `PLAYOUT_HOME` keeps test projects out of `~/.playout`. Then open http://localhost:4801.
