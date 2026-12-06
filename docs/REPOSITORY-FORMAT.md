# Repository format: one backlog and one Playout project in a repository

**Status: AGREED by Lane on 2026-12-04 (PL-049).** Playout reads and writes it since PL-050, PL-058 and PL-106, and on 2026-12-05 adopted the unified backlog format (the `Category` column, the six shared statuses and the `item.md` header lines), which `work/check.mjs` and `src/core/backlog.js` enforce. PL-049's one review (one Opus reviewer at high effort, 2026-12-05) checked this document against its definition of done; Lane reviews it next, before PL-049 is marked done. The phone app confirms it can follow this when PL-055 integrates it. ShapeShiftr2's checker change is committed locally there (26c278cc), not seen from Playout (section 13). Sources read for the draft: ShapeShiftr2 `BACKLOG.md` and `work/check.mjs` (read only), Playout `BACKLOG.md`, `work/check.mjs`, PL-049, PL-050, PL-056, `docs/ARCHITECTURE.md` and `src/core/record.js` (merged PL-048). Two read-only reviews (backlog half, project-files half) and ShapeShiftr2's checker run on disposable copies informed the draft. Words in capitals (MUST, SHOULD) bind every client.

## 1. Principles

- Repository files are the record. Every client (desktop Playout, the phone app, agents, editors, Git) reads and writes the same files.
- One writing service per project: the Mac's Playout server. Desktop and phone call its API and never write files themselves. Agents and editors may write files directly and are handled as outside edits (section 6).
- A reader never guesses. An unknown status, column, field or option is shown as written, kept as written, and never mapped silently.
- Nothing is renumbered, deleted, overwritten or committed without that action's own consent.

## 2. The backlog file

`BACKLOG.md` holds one table. It is read by header, not by position.

- Required columns, found by label: `ID`, `Title`, `Type`, `Status`. Optional: `Category`, `Area`. Any other column is kept and ignored. Order of columns is the file's.
- `Category` (Dec 5 2026, the unified format: `| ID | Title | Category | Type | Status |`, extra columns such as `Area` or `Platform` after Title by convention; the checker reads by header and does not enforce the order) is one of, in this order: `Serious bugs` (states something untrue, or the person cannot do the task), `UI/UX` (any UI or UX problem, UI refactors included), `Moderate bugs` (the task can be done but is confusing or takes another path), `Enhancements`, `New features`, `Minor bugs`. Rows that are not finished run in that order, smallest first within a category (a judgment the checker cannot make). A finished row's category is not ranked. A backlog without the column keeps its own order of unfinished rows.
- Finished rows (the statuses declared finished, section 4) stay at the bottom, below every unfinished row, with or without a `Category` column.
- ID cell: `[SS-040](work/SS-040/)`. The text and the link must name the same ID and the folder `work/<ID>/` must exist; every folder in `work/` is an item listed in the table (the checker allows only those folders and its own `check.mjs` there). IDs are never reused or renumbered. Prefix and width belong to the repository (`SS-###`, `PL-###`). A title never contains `|`. The next ID is one more than the highest ever used, deleted ones included, so a gap such as SS-041 stays unused.
- Row order is priority. A client changes order only when the person reorders.
- "How this works" is a list above the table. It is prose for people. A client reads only the declaration lines in section 4 from it.
- A client edit changes only the cells it means to change. It keeps every other byte: prose, unknown columns, alignment spaces, separator row, blank lines, trailing newline, BOM, and each line's own ending (LF or CRLF, even mixed). An edit that cannot be made this way is refused, not approximated.

Item folder by type (as both repositories use today; the checker of each repository stays the authority for its own files):

| Type | Files | `item.md` headings |
| --- | --- | --- |
| Bug | `item.md` | Current behavior, Desired behavior, Definition of done |
| Enhancement | `item.md`, `wireframe.html` | Desired behavior, Desired user experience and UI, Definition of done |
| UI refactor | `item.md`, `current.html` and its images, `wireframe.html` | Intent, Definition of done |

`item.md` starts `# <ID>: <title>` (as in the table), a blank line, then the type on its own line. In a backlog with a `Category` column, machine-readable lines follow the type line directly, one per line, in this order: `Category: <the row's category>`, `Parent: <ID>` (optional: the item it was filed from or split from), `Blocks: <ID>, <ID>` (optional: other rows of the table that cannot start until this one is done), `Serves: <goal>` (e.g. `Client 1`, `Influencer apps`, `Better tools`), and `Changes: <screen>/<region>` for UI work (the region the item's wireframe.html changes) or `Changes: flow <name>` otherwise. A reader stops at the first other line; a client keeps the lines it does not use. An Enhancement with no UI says `No UI change` and has no wireframe. Wireframes are grayscale, one labeled frame per state. An item folder may hold more sections than these, and a client keeps them. Any type may have `decisions/`.

Playout's checker adds house rules for its own repository, which other readers do not enforce: `item.md` has exactly its type's headings, in order, each with text; the folder holds only the type's files, `decisions/`, and for a UI refactor the images `current.html` shows; a Gherkin scenario (Given, When, Then) stands under Definition of done, and under Desired behavior for an Enhancement; `No UI change` is the whole Desired user experience section, with an optional period; no file has an em dash outside a person's own words (section 14, decision 3); `BACKLOG.md` and an item's own files (not its decisions) have no heading with the word Plan or Steps; and a `Decision needed:` line ends in `?`.

## 3. Decisions

One file per question: `work/<ID>/decisions/D-NN.md`, numbered within the item, never reused. This is the only authority for an item's shared questions (section 8 for Playout's richer Decide model).

```
# D-01: <the question as a short title>

Status: Open

## Question
<sentences with enough context to decide>

## Options
- A: <label>. <what it means and costs>
- B: <label without a period> <text>

Recommendation: A. <why>

## Answer
```

A decision has at least two options with distinct letters and one `Recommendation:` line naming one of them or `none`; the checker reports a file without them.

Real files differ in small ways and every client MUST accept them: option labels with or without a period (a reader does not require a "label. text" split and treats the whole line as the option's text), `Recommendation: A, why` or `A. why` or `none`, extra sections or fields, unknown lines in `## Answer`. A patch touches only the `Status:` line and the `## Answer` body, and keeps everything else.

Answer fields, in this order when present, each at column 0: `Choice:`, `Own answer:` (section 3.1), `Decided: YYYY-MM-DD`, `Note:`. Status becomes `Decided` and the date is the day of the answer.

- `Choice: B` means option B and must be a listed letter. `Note:` is a few words that travel with a proposed option and may keep any punctuation, except that an em dash is refused unless the backlog has the Custom answers line (section 14, decision 3). Notes already in a file are kept.
- Open means the Answer has no `Choice:`, `Own answer:`, `Decided:` or `Note:` line (other lines are kept). A decided file with no Choice or no date is invalid and is shown, not repaired.

### 3.1 Custom answers (decided 2026-12-04, section 14 decision 2)

A free-text `Choice:` is ambiguous: text equal to a letter reads as that option, and multi-line text does not fit. So:

```
Status: Decided

## Answer

Choice: Other
Own answer:
    Keep the numbers, but show the date they were made.
    B is not enough: we also want a link to the new data.
Decided: 2026-12-04
```

- `Choice: Other` says the answer is the person's own words. `Own answer:` is followed by the text on lines indented four spaces. Blank lines inside are kept. The text is stored exactly as written (any characters, any language, a lone `A`, the word `Decided:`), and a reader never trims, wraps, or truncates it. A custom answer has no `Note:` (the words say it all, as in Playout's merged PL-048). Note (PL-061, after the PL-050 clarification in section 14): own words never start or end with an empty line. A writer refuses them; a reader keeps such a file's words as written, indented blank lines included, and shows it as a problem. Blank lines after the words that are not indented are layout before the next field, not words.
- Option letters are single capitals, so `Other` never collides with an option.
- Em dash: both repositories' checkers reject an em dash in a file. Lane decided (section 14) that the checkers skip answer text; Playout's checker does since PL-050 (the `Choice:` and `Note:` lines and the `Own answer:` body). Until a repository's checker does, its writer refuses to save such text rather than change the person's words.
- Alternative considered: indented continuation lines straight after `Choice:` with no discriminator. It passes both checkers unchanged but cannot tell own words `B` from option B, so a writer would have to refuse a single-letter own answer.
- Compatibility: ShapeShiftr2's checker accepts `Choice: Other` today (it only tests single-letter choices) and ignores the `Own answer:` lines, but a viewer that does not know the discriminator may not show the words (not checked for ShapeShiftr2's backlog viewer). So a repository adopts custom answers only by declaring it (section 4), after its viewer and checker read the discriminator.
- Without that declaration a client does not write `Other`. A legacy `Choice:` that is a single letter not listed, or free text of any other kind, is shown as "unrecognized answer" with its exact text. It is never resolved to an option and never rewritten.

### 3.2 Legacy inline questions

Some `item.md` files carry a line `Decision needed: <question>` with no options. A client shows it as an open question. It creates a `D-NN` from it only when the author supplies the question and the real options. A client never invents options, recommendations or a letter.

## 4. Status and lifecycle

A backlog declares its vocabulary in "How this works" with the sentences ShapeShiftr2 already uses; Playout's `BACKLOG.md` uses the same two since Dec 5 2026. Each is the first sentence of its list item, and more prose may follow it:

```
- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.
- Done, Installed and Deployed are finished.
- Custom answers: Choice Other with Own answer.   (optional)
- No heading uses the words Plan or Steps.         (optional, PL-206)
```

The last line is a format rule a writer keeps to: no heading of an item (`#` to `######` in `item.md`) uses a listed word, as a whole word in any case. Playout's writers read it (`formatRules` in `src/core/backlog.js`): Make a backlog sends a title that breaks it back to the agent and writes nothing while an item would break it, so writing an item never fails the repository's own check. This repository's `work/check.mjs` reads the same line (Plan and Steps when it is missing). No other format rule is declared this way yet.

Roles come from the declaration, never hardcoded: `In progress` and `Needs decision` appear exactly as written, the first declared status is the waiting status, and statuses named as finished are finished. A backlog with finished statuses keeps those rows until the owner archives; one with none deletes the row on pass.

Known sets today: ShapeShiftr2 uses the six above and keeps finished rows at the bottom until Lane archives (deleting row and folder). Playout used Open, In progress, Needs decision until Dec 5 2026 and now declares the six as well (its `Open` rows became `Queued`). Its retention is unchanged: archiving there happens when an item passes its review and Lane's sign-off, which delete the row and folder ("How this works", last line), so a finished row stays at the bottom only until then. Its backlog does not declare custom answers, so a writer offers only the listed options there. Rules:

- With no declaration, a client reads exactly the labels of those two sets, treats legacy `Open` as `Queued`, shows any other label as written, and does not write a status it cannot classify. It never infers lifecycle from prose.
- **Recommended for newly adopted shared projects:** the six statuses and `keep-finished`. An existing repository keeps its own labels and finished-item workflow until its owner approves a migration.
- `Needs decision` is set when a decision is filed and an Open decision exists. When the last Open decision is answered the item returns to `Queued`, or to `In progress` when the writer says an agent is working on it.
- Answering a decision is two writes, the decision file first and then that one `Status` cell. If the second is missing, any client may finish it, and the checker reports the pair as repairable. Sibling rows and cells are never touched.
- Archiving is its own explicit operation by the owner: it removes the row and the folder, and Git keeps the history. No other operation removes either.

## 5. Playout project data

Playout keeps its existing architecture: a project is a folder with `.playout/`. Home is `$PLAYOUT_HOME` (default `~/.playout`). The format only says what is repository data and what is not.

| Path | Class | Notes |
| --- | --- | --- |
| `.playout/PROJECT.md`, `.playout/AGENTS.md` | Canonical | team prose, read by every stage |
| `.playout/playout.json` | Canonical | settings: name, folders (label and portable path), kit, targets, allowance, playbook, routing, checks, research; written by commit through `settings-log.jsonl` |
| `.playout/kits/`, `.playout/templates/*.md` | Canonical | the team's own kits and spec templates |
| `.playout/features/<id>/record.json` | Canonical | brief, stage outputs (facts, decisions, layout per target and pose, plan), choices, `own` answers and estimates (PL-048), accepted spec and hand-off, order state, corrections, comments, sign-offs, run summaries |
| `.playout/reports/*.md`, `.playout/updates/*.md` | Canonical | report and update decisions from repositories and outside builds |
| `.playout/reports/settled/*.md`, `.playout/updates/taken/*.md` | Canonical | a report once a person answered it and an update once a feature took it in (PL-085): moved out of the waiting folder by a hard link then removing the old name, never replacing a file (a clash takes `<name>-N`), so it no longer counts toward the 500 files Playout reads and accepts per waiting folder. Shown from the copy the record keeps |
| `.playout/settings-log.jsonl`, `audit-log.jsonl` | Sanitized canonical | semantic history; portable paths, no secrets. Reading needs it: without the settings log a fresh checkout invents "Unknown / external" history. `*.jsonl` merges with `merge=union` |
| `.playout/playbook-proposals.json`, `playbook-roles.json`, `profile/current.json`, `profile/revisions/*`, `profile/AGENTS-interface.md` | Canonical | team playbook and interface profile (roles only; invites are local-only) |
| `.playout/features/<id>/speckit/spec.md`, `clarify.json` | Canonical | read by later stages |
| `.playout/local.json`, `playbook-invites.json`, `requests.json`, `profile/interview-draft.json`, `.write.lock`, `*.tmp`, `*.old` | Local-only | machine folder path per label, invite hashes, replay receipts, drafts, locks |
| `.playout/profile/freshness.json`, `features/<id>/wires.key`, `speckit/commands/`, `speckit/context.md`, `out/prototype.html`, `out/surfaces.json` | Regenerable | rebuilt from canonical files |
| `.playout/features/<id>/replies/`, `build-shots/` | Local-only | raw agent replies and build screenshots |
| `.playout/features/<id>/log.jsonl`, `metrics.json` | Sanitized canonical | who, what, when, cost and timing; no raw reply text |
| `.playout/features/<id>/out/spec.md`, `slice.feature`, `backlog.json`, `brief.md`, `orders/*.md`, `screens*.json`, `wires/*.png` | Regenerable, tracked | rebuilt from canonical files; tracked by Lane's decision so a fresh clone shows them at once. The record wins: Playout rebuilds them when they disagree, so a hand edit to one is not kept. Sanitized like canonical files (no machine paths) |
| `.playout/features/<id>/out/builds.json`, `out/record.json` copy, `out/prototype.previous.html`, `review.json`, earlier `out/` snapshots | Historical, not regenerable | build replies and judge output; kept where they are, never deleted, never newly tracked by Playout; new ones are written under `$PLAYOUT_HOME` |
| `.playout/features/<id>/evidence/` | Canonical, owner-made | optional hand-drawn canonical sketches or revision evidence; distinct from generated wires |
| `.playout/features/<id>/autopilot/` | Canonical, except `run.json`'s `now` list, which is live state, and the local-only dot folders and files named below | the concept autopilot (PL-181 to PL-187): `run.json` (`state` running, done, failed or stopped; `started`, `finished`, `tools` used, `now` [{ worker, label, since }], `steps` [{ id, label, state, worker }], `assumptions` [{ question, answer, why }], `error` when it failed, and `note` when Playout found it left running, PL-396; `run.json` names no machine or process), `research.md` (competitors, wedges, gaps and table stakes, then `## First-hand complaints` with a `### <competitor>` section each: complaints with their sources, or a line saying none were found, PL-208), and `concepts/<n>/` for n = 1 to 3: `concept.json` ({ id, name, pitch, wedge, direction: { name, tokens }, screens: [{ id, title, file }], revision }), `screens/<screen-id>.html` (one self-contained screen at the first device's size, every element a person could point at marked `data-el`; on iPhone the top 60px stay empty, under the status bar and Dynamic Island), `spec.md` (one `## <screen title>` section per screen, titled as in `concept.json`, with a `### <data-el id>` entry for every element: content, states, data and what tapping it does) and `app/index.html` (the clickable demo Make a demo writes, PL-185 and PL-208: the drawn screens as `<template data-screen="<id>">` elements and the agent's taps as JSON, shown by a small player of Playout's; one self-contained document with inline CSS and JavaScript and nothing loaded from the network, keeping every `data-el` id of the screens; Playout runs it in an opaque-origin sandbox where it cannot fetch, open windows or navigate the page, and a reply that links to other pages, or whose prototype sets a width, height or overflow on html or body once it renders, a script's included, is sent back, PL-210). A change asked for from Ask (PL-184) rewrites one concept's `screens/` and `spec.md` in place, and its `app/index.html` too when it has one (PL-186; PL-211: rebuilt from the changed screens as Make a demo builds it, the agent replying with the taps only), bumps its `revision`, and keeps the files of the revision before in `concepts/<n>/previous/` (`concept.json`, `spec.md`, `screens/`, and `app/` when the change rewrote it) until Undo puts them back, the next change replaces them, or Make a demo rebuilds the demo (PL-211: the rebuild is the latest step, so it clears `previous/` and Undo is no longer offered). `previous/change.json` ({ job, change, at }: the job that ran the change, its words, when it landed; PL-202) names the change Undo puts back: Undo names that job and is refused for any other, so only the latest change is undone, and the canvas and Ask offer Undo while it is there. A change, an Undo or Make a demo is made in the concept's `.next/` folder, local only and never tracked: before its first rename, `.next/swap.json` (PL-209: { kind, moves, state }) names every rename the swap makes, so when Playout starts it finishes a swap whose renames were all made and moves back one that was cut short, leaving the concept wholly as it was or wholly changed and no `.next/`. Its `kind` (`change`, `undo` or `demo`) names the step in the start-up line and in the refusal for a marker Playout did not write (PL-407): an interrupted change, Undo or Make a demo; a marker with no kind Playout writes is refused and named as any of the three. A run draws its concepts in `autopilot/.drawing/`, each written to `.drawing/.<n>.next/` and renamed to `.drawing/<n>` whole (PL-209), and swaps them in as `concepts/` when it finishes (PL-208; the last run's wait in `autopilot/.replaced/` during the swap and come back when it fails, or when Playout starts after a swap it was killed in), so the last run's concepts stay until the new ones exist: a run that stops or fails keeps them, and a stopped run's finished concepts are kept only when there were none before. PL-396: `run.json` says running only while a Playout process runs it, and while it runs `autopilot/.running.json` ({ pid, host, started }: local-only and never tracked, so a clone has none) names that process; it is removed when the run ends, however it ends. When Playout starts, and when a project is added to a running Playout, a run that says running is marked stopped (`now` emptied, `finished` set, its running steps stopped, `note` saying what stayed on the canvas) together with the `.drawing/` and `.replaced/` recovery, unless this process runs it, `.running.json` names a live process on this machine, or it names another machine sharing the folder (which cannot be told, so it is left as it is); a run with no `.running.json` (written before runs named their process, or cloned while it ran) is marked stopped, and a `.running.json` beside a run that is not going on is removed |
| `.playout/features/<id>/refactor/` | Canonical | the refactor research (PL-196) and its board (PL-197, a step matrix since PL-212): `board.json`, `images/`, and the research's `research.md` and `findings.json`. `board.json` is { `title`, `about` (the feature refactored, e.g. "onboarding"), `updated`, `question` (the decision the board helps make), `takeaway` (one sentence: the strongest supported answer or the change to test), `steps`, `rows`, `cells`, `findings`, `arrows` }. A step is { `id`, `title` }: a column, what the person is doing (e.g. "Connect bank"), in order. A row is { `id`, `kind` `yours` or `app`, `title` (the app's name), `source` { `name`, `url` } (where its screens came from, e.g. Mobbin), `note` (what the app does differently), `screens` }; the person's screens are the one `yours` row, first, and the apps follow most relevant first. `screens` is the row's whole flow in order, each { `id` (unique in its row), `image`: `images/<file>` (PNG, JPEG, GIF or WebP; Playout reads its size from the file), `title`, `source` }. A cell is { `row`, `step`, `screen` }: that row's screen at that step, one at most (one with an image when there are two), none where the app has no such step; an app's screen with no image is drawn in its row's flow, not in a cell, unless a finding or arrow is about it. A finding is { `id`, `text`, `row`, `step` }: one idea, in the cell of its evidence, most important first. An arrow is { `id`, `from` (a finding id), `to` { `row`, `step` }, `label` }, only where position cannot show the link. Ids of steps, rows and findings are letters, digits, `-` and `_`, unique across them. Limits, kept when Playout reads the file: at most 6 steps, 3 findings of at most 12 words (longer is cut), one arrow per finding and none to its own cell; the first 3 apps are the overview and the rest are shown on request; a finding on a row past them is left out. The board holds no coordinates and no key: Playout lays it out (steps across, rows down, a finding under its screen). A board in PL-197's first shape (`groups`, `cards`, `arrows`) is read as a matrix whose steps are the person's screens in order and whose rows' screens line up by order; its "breaks convention" stickies become findings on the screens their arrows pointed at. A cell or arrow whose ends are not on the board, an image outside `images/` and a link that is not http or https are left out. Images are shown as files with `<img>`; nothing on the board runs a script |
| `$PLAYOUT_HOME/state/<project>/features/<id>/backlog-proposals/<job>.json` | Local-only | a proposal of backlog items kept beside its job (PL-206), from any route's Backlog step (PL-528): `{ job, n, by, at, route, revision, result, dropped, written, discarded }`. `route` is `feature`, `single`, `concept` or `refactor`; `revision` the spec revision it was proposed from; `result.items` the items as proposed and then edited on the step (each `{ title, behavior, ui, screens, elements, scenarios, size, waits, assumptions, notIn }`, `waits` the indexes of the items it waits on); for a feature, `result.note` when no agent split its slice and the items are one per slice, and `result.why`, what went wrong, shown only to the owner; `dropped` the indexes left out. PL-222: each of an item's `assumptions` is `{ text, owner, disposition, by?, note?, question?, answer?, why? }`, read from autopilot's `run.json` for a concept and from the record's assumptions (PL-219) for a feature, the project-wide footing the spec only counts left out; `disposition` is `default`, `answered` or `decision`, and an item with a `decision` is written as Needs decision with one `decisions/D-NN.md` per such assumption (section 3; an older plain string reads as a default with no owner). `notIn` starts with what the whole spec leaves out (a feature's options decided against, a concept's `out_of_scope` from the agent). `size` is in the team's unit (`result.unit`): for a feature the sum of the work orders the item holds when the plan covers it, else its scenarios' share of Scope's size for their slice (`result.sizeNote` says which); for a concept the agent's number in that unit, or the sizing model's estimate with agent time. With a plan, a feature item's `waits` come from its work orders. A concept's proposal, like a feature's, is out of date and not written once its spec's revision changes. Write finds it after a restart and writes it once; Cancel marks it `discarded` |
| `$PLAYOUT_HOME/state/<project>/features/<id>/concept-changes/<n>.json` | Local-only | the screens reply of a change to concept n that passed its checks while the demo rebuild after it failed (PL-408): `{ change, els, base, value, at }`, `base` a hash of the concept's `concept.json`, screens, `spec.md` and demo as they were; a retry of the same change on the concept as it still is rebuilds only the demo from it. Another change, an Undo, Make a demo or the change landing removes it |
| `shots/`, `compare/` | Local-only | screenshots and comparisons; under `$PLAYOUT_HOME` for new ones |
| `.playout/.settings-transaction.json` and other recovery state | Local-only | moves under `$PLAYOUT_HOME`; never a repository file |
| `$PLAYOUT_HOME/projects.json`, `projects/<slug>/` | Local-only | registration and no-repository projects |
| `$PLAYOUT_HOME/seats.json`, `providers.json`, `help.json`, `trusted-commands.json` (the project commands the owner trusted on this computer, by exact text, PL-148), share keys, invite secrets, API keys and sign-in tokens, caches, raw replies, runtime logs | Local-only | machine paths, credentials and secrets never enter the repository. The feature's `log.jsonl` and `metrics.json` above are semantic history (who, what, cost), not runtime logs; a `tokens` field there or in `record.json` is a usage count |

- Tracking is an explicit scope: Playout offers a `.playout/.gitignore` that allows only the canonical files above and the tracked regenerable outputs, and ignores everything else (so a file added by a later version is local until someone classifies it), shows it, and writes it only on consent. The repository's root `.gitignore` and `.git/info/exclude` change only on consent. ShapeShiftr2 already has a `.playout/` that its `.git/info/exclude` hides from Git and that holds full Mac paths in `playout.json`, `settings-log.jsonl`, `AGENTS.md` and records; adopting it needs Lane's consent and the path rewrite in section 10. It forces no tracking, does not edit existing ignore rules unasked, and never rewrites history. A `.playout/.gitignore` an earlier Playout wrote, byte for byte as written, is offered again with the current rules beside it, and replaced only on consent (PL-143), so files a later format shares, such as `reports/settled/` and `updates/taken/`, are tracked; one a person wrote or edited is kept as it is. Already-tracked historical files stay tracked and are reported.
- Sanitizing: a portable path is relative to the primary repository or a folder label; absolute paths, home paths, tokens and keys are removed before anything is written to a canonical file.
- Registration only: `projects.json` stores an id and a folder. A project with no repository stays under `$PLAYOUT_HOME/projects/<slug>/`, local, until the owner attaches a repository and approves copying its canonical files there. Make a backlog (PL-215) is one way to attach one: the owner sees the folder (`~/Projects/<slug>` unless they change it), and Write backlog makes it with Git, saves it as the project's first code folder (its path in `local.json`), and moves the `BACKLOG.md` and `work/` kept under `$PLAYOUT_HOME` into it. Such a project's backlog is then its first folder's. Its items' spec and screens are copied into that folder as `docs/<concept>/spec.md` and `docs/<concept>/screens/<id>.html`, and each item names them by those paths.
- Layout behaviors (PL-195): in `record.json`, a drawn screen (`stage.layout.screens[].states[].screen`, and a decision's `wire`) may hold `behaviors`, a list of `{ part, kind, from?, to?, at?, rate? }`. `part` is a part id on that screen, `nav`, `tabs` or a library pattern of the screen such as `fab`, one behavior per part. `kind` is `collapse-on-scroll` (`from` and `to`: heights in points, such as 280 and 64), `hide-on-scroll` (hides on scroll down, shows on scroll up), `show-on-scroll` (`at`: points scrolled before it shows), `sticky` or `parallax` (`rate`: the share of the scroll speed, 0 to 1). Older records have none, and a reader ignores an unknown kind. The written spec and work orders describe each one (Scroll and motion).

## 6. Writes, revisions and conflicts

- A revision is the SHA-256 of a file's bytes. Every read returns it. Every write sends the revision it was based on (the "precondition").
- The writing service re-reads the file, compares, writes a temporary file in the same folder and renames it, serialized per project. If the revision differs, nothing is written: the reply says the file changed, who changed it when it can tell, and the newer file stays.
- The client keeps the person's unsent draft and shows it beside the new file. Retry is safe only after the client re-reads and the person confirms the change still applies. A deliberate edit starts from the fresh revision.
- First valid answer wins. A second answer to the same decision fails its precondition, shows the first answer, and keeps the draft. Changing a decided answer is a separate action started from the current revision.
- Writing a status cell checks that this row's cell still holds the expected old value and then patches only that cell, so a row added at the same time is kept; if the cell changed, the write is refused.
- Every save of a canonical file under `.playout/` happens inside a per-project lock (`.playout/.write.lock`, created exclusively, holding pid and time, stale after 10 seconds, never committed). The Playout command line takes the same lock. An agent that edits a canonical file by hand cannot take it, so agents are told to use the `playout` commands for those files.
- A write that would produce bytes identical to the file writes nothing and leaves its time unchanged.
- A save of several files is staged first, under `$PLAYOUT_HOME`, with each file's revision and bytes as Playout read them to build its new content (else at that moment). Applying it, at once or on the next read after a crash, never writes over a file changed since: the save is refused, the newer file stays, and what it wrote goes back to its staged bytes. That put-back is recorded before it starts, so a crash during it is finished by the next read. A recovery a person did not see is told in `recovery.log` beside it.
- Limit, stated plainly: a read, compare and rename in one process cannot stop a non-cooperating editor or Git from writing between the compare and the rename. The service rereads after the rename and reports a conflict if the bytes are not the ones it wrote. Git history is the recovery. The contract does not claim more.
- Outside edits (agents, editors, `git pull`, branch switch) are detected by the file watcher and a revision check (today the watcher covers only `.playout/`; it must also cover `BACKLOG.md` and `work/**`), and shown on desktop and phone within two seconds. A file with conflict markers (a `<<<<<<<` line outside a code fence, or inside a `gherkin` fence, and any later `>>>>>>>` line, fenced or not, since a conflict can split a fence; markers quoted in any other fence and a lone `=======`, a heading's underline, are not), invalid shape or a colliding ID or `D-NN` is shown as a visible conflict, read only, with its problem. Playout never resolves it and never applies last writer wins.

## 7. Feature and item linkage

- A feature links to an item with `link: { repo: "<folder label>", item: "<ID>" }` in its `record.json`. Label and ID are identity. A host path is never part of it, so a clone elsewhere keeps the link. One feature links to at most one item and one item to at most one feature. The item folder is not edited by the link.
- A feature also keeps every item its Backlog step wrote (PL-528), in `backlogItems: [{ repo, item, title, revision, spec, scenarios, waits, at, by }]` in its `record.json`: the folder label and ID, the title as written, the spec revision the items were proposed from, `spec` the copy of that spec written beside the items in the folder (PL-222: `docs/<name>/spec.md`, made for every write, never overwritten, so the item's link opens the spec as it was at its revision after later edits), the ids of the spec scenarios the item builds (its work orders are those scenarios' orders), and the IDs of the items it waits on. A feature may write many items, one per slice or more, over several writes; each write appends. These are not links: an item written this way can still be linked by `link` above.
- Several decisions of a feature may link to `D-NN` files by `{ repo, item, decision }` with `authority: "backlog"` or `"record"`. A `"backlog"` link maps the file's letters to the decision's options with `options: { "A": "<option id>", ... }`.

## 8. One authority per decision

The fork's `docs/REMOTE.md` (branch `t3/pr-data-layer`) differs from merged PL-048 and loses to it: own answers are `choices[id].option = '_own'` plus `own[id]` with line breaks kept (not `option: 'custom'`, not flattened), and the feature link lives in the committed `record.json`, not in a local `.playout/remote.json` that a fresh checkout would lose.

- A question born in a backlog item lives in `D-NN` only. Playout's Decide step shows it by link and writes it through the same Mac API. It keeps no second writable copy.
- A question born in Playout's Decide model keeps its structured form in `record.json` (options with prices, states, sign-offs, own answers). If a backlog item should show it, `D-NN` is a generated, marked read-only view and the answer is written in Playout.
- Desktop and phone use the same API and the same record. A tool that finds both copies writable reports a conflict.

## 9. Several code folders

- One owner-selected primary repository holds `.playout/` and the project's metadata. `playout.json` `folders` entries are `{ label, path }`; `path` is `.` or relative to the primary when the folder is inside or beside it. A path that exists only on this Mac (absolute, another drive) is kept in `.playout/local.json` under the label (local-only), and a clone asks the person to reattach that label.
- The owner chooses one primary backlog for all folders or one backlog per repository. An item's identity is `(label, ID)` so two backlogs never collide. Build checks and profile exports per folder are decided in PL-029 and PL-030; this format only gives them the folder label as key.

## 10. Moving over and restoring

- Version 1 files (`"v": 1`, today's layout) are read as they are. Opening one sets `"v": 2` in `playout.json` and rewrites only what the move needs: full folder paths move to `local.json` (the path in `playout.json` becomes relative or is left out), and full paths of a known folder inside settings-log snapshots and record references become `<label>/<relative path>`, with a `migrate` line in the feature log. Own answers saved under the old `own` id are read, not rewritten.
- The move is idempotent: a second run changes no byte. Every write validates before replacing and keeps the old file until the new one is verified. On any error the configuration and records stay exactly as they were.
- A clone of a repository on a Mac with an empty `$PLAYOUT_HOME`, when added to Playout, shows features, decisions, layouts and specs. Regenerable files are rebuilt. Missing local-only files are reported as absent, not as errors.
- Boundary with PL-056: PL-050 reads and writes this format. PL-056 asks, separately, for consent to create structure, and then separately whether to import clearly unstarted work. Import is selected, partial, previewed and undoable, and in-progress, finished or unclear items and the sources stay as they are.

## 11. Worked examples

Each file below is checked as written: `node work/check.mjs` passes on a disposable repository holding exactly the files of 11.1, and again on one holding 11.2, and the record in 11.3 has the record's shape (`recordShapeProblem`) and maps its linked decision (`decisionAuthority`).

### 11.1 A backlog in the unified format

One item of each type, finished rows last, and decisions Open and Decided. The ID prefix is the repository's own (`HB`). The backlog declares custom answers, so `HB-003` may hold an answer in own words.

`BACKLOG.md`:

````
# Habits backlog

## How this works

- Each row links to an item folder. Give the folder path to the agent as its brief.
- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.
- Done, Installed and Deployed are finished.
- Custom answers: Choice Other with Own answer.

## Items

| ID | Title | Category | Type | Status |
| --- | --- | --- | --- | --- |
| [HB-001](work/HB-001/) | Totals count deleted habits | Serious bugs | Bug | Queued |
| [HB-002](work/HB-002/) | Rebuild the history screen | UI/UX | UI refactor | In progress |
| [HB-003](work/HB-003/) | Charts for the coach | Enhancements | Enhancement | Needs decision |
| [HB-004](work/HB-004/) | Keep streaks in the person's time zone | Enhancements | Enhancement | Done |
````

`work/HB-001/item.md`, a Bug:

````
# HB-001: Totals count deleted habits

Bug
Category: Serious bugs
Serves: Client 1
Changes: Today/totals

## Current behavior

The total on Today still counts a habit after it is deleted.

## Desired behavior

The total counts only the habits that exist.

## Definition of done

```gherkin
Scenario: A deleted habit leaves the total
  Given a person has three habits
  When they delete one
  Then the total on Today says 2
```
````

`work/HB-002/item.md`, a UI refactor (its folder also holds `history.png`, the screenshot `current.html` shows):

````
# HB-002: Rebuild the history screen

UI refactor
Category: UI/UX
Blocks: HB-003
Serves: Client 1
Changes: History/list

## Intent

One row per day, newest first, with each habit's streak beside it.

## Definition of done

```gherkin
Scenario: Newest day first
  Given a person checked in on three days
  When they open History
  Then the newest day is the first row
```
````

`work/HB-002/current.html`:

````
<!doctype html>
<html><body><main>
<h1>History today</h1>
<img src="history.png" alt="History as it is today">
</main></body></html>
````

`work/HB-002/wireframe.html` (grayscale, one labeled frame per state; HB-003's is drawn the same way):

````
<!doctype html>
<html><body style="font-family: sans-serif; color: #333; background: #fff">
<section><h2>History, three days</h2><ul><li>Today: Read 3, Walk 5</li><li>Yesterday: Read 2</li></ul></section>
<section><h2>History, empty</h2><p>No check-ins yet.</p></section>
</body></html>
````

`work/HB-003/item.md`, an Enhancement:

````
# HB-003: Charts for the coach

Enhancement
Category: Enhancements
Parent: HB-002
Serves: Client 1
Changes: Habit/chart

## Desired behavior

The coach sees each habit's check-ins as a chart.

```gherkin
Scenario: A week at a glance
  Given a person checked in on four of seven days
  When the coach opens the habit
  Then the chart shows four filled days of seven
```

## Desired user experience and UI

One chart under each habit's name; its range follows D-01.

## Definition of done

```gherkin
Scenario: The chart matches the check-ins
  Given a person checked in on four of seven days
  When the coach opens the habit
  Then the chart shows four filled days of seven
```
````

`work/HB-003/wireframe.html`:

````
<!doctype html>
<html><body style="font-family: sans-serif; color: #333; background: #fff">
<section><h2>Habit, four of seven days</h2><p>Read 20 pages</p><p>[chart: 4 filled bars of 7]</p></section>
<section><h2>Habit, no check-ins</h2><p>Read 20 pages</p><p>No check-ins this week.</p></section>
</body></html>
````

`work/HB-003/decisions/D-01.md`, Open (so HB-003 is Needs decision):

````
# D-01: Week or month first

Status: Open

## Question
The coach opens a habit about once a week. Which range does its chart show first?

## Options
- A: Week. Seven bars, easy to read on a phone.
- B: Month. Thirty bars, more of the trend, thinner bars.

Recommendation: A. It matches how often the coach looks.

## Answer
````

`work/HB-003/decisions/D-02.md`, Decided with a letter (option labels without a period, and `Recommendation: B, why`):

````
# D-02: Where the chart lives

Status: Decided

## Question
Does the chart get its own tab, or sit on each habit's screen?

## Options
- A: Its own tab
- B: Under each habit

Recommendation: B, one less place to look.

## Answer

Choice: B
Decided: 2026-12-04
````

`work/HB-003/decisions/D-03.md`, Decided with a letter and a note:

````
# D-03: What the coach sees after an edit

Status: Decided

## Question
A person corrects last week's check-ins. What does the coach see?

## Options
- A: Update line. One line above the chart saying it changed.
- B: Nothing. The chart just changes.

Recommendation: A. The coach should not be surprised.

## Answer

Choice: A
Decided: 2026-12-04
Note: Update line must say how many entries changed.
````

`work/HB-003/decisions/D-04.md`, Decided in the person's own words (section 3.1; no `Note:`, and the words may hold any characters, an em dash too):

````
# D-04: What the coach can print

Status: Decided

## Question
The coach prints charts for a weekly meeting. What should printing give?

## Options
- A: Screenshot. Print the screen as it is.
- B: Page per habit. One habit on each page.

Recommendation: B. Fits a binder.

## Answer

Choice: Other
Own answer:
    One page per person, every habit on it.
    No colors — the coach's printer is black and white.
Decided: 2026-12-05
````

`work/HB-004/item.md`, an Enhancement with no UI (no wireframe), finished and so the last row:

````
# HB-004: Keep streaks in the person's time zone

Enhancement
Category: Enhancements
Serves: Client 1
Changes: flow streaks

## Desired behavior

A streak day ends at midnight where the person is.

```gherkin
Scenario: A late check-in counts for that day
  Given a person in Denver checks in at 11:30 pm
  When the streak is counted
  Then the check-in counts for that day
```

## Desired user experience and UI

No UI change

## Definition of done

```gherkin
Scenario: Midnight follows the person
  Given a person in Denver checks in at 11:30 pm
  When the streak is counted
  Then the check-in counts for that day
```
````

### 11.2 A backlog without Category, with Area and an unknown column

A backlog in ShapeShiftr2's shape (an illustration, not its file). Columns are read by header, so the optional `Area` column and a column the format does not name (`Owner`) are kept. With no `Category` column, `item.md` has no header lines and the rows keep their own order.

`BACKLOG.md`:

````
# Coach backlog

## How this works

- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.
- Done, Installed and Deployed are finished.

## Items

| ID | Title | Type | Area | Owner | Status |
| --- | --- | --- | --- | --- | --- |
| [SS-040](work/SS-040/) | Coach charts miss the last day | Bug | Coach | lane | Needs decision |
````

`work/SS-040/item.md`:

````
# SS-040: Coach charts miss the last day

Bug

## Current behavior

The coach's chart stops a day early.

## Desired behavior

The chart ends on the last day with a check-in.

## Definition of done

```gherkin
Scenario: The last day is drawn
  Given a person checked in today
  When the coach opens the chart
  Then today is the last bar
```
````

`work/SS-040/decisions/D-01.md`, Open:

````
# D-01: Which day ends a week

Status: Open

## Question
The chart groups days into weeks. Which day ends a week?

## Options
- A: Sunday. As the phone's calendar does.
- B: The person's start day. The weekday they joined.

Recommendation: A. People already read weeks that way.

## Answer
````

### 11.3 A Playout feature with its layouts, spec and run summary

The feature `coach-charts` builds HB-003 in the folder labeled `app`. Its folder, by class (section 5):

```
.playout/features/coach-charts/
  record.json                              canonical: the whole record, below
  log.jsonl, metrics.json                  sanitized canonical: who did what, runs with cost and time
  out/spec.md, out/slice.feature,
  out/brief.md, out/backlog.json,
  out/orders/chart.md, out/screens.json,
  out/wires/habit__iphone__portrait.png    regenerable, tracked: rebuilt from record.json
  wires.key                                regenerable, not tracked
  replies/, build-shots/                   local-only, not tracked
```

`out/builds.json` and the build's raw replies are written under `$PLAYOUT_HOME`, never in the repository. Portable folders in `.playout/playout.json` (an absolute path would go to `.playout/local.json` instead):

```json
{ "folders": [{ "label": "app", "path": "." }, { "label": "API", "path": "../habits-api" }] }
```

The record below holds only the fields this example needs (a real record holds more, section 5): the link to HB-003; a decision linked to `HB-003 D-02` with authority `backlog`, so the file's `Choice: B` is its answer and the record keeps no copy of it (section 14, PL-106); a decision born in Playout and answered there in own words; the layout of one screen for each device and pose (`iphone` portrait, `duo` closed); one order's measured actual; and one run summary.

`.playout/features/coach-charts/record.json`:

```json
{
  "v": 1,
  "id": "coach-charts",
  "title": "Charts for the coach",
  "link": { "repo": "app", "item": "HB-003" },
  "brief": { "text": "The coach sees each habit's check-ins as a chart.", "size": "feature" },
  "stage": {
    "decisions": {
      "decisions": [
        {
          "id": "placement", "title": "Where the chart lives",
          "options": [{ "id": "tab", "name": "Its own tab" }, { "id": "habit", "name": "Under each habit" }],
          "link": { "repo": "app", "item": "HB-003", "decision": "D-02", "authority": "backlog", "options": { "A": "tab", "B": "habit" } }
        },
        {
          "id": "style", "title": "How a chart looks",
          "options": [{ "id": "lines", "name": "Lines" }, { "id": "bars", "name": "Bars" }]
        }
      ]
    },
    "layout": {
      "parts": [{ "id": "week-chart", "name": "Week chart", "node": "chart", "built_with": "Swift Charts", "footing": "assumed" }],
      "screens": [{
        "id": "habit", "name": "Habit", "route": "/habit", "scenarios": ["placement", "style"],
        "states": [
          { "target": "iphone", "state": "portrait", "screen": { "nav": { "title": "Read 20 pages" }, "body": [{ "t": "chart", "id": "week-chart" }] } },
          { "target": "duo", "state": "closed", "screen": { "nav": { "title": "Read 20 pages" }, "body": [{ "t": "chart", "id": "week-chart" }] } }
        ]
      }]
    }
  },
  "choices": { "style": { "option": "_own", "by": "Lane", "at": "2026-12-05T10:12:00.000Z" } },
  "own": { "style": { "text": "Bars, not lines.\nKeep the axis labels.", "by": "Lane", "seat": "product", "at": "2026-12-05T10:12:00.000Z" } },
  "orders": {
    "chart": { "state": "done", "actual": { "orderId": "chart", "at": "2026-12-05T11:02:00.000Z", "method": "agent-time-v1", "kind": "behavior", "build": "swiftui", "provider": "claude", "model": "sonnet", "ms": 412000, "minutes": 6.9, "tokens": 48210, "cost_usd": 0.62 } }
  },
  "runs": [
    { "stage": "layout", "at": "2026-12-05T10:20:00.000Z", "ok": true, "provider": "claude", "model": "sonnet", "effort": "medium", "ms": 41200,
      "usage": { "input": 12000, "output": 3100, "cache_read": 8000, "cache_write": 900, "reasoning": 400, "total": 24400 }, "cost_usd": 0.21, "tries": 1, "errors": [] }
  ]
}
```

`metrics.json` is the list of the feature's run summaries, each as in `runs` above. `out/spec.md`, generated from the record (the record wins; a hand edit is rebuilt away), begins like this (abridged):

````
# Charts for the coach

**Slice 1 of 1.** 4 of 10 days. Ready check: passed.

## Scenarios

### 1. Where the chart lives

~~~gherkin
Given a coach follows a person
When the coach opens a habit
Then the week chart is under the habit's name
~~~

- Chosen: Under each habit, 2 days (firm), by HB-003 D-02 on 2026-12-04
````

## 12. Acceptance matrix (disposable copies only)

| Case | Expected |
| --- | --- |
| Both repositories and both checkers, as they are on main | Both valid, or each difference listed with its smallest change; ShapeShiftr2 files unchanged without Lane |
| Own answers: multi-line, text equal to `A`, words containing `Decided:` | Stored and read back byte for byte; never read as an option |
| `Choice:` unknown letter or legacy free text | Shown as unrecognized, never mapped, never rewritten |
| Two answers to one decision | First wins; second refused with draft kept; no-op write changes no byte or time |
| Git conflict markers, colliding `D-NN`, file changed after read | Visible conflict, save refused, newer file kept |
| Legacy Area column, `Open` status, no declaration | Read, shown, edited without loss; no migration happens |
| Empty `$PLAYOUT_HOME`, fresh clone | Project restores; regenerable files rebuilt; local-only reported absent |
| Commit of a throwaway project | No logs, caches, keys, tokens, absolute paths, raw replies or screenshots |
| Several code folders, primary and per-repository backlog | Each layout passes its checker; labels key every link |
| Version 1 records, run the move twice | No loss; second run changes nothing |
| PL-056 import | Offers only clearly unstarted items; partial selection; undo restores every file |

## 13. What each repository changed, and what is left

- Playout: done. PL-050 made its checker and `src/core/backlog.js` read the table by header (optional `Area` and `Category`, other columns kept), the statuses by declaration, `decisions/` folders, `Choice: Other` with `Own answer:`, the em dash skip for a person's own words and the light shape of a Queued imported item. On 2026-12-05 its `BACKLOG.md` took up the unified format (the six statuses, the `Category` column, the `item.md` header lines, finished rows last). `node work/check.mjs` passes on main (104 items, 2026-12-05). It has no `Decision needed:` lines and no `decisions/` folders today.
- ShapeShiftr2, judged only from what this document quotes (its files are not on every machine, and nothing there has been touched): at the draft its `work/check.mjs` required exactly `ID, Title, Type, Status`, so an `Area` column failed ("table header is not | ID | Title | Type | Status |"); `Choice: Other` with `Own answer:` passed and an unlisted letter failed. Its orchestrator reviewed the draft at 1d51983 and confirmed that header-based reading is the smallest change, the status wording is unchanged, and no other conflict exists. Its only reader of `Choice:` is `work/check.mjs` (the viewer on the parked branch `t3/backlog-viewer` writes Choice but does not know `Own answer:`, and Lane is not pursuing it). The decision 4 change (header-based reading with an optional `Area`, `Choice: Other` with `Own answer:`, the em dash skip) is committed locally there at 26c278cc, not yet seen from Playout. What it still needs, each with Lane's go:
  1. To stay valid as it is: nothing beyond 26c278cc on its main. Its six statuses and finished rows kept at the bottom already match section 4, and its `decisions/` files match section 3.
  2. To take up the unified format (optional for it): a `Category` column with unfinished rows in category order, the header lines in every `item.md` (section 2), and its checker checking both as Playout's does.
  3. To take answers in own words: the `Custom answers` line in its "How this works", once its checker reads the discriminator (26c278cc, by its description).
- Cross-run on disposable copies, measured on 2026-12-04 before PL-050 and not re-run since: Playout's checker on ShapeShiftr2 data gave 21 errors (decisions folders, extra item sections, "No UI change: ..." wording, an "Enter steps" heading read as a Steps heading); ShapeShiftr2's checker on Playout data gave 7 (items whose question was inline, with no `decisions/`). Playout's checker now accepts `decisions/` folders and Playout has no inline questions left, so what remains is Playout's house rules (section 2), which stay local; other readers do not enforce them. Whether ShapeShiftr2's checker accepts Playout's `Category` column and header lines is not known here.

## 14. Decided and still open

Lane decided on 2026-12-04:

1. **Lifecycle for shared projects:** the six ShapeShiftr2 statuses, finished rows kept until the owner archives, declared in "How this works"; legacy `Open` reads as `Queued`. An existing repository keeps its own labels until its owner approves a migration.
2. **Custom answers:** `Choice: Other` with an indented `Own answer:` body, adopted per repository only when its checker declares it.
3. **Em dash in own words:** each repository's checker skips the `Choice:`, `Own answer:` and `Note:` text, which is stored exactly as written. Until a repository's checker does so, its writer refuses such text.
4. **ShapeShiftr2 checker:** its orchestrator may change `work/check.mjs` (header-based table reading with an optional `Area`, `Choice: Other` with `Own answer:`, the em dash skip). Playout's checker gets the same changes in PL-050.

Also decided the same day:

5. **Generated outputs:** the regenerable files in `out/` are committed (the table in section 5 says which). Build replies, `out/builds.json`, the `out/record.json` copy, `out/prototype.previous.html`, screenshots and raw output stay local.
6. **Imported unstarted items:** a light shape is valid while the item is Queued: title, source and desired behavior in plain words, with no scenarios or wireframe. Starting the item fills it out to the full form. Both checkers must accept the light shape for a Queued item.
7. **Several code folders:** one `.playout/` in the owner-chosen primary repository; other folders by label with a relative path or a local attach. PL-029 and PL-030 still decide per-folder checks and exports.
8. **Commits:** people and agents commit `.playout/`. Playout commits only when asked separately, each time.

Lane agreed the contract as a whole on 2026-12-04. ShapeShiftr2's viewer is parked and no longer a reader of `Choice:`.

Clarifications from the PL-050 build (2026-12-04): the line `- Custom answers: Choice Other with Own answer.` is how a writer knows a repository's checker accepts `Choice: Other` and skips answer text for the em dash rule; without it the writer never writes `Other` and refuses a `Note:` with an em dash. The light shape of an imported item has `## Source` and `## Desired behavior`, no Gherkin, and is valid only while the item is Queued (or Open in a backlog that uses Open). With no declaration the waiting status is `Open` if the file uses Open and not Queued, else `Queued`. Own words that start or end with an empty line are refused with the reason, because blank lines after a body are layout; CRLF in own words reads back as LF. A folder in the same parent as the project is stored as `../<name>`; any other path goes to `local.json`. Every D-NN file that claims a colliding number is read only. Writers say an agent is working on the item with a `working: true` flag on the answer, which moves it to In progress.

Clarifications from the PL-058 build (2026-12-05, decided by the orchestrator for Lane; Lane may change them): a decision-level link is the record decision's `link: { repo, item, decision, authority }` in `stage.decisions.decisions[]`. A generated, read-only `D-NN` view says `Authority: record` on its own line above `## Question`. The server reports a conflict, and answers neither copy through the file, when a link's authority is neither `backlog` nor `record`, when one `D-NN` is linked from more than one decision, when the authority is `record` but the file lacks that line, when the file has that line but the authority is `backlog`, or when the authority is `backlog` and the feature also holds its own choice for that decision. A file whose authority is `record` is answered in Playout only (409 `authority`). One exception to section 8: while a link's authority is `backlog`, the feature's own decision stays writable (its later steps need an option), so both copies can be written before either is; it is not reported as a conflict until the feature also chooses. Instead the feature's decision says it is linked to `<ID> D-NN` and answered there, opens that file's card, and warns before a choice that choosing there creates a conflict.

Clarification from the PL-172 build (2026-12-06, decided by the orchestrator for Lane; Lane may change it): a decision added later, in `extra.decisions` (a capability from Ask), carries its `link` the same way, and every reader of a link reads both lists. A link with authority `record` may map a letter of the file to `null`: a letter the file had before it became the view, which names no option of the decision and is never given to one. When such a link is removed, or moved to another file, the file loses its `Authority: record` line and is Open again, every other line and its byte order mark kept; a view Playout writes keeps the byte order mark its file has. A capability added again through Ask keeps the link it had.

Clarifications from the PL-106 build (2026-12-05, decided by the orchestrator for Lane; Lane may change them): a feature decision linked with authority `backlog` counts as answered when its `D-NN` file is Decided with a letter the link's `options` map names and that map names one of the decision's options (a proposed or an added one, not own words). Playout derives that choice every time it reads the record, as `choices[id] = { option, by: "<ID> D-NN", at: <Decided date>, from: { repo, item, decision } }`, and drops it whenever `record.json` is written, so the file stays the only copy and the Spec gate, the pipeline, Decide and the spec writer read the same answer. A note on that choice is refused in Playout (409): it is written in the file. Choosing in Playout stays as the PL-058 clarification says: Decide warns, and a choice made anyway is the feature's own and shown as a conflict. A Decided file the link cannot map (a letter the map leaves out or maps to no option, an answer in own words, an answer that is no letter, a file that cannot be read) leaves the feature's decision open and is shown as a conflict that says why; it never counts as answered.

Clarifications from the PL-168 build (2026-12-06, decided by the orchestrator for Lane; Lane may change them): a link with authority `record` also carries `options: { "A": "<option id>", ... }`, the letters of its generated `D-NN` view. Playout adds a letter for each option the map does not name yet (the first free one, in the record's order) every time it writes `record.json`, and never moves or gives a letter again, also once its option is removed, so a view made again after its file was lost has the letters it had. The answer's letter is the one file option whose text is the chosen option's name, else the letter the map gives it. When the view cannot hold the answer (no letter for the chosen option, or own words where `BACKLOG.md` has no Custom answers line) it stays Open, and when it could not be written it stays as it was; either way the server says why and Decide shows it on the feature's decision, on the file's card and its row under Backlog questions, and on the view Decide lands on once every decision is made (a choice moves Decide on). A crashed save replayed on the next read writes the view too. Once a view Playout writes leaves its item with no open question, Playout moves the item's Status from Needs decision to the backlog's waiting status, as an answer through section 5 does; it does not move it back when an answer is taken back.

External clients must implement the discriminator and the repository's own semantics before they write either.
