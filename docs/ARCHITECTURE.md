# Playout: architecture and contracts

Self-hosted. One Node process, no build step, no database. Agents run through the user's own command line tools.

```
bin/playout.js            entry: CLI and web server
src/core/                 pure ESM, no Node APIs. Runs in the server and in the browser.
  shapes.js               stage output contracts (source of truth)
  validate.js describe.js shape checks, semantic checks, shape → prompt text
  record.js               the feature record and every operation on it
  render.js               record → spec, .feature, work orders, backlog, agent brief
  plan.js                 work orders → waves and a schedule
  wire.js                 wireframe JSON → HTML
src/server/
  runner/                 run one agent call (Claude, Codex, ACP). Uniform result with tokens and time.
  store.js prompt.js stage.js pipeline.js build.js review.js raster.js http.js mask.js
src/web/                  the app (static files, ES modules)
kits/                     devices, components, templates, presets. Same schema as a team's own kits.
guidance/                 what the agents are told: STEERING.md, wire.md, stages/*.md, judge.md
skills/playout/           the Claude Code skill that starts a feature from any repo
scaffolds/, samples/      the sample app's starting point and brief
```

## 1. Project files

A project is any folder with a `.playout/` folder in it. The registry of known projects is `$PLAYOUT_HOME/projects.json` (`PLAYOUT_HOME` defaults to `~/.playout`). A project with no repository lives in `$PLAYOUT_HOME/projects/<slug>/`.

Which of these files are repository data, and how they are read and written by every client, is the agreed repository format in `docs/REPOSITORY-FORMAT.md` (canonical, tracked outputs, regenerable, historical, local-only: `src/core/project-files.js`). Playout offers a `.playout/.gitignore` and `.playout/.gitattributes` written from that table (`GET` and `POST /api/projects/:p/tracking`, the second only with `{ "consent": true }`, and never over a file that is there). Every save of a canonical file holds the project's `.playout/.write.lock` (`withProjectLock` in `store.js`, never committed), and a write whose bytes equal the file's writes nothing. The lock file carries an owner id, pid, host and time, and is made exclusively. Two live holders never overlap: another process takes it over only when the holder's pid is gone, or when it is older than 10 seconds and was not refreshed, and then only through an exclusive `.takeover` marker so two waiters cannot both take it. A holder refreshes the time during long work (nested saves every 2 seconds, `refreshProjectLock(dir)` between steps of a migration) and removes the file only while it still carries its own owner id. A holder is fenced: right before every rename (`writeFileAtomic`, `replaceFolder`), every log append and every nested save, it reads the lock again, and if another process took it over meanwhile it writes nothing more and answers 409 with reason `busy` (`fence()` in `store.js`). A writer that finds the lock held waits at most 250 ms and is answered 409 with reason `busy`, so the event loop is never blocked for seconds. Every canonical write under `.playout/` takes it: setting a project up (`playout.json`, `PROJECT.md`, `AGENTS.md`), records and logs, settings, `playbook-roles.json` (roles only; invites, with their code hashes, are in the local-only `playbook-invites.json`, and invites an older Playout kept in the roles file move there as soon as the project opens, all or none) and its proposals, `reports/*.md`, a correction remembered into `.playout/AGENTS.md`, profile exports, Spec Kit's `speckit/spec.md` and `speckit/clarify.json`, kit revisions under `kits/`, `kits/kind-threads.json` (by the revision it was read at) and a kit apply's record pins (each a record save by revision), and `updates/*.md`. Spec Kit's agent works in `$PLAYOUT_HOME/state/<project id>/features/<id>/speckit/`, never in the repository; its spec and questions are published into `.playout` together, under the lock. A kit revision whose generated fields name this Mac's paths or carry a secret is refused, so its digest is the digest of what is kept. The tracking offer also lists files under `.playout/` that Git tracks already but that are local-only or historical (`tracked: [{ file, kind, untrack }]`, from `git ls-files`), each with the `git rm --cached` command that untracks it and keeps the file; nothing is run. The settings reads that log a change made outside Playout take it too, after looking again inside it, so two processes log one change once.

What is only about this Mac stays out of the repository, under `$PLAYOUT_HOME/state/<project id>/` (`localDir` in `store.js`; the id is the folder's name and a hash of its path): the recovery state of a save in progress (`.transaction.json`, `.settings-transaction.json`) and, under `features/<id>/`, a feature's historical outputs: the failed first replies in `replies/`, the screenshots in `shots/`, `build-shots/` and `compare/`, `review.json`, `out/builds.json`, the `out/record.json` copy and `out/prototype.previous.html`. Such files an older Playout left in the repository stay where they are and are still read (`historicalFile` reads the `$PLAYOUT_HOME` copy first); a recovery file left in `.playout/` is replayed once and then only it is removed. A transaction of either kind names only files its kind writes (`refusedName` in `store.js`), and `local.json` only when it was staged under `$PLAYOUT_HOME`: one naming anything else is dropped whole before anything is written, and `recovery.log` says so.

Everything written into a canonical file goes through one cleaner first, `sanitizer(dir)` in `migrate.js`, and the save returns the cleaned record with its revision. The cleaner changes only fields Playout generates, by key: paths, folders, files, refs, command lines, `env`, URLs, check results and raw agent output (`path`, `paths`, `dir`, `cwd`, `repo`, `ref`, `refs`, `file`, `files`, `folder`, `where`, `cmd`, `command`, `commands`, `env`, `output`, `stdout`, `stderr`, `error`, `errors`, `raw`, `url`, `not_run`, `stack`, `trace`, `log`, `logs`, `tail`, `out`, `src`, `href`, `shot`, `screenshot`). There a known folder's full path becomes `<label>/<relative path>`, the project folder `.`, Playout's home `$PLAYOUT_HOME` and the home folder `~`, and real token shapes (a private key, a password in a URL, `sk-`, `ghp_`, `github_pat_`, `xox`, `AKIA` keys, a bearer token, `key=value` and `--token` secrets) are cut to `[private]`; a string under a credential-named key becomes `[private]` wherever it is. A full path outside every known folder (one starting at a folder at the machine's root, such as `/opt/...`) becomes `[path]/<its last name>` in a generated field. Words a person or agent wrote (a brief, choices, own answers, notes, comments, layout text, report text) are kept exactly, a full path they typed included, and so is a token pasted into them: the cleaner cannot tell it from the words around it. A report's `line:` is copied from an order Playout wrote, so only that field of a report is cleaned. A setting whose key names a credential is refused with 400 and nothing is saved, because `playout.json` is shared through the repository. Nothing under `own`, `choices`, `comments`, `brief` or `notes` is cleaned, so an own answer to a decision whose id is a generated key (`output`, `path`) keeps its words. A check command (or an allowed command) that names a path only this Mac has (any absolute path but `/dev/`, in any characters, `/工具/deploy-check` too; a home folder however a shell spells it, `~`, `~/...`, `$HOME`, `${HOME}`, `%USERPROFILE%`; a drive letter, the project's own full path, any known folder's full path) or holds a secret (`--token=`, `ghp_`, `sk-`) is kept, as written, in the local-only `.playout/local.json` under `checks`, and read merged over `playout.json`: it still runs here and never enters a tracked file.

Every draft names the revision it was based on, and the write compares it under the lock right before saving. A revision is the SHA-256 of the file's bytes as read, never a fingerprint of its meaning, so a blank line added by hand makes a draft stale. Every feature reply carries `revision`, and a feature edit (`POST .../op`, the profile adopt and accept routes) sends it as `base`; a fingerprint is no base and is refused. Spec Kit notes the revisions of `speckit/spec.md` and `speckit/clarify.json` before its agent runs and publishes nothing if either changed meanwhile: the newer files stay and the run says "This changed. Review the latest version.". A record's revision is that of `record.json` (`recordRevision(record)`; `saveRecord(dir, record, log, { base })` and the `featureRecord` part of `commitTransaction` take it); a feature link takes it as `base` too and accepts nothing else; settings compare the journal revision they were prepared from, and any change of `playout.json`'s bytes, even one that changes no setting, is logged as an outside change of the file, so the revision moves with the bytes. A refused settings draft comes back with the latest files in `current`. A later read never clears it, so an edit made outside Playout since (an agent's, by hand) is never written over. A refused draft answers 409 with `STALE_MESSAGE` ("This changed. Review the latest version.") and the unsaved draft, and the client keeps it. `writeCanonical(dir, file, text, { base })` is the same precondition write for the other files under `.playout/`. Every desktop feature edit (`actions.applyOp`, `applyOpHere` in `state.js`: a Decide choice, the devices picker, every other operation) sends the revision on screen as `base`; only a reply to a comment says `base: null`. A stale edit answers 409 with reason `stale`, the newer record and revision in `current`, the unsaved operation in `draft`, and for a choice what is chosen now (`current.choice`) beside the one not saved (`draft.choice`); the app reads the feature again and says both. Every save reads its file back after the rename (`assertWritten` in `store.js`: `writeCanonical`, `saveRecord`, `commitTransaction`, `commitSettings`): other bytes mean a writer without the lock wrote in between, answered 409 with reason `changed-while-saving` and the file as it is now. A settings file's revision is the hash of its bytes, a byte order mark included, and a save keeps the mark. `GET /api/projects/:p` gives `revisions` for `playout.json`, `PROJECT.md` and `AGENTS.md`, and a template read gives its `revision`; a write of one settings file (`PUT .../files/:name`, `.../templates/:name`) must send a `base`, either that file revision or the journal revision, and is refused without one (400, reason `no-base`). Every desktop settings write sends it with a request ID and reads the project again on a 409. Every other write of a canonical file sends the revision it read as `base` and is refused without one (400, reason `no-base`, "Send the revision you read as "base", so a newer file is never written over."): a feature operation (all but `comment` and `reply`, which only append), a kit or preset apply (the project revision), a kit trial on a feature (the feature's `revision`, listed with each feature), a report action and a gap hold (the feature revision), a profile export into the repository (`repoRevision`), and playbook proposals, approvals, imports, roles and applies (`assertBase` in `store.js`). A settings save refused because the file changed while it was written is not replayed by a later read: its staged transaction is removed and only files still holding its text are put back. A `record.json` of the wrong shape (a list where a map by id belongs, such as `choices: []`) reads as a conflict, 409 with reason `invalid` and the `problem`, and every write to it is refused until it reads again (`recordShapeProblem` in `record.js`). Every write reads back what it wrote: `writeFileAtomic` checks the file after the rename (metrics, the offered `.gitignore`, every settings file), and a log line is appended with `appendChecked`, which checks the bytes it added.

```
<project>/
  AGENTS.md                      the repository's own rules for coding agents (optional, never written by Playout without asking)
  .playout/
    PROJECT.md                   what the product is: users, platforms, stack, components. Prose. Read by every stage.
    AGENTS.md                    how this team wants specs made: format, standards, procedures, words. Prose. Read by every stage.
    playout.json                 the structured part (below)
    kits/                        the team's own kits (optional)
    features/<feature-id>/
      record.json                the record (section 2)
      log.jsonl                  append-only: one line per operation
      out/                       rendered outputs: spec.md, slice.feature, backlog.json, orders/<id>.md, brief.md, screens.json, wires/*.png
      metrics.json               one entry per agent call and per check
    local.json                   this Mac only: the full path of each folder playout.json names without one (never committed)

$PLAYOUT_HOME/state/<project id>/   this Mac only (above)
  .transaction.json  .settings-transaction.json   a save in progress, replayed on the next read
  features/<feature-id>/
    replies/  shots/  build-shots/  compare/  review.json
    out/                         builds.json, the record.json copy, prototype.previous.html, the screens files the screenshot command reads
```

`playout.json`:
```json
{ "v": 2, "name": "Habit tracker",
  "folders": [{ "label": "app", "path": "." }, { "label": "API", "path": "../habits-api" }, { "label": "design" }],   // "design": its path is in local.json
  "targets": [{ "id": "iphone", "states": ["portrait"], "min_os": "iOS 27" }],
  "kit": "swiftui",
  "unit": "days",
  "allowance": { "n": 10, "by": "Lane", "on": "2026-12-03", "route": "words", "basis": "…" },   // a new project's also has "default": true
  "playbook": { "steps": ["brief","research","decide","scope","layout","spec","backlog"],
                "facts": ["audience","outcome","data","platforms"],
                "required_states": ["empty","error"],
                "signoff": ["new-infrastructure","data-model","privacy"],
                "template": "gwt", "words": {}, "acceptance": true, "inflight": 2, "backers": ["product","engineering"] },
  "research": "recall",
  "routing": { "default": { "provider": "claude", "model": "sonnet", "effort": "medium" },
               "decisions": { "provider": "claude", "model": "sonnet", "effort": "high", "split": false },
               "build": { "provider": "claude", "model": "sonnet", "effort": "medium", "mode": "per-order" } },
  "checks": { "build": "tools/build.sh", "test": "tools/test.sh", "screens": "node tools/screens.mjs" } }
```
`playbook.template` is `gwt`, `ears`, `story`, `checklist`, or the path of the team's own template under `.playout/` (for example `templates/ours.md`). Saving settings that name anything else is refused. A template under `.playout/templates/` (`templates/<name>.md`) can be read and written through the API and proposed by `setup`; a template is accepted only when the project's newest decided feature (else an empty one) can be written with it, and when it prints no raw record: `{{.}}` on an item of a list, or a list or `words` used as a value, would put "[object Object]" in the spec. Such a template is refused wherever it is saved or applied (the template `PUT`, set-up's reply and apply, and a settings save that names the file), with the lists and the fields to name instead. One that is already on disk still writes a spec; the app warns about it. `research` is `recall` (the default) or `web`: with `web`, the `research` stage and the `ask` operation browse when their route uses Claude Code or Codex; every other case runs from memory and emits a note that says why. Which it was is recorded as `lookup` on the run entry and on the job.

Version 2 (`"v": 2`) keeps only portable paths in `playout.json`: `.` for the project folder, a relative path for a folder inside it or beside it, and no path for one that only this Mac knows (a relative path is read from the project folder first, so `../../other/api` is one); that path is in `.playout/local.json` under its label (`src/server/migrate.js`). Playout reads the settings with those paths joined back in, and a save splits them out again, so the app and agents always see full folders. A clone that has no `local.json` lists such a folder in the project's `absent` (`{ label, file, why }`), not as an error; it is left out of the folders agents reach, settings still save, and giving the folder a full path again attaches it. Opening a version 1 project moves it once: `"v"` and the folder paths change in `playout.json` (its byte order mark and layout kept, the top-level `"v"` found by depth so a nested one is never touched; a missing `"v"` goes in as its first key), and in each feature's `record.json`, `log.jsonl` and `metrics.json` only the generated fields are cleaned, with the same cleaner as every save (paths, secrets in run output): each file and log line is parsed (past a leading byte order mark, as the record reader reads it, the mark kept), and only the strings that change are swapped where they are written, and each file is checked clean before the move is marked done (a file that is not stops the move), so every other byte, a brief, own answers and comments with the full paths a person typed included, stays as it was (a `migrate` line goes in that feature's log). In the settings log the generated fields, each snapshot, and a change's `before` and `after` under a folder, path or check pointer are cleaned; a reason a person gave stays. A check command naming an absolute path (any but `/dev/`) or a secret moves to `local.json`, and invites move out of `playbook-roles.json`, in the same all-or-nothing replace. The move is all or nothing: it builds every new file first (each feature's files, `local.json`, the settings log entry, `playout.json` last), checks that each JSON file parses, then replaces them in order and puts every file back, removing any it created, on any error (the project then opens as it was, with `moveProblem`). A file whose bytes are no longer what the move wrote (saved by someone right after) is left as it is and named in `moveProblem`, and a file that changed after the move read it is not written at all: the move stops, puts back only what it wrote, and names it (`conflicts`). In a `.jsonl` log only the lines that parse are rewritten: a line that does not, such as a last line cut off by a crash, is kept as written and does not stop the move, and the `migrate` line goes on a line of its own after it. A second run changes no byte. Its settings log entry (`via: "migrate"`) holds a full snapshot, is not listed as a save and cannot be restored.

`folders` are the product's code folders, each with a label of its own (no two alike, no slash). A path is full, or `.` for the project folder itself. The same folder twice, or one folder inside another, is refused, except a folder inside the project folder, which is stored relative to it (section 9 of the format). A backlog read without a label names the primary by its label, and that label is accepted back by every backlog route and link, also when no folder is the project folder. An older project's `"repo": "<path>"` reads as one folder labeled with that folder's name, and is replaced by `folders` the first time folders are saved. Agents read every folder that is there and know each by its label; a build may change them and nothing else (`src/server/folders.js`). The build rules hold in each folder's repository (docs/BUILD-RULES.md).

`routing.<stage>` overrides `routing.default` field by field. `checks` are shell commands run in the first code folder that is there; each is optional. `checks.allow` lists further command prefixes a build agent may run (for example `["xcodebuild", "xcrun", "swift"]`). `checks.setup` (and `checks.folders.<label>.setup`) prepares a new build work tree, where git-ignored files such as `node_modules` are missing; it is never offered to agents (docs/BUILD-RULES.md, PL-092).

## 2. The record

`record.json` holds what agents produced and what people decided. Agent output is never edited in place; decisions are separate, so a stage can be re-read at any time.

```js
{ v: 1, id, title, created, updated,
  brief: { text, size },                       // size: 'feature' | 'improvement' | 'fix'
  stage: { ground, research, facts, decisions, layout, plan },   // validated stage outputs (shapes.js), each optional
  layoutFor?,                                  // short hash of slice 1's scenario ids and chosen options when the layout was drawn
  facts:   { [factId]: { answer, by, at, state } },              // state: 'confirmed' | 'asked' | 'assumed'
  choices: { [decisionId]: { option, by, at, note? } },   // note: a few words that travel with a proposed option's choice; option '_own': the answer in own words (no note)
  own?:    { [decisionId]: { text, by, seat, at, estimate? } },   // an answer in the person's own words (at most 2000 characters);
                                                 // estimate: { for, cost, tradeoff, states, states_change, flags, needs_eng, by, at },
                                                 // counted only while `for` equals text. Shown everywhere as option '_own' of its decision,
                                                 // an id no proposed option can have; records saved with 'own' are read by upgradeOwn.
                                                 // New words, also brought back by a restore, drop the estimate, an engineer's
                                                 // price and sign-offs made for the old ones. Line breaks stay in the record and
                                                 // backlog.json; spec.md, slice.feature and brief.md print the words on one line.
                                                 // The shape is written down once, at the top of record.js's own-words section
  slice:   { [decisionId]: 1 | 2 },            // absent = 1
  thin:    { [decisionId]: true },             // cut to the thin option in slice 1; the chosen option waits in slice 2
  prices:  { ["<decision>/<option>" | "<settled line>"]: { n, by, at, why } },   // an engineer's correction; a key without "/" is a scenario by convention's
  signoffs: [{ decision, option, flag, by, at }],
  exceptions: [{ by, at, why, over, slice }],   // each for the slice it was granted in (sliceExceptions)
  extra: { decisions: [], options: { [decisionId]: [] } },       // added later by versions
  comments: [Comment],
  handoff: null | { by, at, version, accepted: null | { by, at } },
  orders: { [orderId]: { state, question?, by?, changes? } },    // state: 'draft'|'waiting'|'ready'|'held'|'question'|'done'
                                                                 // by: who put it on hold (a person, or `agent` after a failed build)
                                                                 // changes: correction ids its next agent is told about; cleared when it is done
  corrections: [Correction],                   // lines of work orders changed after hand-off; the agent's plan is kept as written
  reports: { [reportId]: { state: 'corrected'|'opened'|'rejected', by, at, correction?, comment?, why?, unmatched?, kept?, report } },
                                               // the answer to a report from the repository, with a copy of the report
  runs: [RunEntry],
  verdicts?: { at, trigger: 'build'|'outside'|'person', agent: 'ran'|'off'|'failed', checks: { passed, failed, ran } | null,
               list: [{ id, v: 'met'|'missed'|'unknown', why, then, evidence: [{ kind: 'test'|'code'|'screen', where, note?,
                        screen?, target?, state?, shot?, file? }] }],
               rounds: [{ n, at, by, scenarios, orders, ok, summary }], stopped?: 'rounds'|'allowance'|'off'|'outside' },
             // the last review's verdict for every scenario of slice 1 (core/verdicts.js reads it). Out of date once a build,
             // a fix round or an outside "done" comes after `at`, or once the scenario's Then changes
  verdictCalls?: { [scenarioId]: { call: 'accept'|'met'|'missed', by, seat, at, why?, then?, review? } }
             // a person's call: an accept (with why) holds while the Then is `then`; met or missed holds for the review `review`.
             // Only a person makes one; an agent seat is refused
  sliceSignoff?: { by, seat, at, review, followUp?: { date, by, at } }
             // a person signed off the built slice after walking through its scenarios beside their wireframes. Only once
             // the slice is finished; holds for the review `review` until a build comes after it. Only a person signs off.
             // followUp: the day (YYYY-MM-DD) to ask whether the slice worked
  pastSlices?: [{ n, version, signoff, built: [{ id, title, option }], estimate: { minutes, tokens } | null,
                  actual: { minutes, tokens } | null, started: { by, seat, at } }] }
             // slices before this one. A person starts the next round once the slice is signed off and slice 2 has work:
             // the slice is kept here with its estimate (frozen at hand-off) against the time and tokens it took, slice 2
             // becomes the slice (`slice` and `thin` empty), and the hand-off, plan, orders and verdicts go. Agents read
             // `built` with the ground facts (server/prompt.js). Runs before `started.at` belong to the earlier slice

Correction = { id: 'x<n>', field: 'title'|'goal'|'done'|'dont'|'stop'|'rule', order?, before, after, why, by, seat, at,
               from, to, report?, remember? }
             // from, to: spec versions. after '' removes the line (not a title or goal). 'rule' has no order: a stated
             // project rule, told to every order not yet built

Comment  = { id, on: { kind, ref }, kind, author, seat, text, at, replies: [{ author, seat, text, at }],
             versions: [Version], backing: { product: null|string, engineering: null|string },
             state: 'open'|'settled'|'withdrawn'|'moot', outcome?, closed?: { by, at }, pin?: Pin }
             // on.kind: 'part' | 'decision' | 'option' | 'fact' | 'scope' | 'order' | 'screen'
             // backing values: 'keep' or a version id
             // 'withdrawn': its author took it back before it had a version. 'moot': every step it was about left the
             // path, in the change whose log line lists it in `args.closed`; it stays closed if the step returns
Pin      = { x, y, label, target, state, part?, n? }   // on a wireframe, only on 'screen', 'part' and 'option'. x, y: 0 to 1
             // across and down `part` (the n-th with that id), or the whole drawing; target, state: the device it was
             // dropped on
           | { x, y, label, at: 'given'|'when'|'then'|'card'|'step', n? }   // on words or a card. 'given', 'when' and
             // 'step' are on 'decision', 'then' on 'option', 'card' on 'scope' or, by convention, 'decision'. x, y: 0 to 1
             // across and down it; n: 1 is the second place a Then is written when no screen draws it
Version  = { id, name, kind: 'new-option'|'other-option'|'cut', decision, option?, pick?, slice?, why, author }
RunEntry = { stage, at, ok, provider, model, effort, ms, usage: { input, output, cache_read, cache_write, reasoning, total },
             cost_usd, tries, errors: [string], note?, lookup?: 'web'|'recall', lookup_why? }
             // lookup: on `research` and `ask` runs, how the call looked things up; `lookup_why`, with 'recall' only,
             // why a project that asked for the web did not get it. Entries written before this was recorded have neither
```

Every operation appends to `log.jsonl`: `{ at, by, seat, op, args, before? }`. Seats: `product`, `engineering`, `lead`, `owner`, `agent`. An operation that takes a hand-off back (`stage` or `settle`, when it changes the spec version of a handed-off slice) also has `args.took_back: { version }`, the spec version that had been handed off.

## 3. `src/core/record.js` (pure functions; each returns a new record and never mutates)

```js
newRecord({ id, title, brief, size, at, by, seat })      // → { record, log }
applyStage(record, stageName, output, who?, from?)   // stores output; clears choices that no longer refer to anything.
                                                 // from: the record the agent was given (default: record); a layout notes its choices
confirmFact(record, factId, answerId, who)       // who = { by, seat }
askFact(record, factId, answerId, who)           // an answer that needs engineering
choose(record, decisionId, optionId, who, note?, seen?, noteWas?)   // note: '' removes it; seen: the option chosen when the note
                                                 // was begun, noteWas: this option's note then. Either changed since is refused,
                                                 // so a note never replaces a choice or note unseen. No note on '_own'
writeOwn(record, decisionId, text, was, who, seen?)   // answers in own words and chooses it; was: the words the person started
                                                 // from ('' for none), seen: the option chosen then ('' for none). Refused when
                                                 // someone saved other words or chose another option meanwhile. Product seat only
clearOwn(record, decisionId, who, was?)          // removes it; when it was the choice, the decision is open again; was: the words
                                                 // the person saw: other words saved since are refused
noteChoice(record, decisionId, note, who, option?, was?)   // option: the one the note was written for, was: the note it started
                                                 // from; refused when another option is chosen or the note changed since
estimateOwn(record, decisionId, estimate, who)   // an agent's estimate of the words in estimate.for; unestimated(record) lists the rest
addDeeperEstimate(record, estimate, who)         // an agent's estimate of slice 1 for estimate.agents agents, read from the code; kept in deeperEstimates with its slice
setVisual(record, output, who) · reviewVisual(record, option, 'accepted'|'rejected'|'clear', who)   // visual directions for a new or early app (visualEligible); approvedVisual is the one accepted, whose tokens renderSpec, renderBrief and the build prompt carry
setSlice(record, decisionId, 1 | 2, who)         // dependents follow their parent to slice 2; refused when that would move a
                                                 // `must` decision (mustStay(record, id) says why; a cut version is held to it too)
setThin(record, decisionId, boolean, who)
reprice(record, decisionId, optionId, n, why, who)        // engineering seat only; (record, settledLineId, null, n, why, who) prices a scenario by convention
signOff(record, decisionId, optionId, flag, who)          // engineering seat only
grantException(record, why, who, project?)
comment / reply / addVersion / back / settle     // see section 2; settle applies the backed version
withdraw(record, commentId, who)                 // the author only, and only while the comment has no version
versionTarget(record, comment, decisionId?)      // { decision } a version on it would change, or { why } there can be none:
                                                 // a comment on a line settled by convention is answered and kept, no more
handOff(record, who, project?) / accept(record, who)
setOrderState(record, orderId, state, who, question?)

// derived (never stored)
effects(record)                                  // every effect of confirmed answers and chosen options
shippedLayout(record, project)                   // the layout with only the poses of the feature's own devices: what the
                                                 // spec, work orders, screenshots and every agent read. A left-out device's
                                                 // drawings stay in the record and come back when it is switched on again
path(record)                                     // decisions that apply, in order, after needs / adds / drops
given(record, decision)                          // the Given after `given` effects
optionView(record, decision, option)             // { cost, ruledOut: null | why, needsSignoff: [flags], chosen, proposed }
totals(record, project)                          // { slice1, slice2, allowance, unit, over, settled }  slice1 includes `settled`, the cost of the scenarios by convention
fitCut(record, project)                          // the smallest set of cuts that fits: [{ decision, action: 'thin' | 'later', saves }], or { stuck: true }
scenarios(record, slice)                         // decided scenarios: { id, kind, title, given, when, then, option, cost, states, screen, flags }
                                                 // then the scenarios by convention (slice 1 only): settled lines that carry a `then`,
                                                 // as { id, kind: 'settled', title: text, given, when, then, source, cost, screen, states: [], flags: [] }
assumptions(record)                              // every `assumed` footing the slice relies on
readyCheck(record, project)                      // [{ id, label, pass, detail }]
exceptionFor(record, over)                       // the exception that allows the current slice to be `over` its allowance, or undefined
specVersion(record)                              // short hash of what slice 1 decided
templateMissing(project)                         // why there is no spec template to write with, or null
```
A stage output takes a hand-off back only when it changes the spec version. A new plan alone keeps the hand-off and the acceptance, and its orders start as hand-off leaves them (the first ones `ready` once accepted or released); without a hand-off they are `draft`.
A hold set with `setOrderState` stays until `setOrderState` replaces it: hand-off, acceptance, other orders and a changed spec leave it, and only a new plan drops it. An order that is `held` without `by` only waits behind a question, and is released with it. A question on an order that product and engineering settled travels with that order alone: its rendered order lists the question, every reply and the outcome under "Answered" (`orderAnswers` in `render.js`), so the exported file and a Playout builder's prompt carry it, and the copied hand-off text says it in "Where it stands".

Rules that live here: a fact must be confirmed before any decision can be chosen; a ruled-out option cannot be chosen; a change to a decision that is handed off, settled, or has an open comment goes through a version both seats back; agents cannot back; nothing is handed off while the spec template is missing (`handOff` refuses with `templateMissing`'s sentence; it is not a line of the ready check).

`fitCut` never cuts a scenario by convention, and never moves a `must: true` decision to slice 2. `fitCut`: while slice 1 is over the allowance, (1) take the chosen option whose switch to its thin option saves the most, where `builds_on` allows it; (2) when no switch is left, move the last `must: false` decision on the path to slice 2 together with the decisions that need it; (3) if still over, `{ stuck: true }`.

`readyCheck` lines: facts confirmed · nothing left open · fits the allowance (or an exception) · sign-offs given · required states filled · every Then present · layouts cover every scenario and every state, and were drawn for the slice's present choices (a record without `layoutFor` counts as current) · footing stated · assumptions listed · no open comment on the current slice.

## 4. Other core modules

```js
// validate.js
validate(shape, value)                 // → { ok, errors: [{ path, msg }] }
checkStage(stageName, output, ctx)     // semantic checks → [{ path, msg }]; ctx = { record, project, catalog }
stageShape(stageName)                  // the shape a reply has to have: shapes.js, and for `setup` also
                                       // `template?: { path, why, text }`. BUILT_IN_TEMPLATES, TEMPLATE_PATH
// describe.js
describe(shape)                        // compact text of a shape for a prompt
// render.js
renderSpec(record, project)            // Markdown, in the project's template: 'gwt' | 'ears' | 'story' | 'checklist' | a custom template, whose text is project.templateText
renderFeature(record, project)         // .feature text
renderOrder(record, project, orderId, { forAgent, drawn })   // Markdown with front matter: what to build and what to leave, not how.
                                       // Words a person wrote (answers in own words, notes) print literally in every Markdown
                                       // output: escaped with backslashes (`literal`), or as written inside a code fence
                                       // Estimates, waits, files, assumed conventions and components nobody chose stay in
                                       // Playout. forAgent (a Playout build) leaves out the project rules, the drawing file
                                       // names and the report block, which the build prompt gives once. drawn (the picture
                                       // files the export has) links only those; a drawing without one says it did not render.
                                       // An export writes the orders after the pictures, and the copied hand-off passes them too
                                       // extensions' orderSections get opts.lean = true and print only what an agent needs
renderSpec ends with "## Changes" when there are corrections: version, from, day, order, the change, who, the report
renderBacklog(record, project)         // object for backlog.json
renderBrief(record, project)           // agent brief
printsObjects(template)                // why its spec would hold "[object Object]", naming lists and fields, or null
LIST_FIELDS                            // the fields of an item of each list a template can repeat
// record.js
planOrders(record)                     // the plan's orders with corrections applied; read orders through this, never stage.plan.orders
// reports.js
parseReport(text, name)                // a report file, "key: value" lines → { id, order, spec?, line, happened, fix?, by?, feature? } or { error }
locate(record, report)                 // the line it means → { field, text, how: 'correct'|'decision'|'drawing', ... } or null
correctLine(record, { order, field, before, after, why, report?, remember? }, who)   // engineering or lead; a new version,
                                       // only that order reopens (a 'rule' reopens none); logged as op 'correct'
openReport(record, report, who)        // a scenario line → comment on its decision; a drawing line → comment on its part or screen
rejectReport(record, report, why, who, { keep? }) // keeps the line; anyone but the agent. A report whose line is not
                                       // found, or that cannot be read, is dismissed or kept (unmatched, kept?) and stays
                                       // shown with its reason; it is never re-pointed
versions(record)  asOf(record, correctionId)   // the change list, and the record as it was before a correction
// plan.js
schedule(orders, { inflight })         // → { waves: [[orderId]], rows: [{ id, start, end, lane }], days }
// wire.js
renderScreen(screen, { catalog })      // → HTML string for one region (body, panes, sheet, alert), parts carry data-part
renderFrame(targetId, stateId, screen, opts)   // → HTML string: the screen inside its device frame
```

Semantic checks (`checkStage`), at least: ids unique (decision ids and settled ids share one list); `proposed` exists; exactly one `thin` option per decision; `builds_on`, `needs` and effect targets exist; a `screen` decision's options all have `wire`; wires use only catalog nodes and valid fields; pane widths add up to 1; a screen has `body` or `panes`, or `over` with a `sheet` or an `alert`; `drawn_in` names a state the project ships to; every required state has a fill on every option; a settled line with a `then` also has `given`, `when`, `cost` and `screen`; a `dialog` names in `from` a part drawn on its screen; layout: the fixture has `today`; `same_as` names a drawn state of the same screen; `over` names a screen of the layout; the `from` of a dialog over another screen is drawn there in every state that shows it; every scenario is on a screen, every state is drawn or `same_as` a drawn one, every part id used is listed once in `parts`, every listed part is used; plan: every scenario has exactly one order or a note, `waits` exist and have no cycle, every layout screen and part is covered, no `done` line says how to build (a source path or source file, a file a builder edits such as fixture.json, a call, "in code", an attribute such as @AppStorage, a storage API such as SwiftData or local storage, a type such as NavigationSplitView: project rules reach the builder under "Project rules"; a file the user sees, such as habits.json, is fine).

## 5. Server modules

```js
// runner/index.js
detectProviders()  runAgent({ provider, model, effort, system, prompt, cwd, tools, addDirs, commands, timeoutMs, signal, onEvent })
                   // tools: 'none' | 'read' | 'write' | 'web'. 'web' enables provider web tools without local file or shell tools
                   // commands: the project's own command prefixes a 'write' run may execute (its check commands, and `checks.allow`)
// store.js
listProjects()  addProject(dir, settings)  readProject(dir)  writeProjectFile(dir, name, text)
                   // addProject keeps what is there, and says which happened in `outcome`: 'created' or 'opened an
                   // existing project' (its playout.json stood, so the name, kit and targets asked for were not used)
                   // readProject puts the text of a team's own template in settings.templateText (also what GET /api/projects/:p
                   // returns); writeProjectFile never saves that field. `name` is a project file or "templates/<name>.md"
templateFile(dir, name)  listTemplates(dir)   // the file a playbook.template names, or null; ["templates/<name>.md"]
listFeatures(dir)  readRecord(dir, id)  saveRecord(dir, record, logEntry)  featureDir(dir, id)
                   // saveRecord cleans the record and log entry (sanitizer) and refuses 409 when record.json changed since read
withProjectLock(dir, fn)   // runs fn holding .playout/.write.lock; saveRecord, addMetric, commitTransaction, commitSettings,
                           // commitKitTrial, appendKitDecision, recovery and logging an outside settings change take it
projectId(dir)  localDir(dir)  localFeatureDir(dir, id)   // $PLAYOUT_HOME/state/<project id>[/features/<id>]
historicalFile(dir, id, rel)   // a historical output to read: the $PLAYOUT_HOME copy, else the one left in the repository
// migrate.js: the version 2 move (section 1)
migrateProject(dir)  splitFolders(root, settings)  joinFolders(root, settings)  detachedFolders(root, settings)  portableText(text, pairs)
sanitizer(dir)     // value => copy with portable paths and no secrets: every canonical write uses it
// repository.js: the repository's own files by the repository format (docs/REPOSITORY-FORMAT.md)
readBacklog(dir, repo)  readItem(dir, repo, id)       // rows read by header, each with its decisions; revisions are SHA-256 of the bytes
setStatus(dir, repo, id, from, to)                    // one cell; refused unless it still holds `from`
                   // and `to` is a status the file uses: its declared list, or with none the set its rows use
                   // (Open, In progress, Needs decision; or Queued, In progress, Needs decision, Done,
                   // Installed, Deployed), never a mix. Needs decision only while an Open decision or inline
                   // question exists, and no other status while one does (reasons `unknown-status`,
                   // `no-question`, `open-question`). A Status line saying open in any case, or with no space,
                   // and anything named D-NN.md under decisions/ that is not a file count as open. A row whose
                   // work/<ID>/ folder is missing is refused (`missing-folder`), one with no item.md (`missing-item`). With no declaration the waiting
                   // status is Open when a row says Open and none says Queued, Queued otherwise, also after the
                   // last answer. An ID listed twice, a row with more or fewer cells than the header (a "|" in a
                   // title), an ID cell that does not link its own work folder, or a row with no title makes the
                   // whole BACKLOG.md read only; a status the backlog does not declare is shown as written. Without a Custom answers declaration an older
                   // "Choice: Other" with no Own answer is `unrecognized`, shown as written; "Choice: Other" with
                   // an Own answer reads as own words either way, and one with a Note: line is a problem (the
                   // backlog summary lists each decision's `problems`, as the item detail does). Own words keep
                   // each line break as written (CRLF or LF). A Note keeps any punctuation, an em dash included.
                   // A light item (`isLightItem`: only Source and Desired behavior) is not moved out of the waiting
                   // status until item.md has its full form (reason `light`), and no item leaves the waiting status
                   // without it (`missingForm` in backlog.js: the files and headings of its type, each with text;
                   // "No UI change" needs no wireframe), the refusal naming what is missing (`missing`).
                   // work/check.mjs counts every "Decision needed:" line as the server does ("?" is its own rule)
                   // and takes a light item only while it is Queued, or Open.
answerItemDecision(dir, repo, id, d, { base, choice, own, note, working })
                   // the D-NN file first (refused unless its revision is `base`: the first answer wins), then the item's
                   // Status cell when no Open decision is left: to the backlog's waiting status, or In progress with `working`
linkFeature(dir, featureId, { repo, item } | null, who, { base })   // record.link; one feature per item and one item per feature;
                   // a folder label taken from the folder's own name is written into playout.json first, so a copy keeps the link;
                   // a link to the primary when no folder is the project folder adds it as { label, path: "." } the same way;
                   // `base` is the record revision the client saw, compared under the lock
writeRevised(dir, file, base, text)                   // the precondition write every route above uses
// routes: GET /api/projects/:p/backlog[?repo=<label>], GET .../backlog/:id, POST .../backlog/:id/status { from, to },
// POST .../backlog/:id/decisions/:d { base, choice, own?, note?, working? }, PUT .../features/:f/link { repo, item },
// PUT .../features/:f/decisions/:d/link { base, decision: 'D-NN' | null } (linkDecision, PL-109: the choosing seat and
// requireLinkable's lock; an unlink is kept in record.unlinked; drafted decisions that ask an Open D-NN of the
// feature's item again are linked by saveRecord, store.js linkDrafted, which keeps links across a redraw by decision id),
// GET and POST .../tracking (PL-143: a .gitignore an earlier Playout wrote and nobody edited is `older` in the offer and
// in the project as `olderGitignore: { movedOut }` (movedOut: its rules leave answered reports and taken updates out of
// Git, core/project-files.js olderLeavesMovedOut; only then does the Backlog step say so), and consent replaces it; core/project-files.js projectGitignoreState tells it from
// a person's, which is kept, by the texts in core/project-gitignore-history.js). A refused write answers 409 with "This changed. Review the latest version.", the newer
// file in `current` and the unsaved answer in `draft`. The pure reader and patcher is src/core/backlog.js, which
// work/check.mjs uses too; the checker keeps columns it does not name, as the format asks.
// A malformed file is shown read only and every write to it is refused 409: a BACKLOG.md with a column named twice,
// conflict markers, a broken separator row, or an ID link whose text and folder name different items; a D-NN with
// Question, Options or Answer missing, repeated or out of order, an option letter used twice, or two Status: lines.
// A status write to a row whose cells do not line up with the header (a "|" in a title, a cell left out) is refused
// with reason `invalid`. A decision that says Open counts as open for Needs decision even when it is malformed, in
// the status move and in work/check.mjs. Anything under decisions/ that is not a file is listed as a problem. Answering keeps lines in ## Answer it does not know. An item.md's older inline "Decision needed: <question>"
// line comes back in `questions` as a read-only open question with no options, and keeps the status at Needs decision.
// Decide does not link to single D-NN files: per-decision links (REPOSITORY-FORMAT.md section 7) wait for the
// Decide-on-phone item, which is where a question born in a backlog item is shown and answered.
// backlog-builds.js (PL-054): the phone asks the Mac to build a ready backlog item, follows it and stops it.
// POST /api/projects/:p/backlog/:id/build { confirm: true, repo? }, GET /api/builds, GET /api/builds/:run,
// POST /api/builds/:run/stop { confirm: true }, GET /api/builds/refused. Every request carries the access key that
// sharing made, as the x-playout-key header (or ?key=), and names itself in x-playout-device; with sharing off there
// is no key and every request is refused. Each refusal (no key, no confirmation, a body field the route does not take
// such as a path or a work tree, unregistered project or folder, an item that is not ready, already building, at the
// limit) answers with `reason` and
// is added to $PLAYOUT_HOME/builds/refusals.jsonl with the time, the reason and the device, never the key. Ready is:
// the waiting status, no open or unreadable decision, no inline question, the full form with a Definition of done.
// A build moves the item to In progress, makes a branch playout/<id>-<time> in its own Git work tree under
// $PLAYOUT_HOME/builds/trees, and runs the project's build agent there through runAgent, so the agent reads the
// repository's CLAUDE.md or AGENTS.md. Besides git it may run the project's check commands and checks.allow, the same
// list a feature build gets (`commandsFor` in build.js). The folder's setup command (PL-092) runs in the work tree
// first; its note starts the build's note, and with none the note ends saying ignored files are missing. A setup that fails
// starts no agent: the builder reads "not started" and the note says the setup failed. Nothing is pushed. With a commit the item
// becomes the backlog's first finished status, and the folder's build and test commands run in the work tree: a phone
// build has no review, so when they pass (or none is set) the build reads `ready: true` (PL-096). Its work tree is
// recorded as a feature's is (work-trees.js recordSpace, keyed build:<run>), so GET /api/builds/:run/merge gives the
// owner the feature's spaceView (target, paths, instructions for another harness, edits since the build and checks)
// and anyone else with the key only `ready`, the target and the changed files, with "Merge it from Playout on the
// Mac."; POST /api/builds/:run/merge { confirm: true, seen? } is owner-only (403 otherwise, as the feature merge) and
// runs the same mergeSpace, PL-094 guard included. On both merge routes the owner at the Mac needs no key.
// PL-154: failing checks put the item back to waiting, not Done; with no build or test command the build reads
// `unchecked: true` and says "No checks ran" before Merge. GET/POST /api/builds/:run/discard (owner only) run the
// feature's discardView/discardSpace. The owner lists builds at the Mac without the key (GET /api/builds), and the
// project page shows them under their folder's Backlog with the Review's own Ready to merge block (backlog/merge.js
// phoneBuildBlock); one with no work tree record (before PL-096) reads `needsPerson` with its branch.
// A failure or a Stop kills the agent's process group and puts the item back to its waiting status with a note in the build; the branch and the work tree stay. At most MAX_RUNNING (2)
// builds run at once and one per item. Each build (state, note, branch, device, times) is kept in
// $PLAYOUT_HOME/builds/runs.json, so GET /api/builds still shows it after a restart. Closing the server stops running
// builds first; one still marked running at the next start was cut off by a crash: it is marked stopped with a note,
// and its item goes back to waiting if it is still In progress.
// work-trees.js (PL-047): every feature build works in its own Git work tree and branch, made with the same
// addWorkTree as backlog-builds.js under $PLAYOUT_HOME/builds/trees. The HTTP build and `playout build` call
// openSpace(ctx) before runBuild: the feature's work tree (kept in its local work-tree.json) is made from each
// repository's last commit on branch playout/<feature>-<time>, or reused, and openContext maps the project's folders
// to it from then on, so later builds, the checks, the review and its fix rounds all work there. The person's folder,
// branch, files and uncommitted changes are never touched. GET .../build/work-tree (owner) gives the work tree, its
// target and instructions for another harness; POST .../build/merge { confirm: true } (owner, only once verdictState
// is finished) commits what the fix rounds left, brings the target into the work tree (a conflict stays there and
// merges nothing), then moves the target forward (where it is checked out, the branch first and then the files by
// git's two-tree merge, which refuses rather than overwrite the person's changes, the branch going back if the files
// cannot follow and any file git wrote before it stopped put back from a copy made first, PL-343), and removes the
// work tree and its branch. The target is "merge_target" in playout.json, else the branch the folder was on when the build started.
// pipeline.js
rebuildOutputs(dir)   // every feature's generated outputs written again from its record (screens.json included); the
                      // drawings (out/wires/ and wires.key) are drawn again when missing or drawn from something else;
                      // wires.key names what they were drawn from and each picture's SHA-256 and own source hash
                      // (pictureKeys), so a clone (no key), a picture edited by hand or a missing one is drawn again and
                      // the record wins. Every drawing writes wires.key. An order links only the pictures it says are current
                      // and calls one that is there but older than the layout out of date (wirePictures). Where nothing can
                      // draw, a clone's tracked pictures stay as they are, with no key. Spec Kit's working commands and
                      // context are written again for a feature with canonical speckit files (`restoreSpecKit`).
                      // Returns the ids whose out/ bytes changed, so a deleted order or a spec edited by hand comes
                      // back. Adding a fresh clone calls it.
// Export keeps a manifest of the order files it wrote, by name and SHA-256, on this Mac
// ($PLAYOUT_HOME/state/<project id>/features/<id>/out/generated.json). It removes from out/orders/ only a file in that
// manifest that the plan no longer has and that is still as written; a saved snapshot, a note, an order edited by
// hand, or a file a clone brought stays. An order file that cannot be written or removed does not stop the others or the
// manifest (PL-169): it is kept, by name and error code, in orders-out-of-date.json beside the manifest
// (ordersOutOfDate), the feature shows it, and a copy of that order carries the order instead of pointing at the file.
// The offered .gitignore ignores the rest of out/orders/ and keeps its *.md, and
// ignores hidden files (.DS_Store) at any depth, as the classifier does, keeping only its own .gitignore and .gitattributes.
// prompt.js
buildPrompt(stageName, { project, record, extra })     // → { system, prompt }
// stage.js
runStage(ctx, stageName)       // prompt → runAgent → parse → validate → repair → applyStage → save. Returns RunEntry.
                               // repair: edits to the reply first (SEARCH and REPLACE blocks on its compact JSON), then one full rewrite if errors remain;
                               // `routing.<stage>.repair: "full"` skips the edits. At most three calls.
                               // parse: a quote or a line break left unescaped inside a string is mended by the program, with no call.
                               // A first reply that fails its checks is kept as `replies/<step>.txt` under $PLAYOUT_HOME, the last one per step.
// pipeline.js
runPipeline(ctx, { from, to, auto })    // auto: confirm proposed answers, choose proposed options, apply fitCut
                                        // before any stage after decisions, answers in own words are estimated (stage 'estimate');
                                        // auto never chooses or writes one
// estimate.js
estimateOwnAnswers(ctx)                 // one `estimate` call per unestimated answer in own words, routed like `decisions`
estimateDeeper(ctx, agents)             // one `deeper` call that reads the code folders, routed like `plan`; server/sizing.js pairs it with its slice's actuals
createFeature(projectDir, { brief, title, id, size, targets, who })   // who = { by, seat }: logged as the creator; default Playout itself
                                                 // targets: the project targets the feature ships to, chosen with the brief
                                                 // (logged as `set-targets`); left out, it starts with every one
// build.js
runBuild(ctx, { orders, standIn, crew })   // work orders → agents with tools:'write' in the repository. mode: 'per-order' | 'waves' | 'single'; group: n takes n orders of the schedule in a row per call
                               // crew: { lead, at_once, builders: [{ provider, model?, effort?, use }] }. With builders the lead's one
                               // call says who builds each order, in every mode; a call is always one agent. core/build-steps.js
                               // makes the calls and steps (the build dialog shows the same): calls that wait on nothing in a
                               // step run side by side, up to at_once
                               // orders: ids to build, else every open one. One that waits for an order neither done nor named
                               // is refused before any agent starts (orderProblem(record, ids) says why)
                               // a build of every open order leaves held ones and what waits on them (`held`, also in `skipped`);
                               // a named order is built though it is held
                               // a call that reports an order not done stops the build. With standIn (an unattended attempt) a
                               // call whose work is sound is gone past instead: its listed checks all passed, or else the
                               // project's build and test commands pass when the program runs them itself (command.js).
                               // Its orders keep their state, are not in `built`, and are returned in `open: [{ orders, why }]`
// prompt.js
//   plan is given no drawings: each screen carries `shows`, the id and label of every part drawn on it in any state
//   build is given the flows to and from its orders' screens, its lean orders, the project rules once and how to
//   report a line that is wrong or cannot work. It is not given the spec
// reports.js
readReports(dir)  writeReport(dir, report)     // .playout/reports/*.md, newest first; README.md and files past the 500th
                                               // are skipped. A file over 64 KB, not a file, a link (never followed) or
                                               // with a name NAME does not read is listed as { id, error, skipped }. One
                                               // no feature claims (no feature of the project, no order of any plan) is
                                               // marked `nowhere`, with why. Skipped and nowhere reports are listed for
                                               // every feature, in the slice summary, and cannot be answered (400).
                                               // Written by hand or by `playout report`
rememberCorrection(dir, correction)            // adds the corrected line to .playout/AGENTS.md under "Learned from builds"
// updates.js (core/updates.js holds the rules)
readUpdates(dir)  writeUpdate(dir, fields)     // .playout/updates/*.md, oldest first: feature, order, spec, status, did, checks, folders, why, by
takeUpdates(dir, featureId)                    // takes new files into record.updates; changes only that order's state (done, question,
                                               // blocked → held). Twice, late or for another spec version: kept, changes nothing.
                                               // live.js runs it as soon as a file lands; a look every 15 seconds backs that up.
                                               // Undo: op undoUpdate(id)
registerUpdateHook(name, fn)                   // called after an update changed an order. http.js hooks an outside "done" to the
                                               // review below: one review after 20 quiet seconds, however many arrive
// live.js (section 11: live by default)
watchLive(helpers, { home })                   // one recursive watch per project's .playout folder and one on projects.json.
                                               // Waits for 250 ms of quiet, a second at most, then tells the open pages:
                                               // a feature's files → `record`, PROJECT.md, settings, AGENTS.md, reports →
                                               // `project`, the list of projects → `projects`. A record a Playout job or
                                               // operation wrote is told once, by the job. Started by the http package.
// handoff.js (core/handoff.js: itemState is the one place that says where an item stands for the copied text)
// review.js
runChecks(ctx, { trigger, send?, by? })
                               // build, test, screens commands; parts report; wires and compare sheets; the reviewing agent's
                               // verdict for every scenario (unless settings.review.agent is false), saved to the record.
                               // Then fix rounds: a missed scenario or a failed build or test check goes back to a builder
                               // (stage fix) and the review runs again, up to settings.review.rounds (0 to 3, default 2) and
                               // while agent time stays under the allowance. Trigger 'outside' runs no round. `send`: one
                               // round on those scenarios first, as a person asked, then one review. When ctx.signal aborts it
                               // starts nothing further, throws "the review was stopped" and leaves review.json as it was
                               // after a failed build the test and screenshot commands are not started (section 7)
                               // After a Playout build that built something, and after an outside "done", it starts on its
                               // own unless settings.review.after_build is false (http.js afterBuild)
// raster.js
htmlToPng(html, { width, height, out })     // headless Chrome from the command line
```
`ctx = { projectDir, featureId, project, record, routing, onEvent }`. `onEvent` gets `{ type, stage, text }`, and on some events the fields section 10 lists for `job` events (`orders`, `build`, `check`, `step`).

Stage prompt = `guidance/STEERING.md` + `guidance/stages/<stage>.md` (+ `guidance/wire.md` for stages that draw or read drawings: decisions, layout, draft, build, review) as the system text; the user text is the project files, the inputs the stage guide lists, and the output shape from `describe()`.

## 6. Command line

```
playout                                   start the web app on http://localhost:4747 and open it
playout serve [--port N] [--share]        --share listens on the network and prints a link with an access key
playout init <dir> [--name N] [--kit K] [--targets a/b,c/d]
playout projects
playout new <dir> --brief <file|text> [--title T] [--id ID]
playout run <dir> <feature> [--from S] [--to S] [--auto] [--config routing.json]
playout choose <dir> <feature> <decision> <option> [--note T]    choose a proposed option, as product
playout choose <dir> <feature> <decision> --own <text>           answer in own words, as product; run estimates it
                                                                 (--own=<text> when the words start with a dash)
playout choose <dir> <feature> <decision> --own-file <file>      the same, the words read from a file (a missing file is refused)
playout build <dir> <feature> [--order <id>]... [--config routing.json] [--all]   --order: only these; --all: a person's too
playout review <dir> <feature>
playout export <dir> <feature>
playout report <dir> --order <id> --line <text> --happened <text> [--fix T] [--feature F] [--spec V] [--by B]
                                          writes a report to .playout/reports/; needs no running Playout
playout update <dir> --order <id> --status done|question|blocked [--did T] [--checks T] [--folders L] [--why T] [--spec V] [--feature F] [--by B]
                                          how an order built outside Playout ended, to .playout/updates/; needs no running Playout
playout answer <dir> <ID> <D-NN> [--repo label]                              the decision as it is now, with its revision
playout answer <dir> <ID> <D-NN> <letter> --revision R [--note T] [--repo label] [--working]
playout answer <dir> <ID> <D-NN> --own <text> --revision R [--repo label] [--working]
playout answer <dir> <ID> <D-NN> --own-file <file> --revision R [--repo label] [--working]   the words read from a file
                                          a person's answer to work/<ID>/decisions/<D-NN>.md, from the revision the
                                          person read (refused with "This changed. Review the latest version." when the
                                          file is no longer that revision; without --revision, an open decision is
                                          refused and shown as it is now), then the item's status as the route does;
                                          needs no running Playout
playout attempt --scaffold <dir> --sample <dir> --out <dir> --config <file>     copy, init, run --auto, build, review; writes attempt.json
playout providers                         what is installed and signed in
```

## 7. The project's check commands

`checks.screens` is called as `<command> <path to screens.json>`. That file is under `$PLAYOUT_HOME` (it names where the pictures go on this Mac); the tracked `out/screens.json` is the same list without `out`:
```json
{ "out": "<$PLAYOUT_HOME>/state/<project id>/features/<id>/shots", "today": "2026-12-03",
  "states": [{ "target": "iphone", "state": "portrait" }],
  "screens": [{ "id": "today", "route": "/today" }] }
```
It writes `<out>/<screen>__<target>__<state>.png` and `<out>/shots.json` (`[{ screen, target, state, ok, file, ms, error? }]`).

A build call is handed the same command complete (`src/server/shots.js`): `<command> <path to out/screens-<order>.json>`, a file that lists only the screens of that call's orders, in every state, with `out` set to that feature's `build-shots/<order>` under `$PLAYOUT_HOME`. Both are named in full, and the agent is given that folder to write in. The agent runs it as written and looks at those pictures. They are kept apart from the review's `shots/`. An order without a screen, or a screenshot command that is not a plain command, gets no file.

A review runs `checks.build`, `checks.test` and `checks.screens` in that order. After a failed build the other two are not started, since they cannot pass without it. In `review.json` a check is `{ name, cmd, ok, code, ms, timed_out, output }`; one that was not started has `ok: null`, `ms: 0` and `not_run`, the reason, and counts as neither passed nor failed. The screenshot report then carries `not_run` too, and pictures of an earlier run are removed.

## 8. An attempt (the measuring loop)

```
<out>/
  attempt.json      { id, config, started, ended, ms, tokens, cost_usd, stages: [RunEntry], checks: [{ name, ok, ms, not_run? }], parts: { found, total }, shots: { ok, total },
                      build?: { built: [order id], open: [{ orders, why }], skipped: [order id], stopped: [order id], never: [order id] } }
                      // open: gone past, see runBuild. stopped: the orders the build stopped at. never: orders of the plan no call reached
  brief.md  app/  out/  shots/  compare/  metrics.json  review.json
  judges/<model>.json
```

## 9. Contract changes after the first guidance review (2026-12-03)

Four judges read the guidance before any run (`runs/guidance-0/`). These changes came out of it. Code written before them must be brought in line.

Shapes (`src/core/shapes.js`)
- `Tab`, `Sheet`, `Alert` and `Pane` take an optional `id`. `Sheet.detent` is optional.
- `Alert` is `{ id?, title, text?, style?: 'alert' | 'dialog', from?, actions: [{ label, role?: 'destructive' | 'cancel', id? }] }`. Actions were plain strings before. `from` is the id of the control a `dialog` was opened from; the checker asks a dialog for it.
- `row` takes `act` (the id of its lead or trail control), `selected` and `swipe`. `field` takes `error`.
- `Screen` takes `over`: a moment that is only a sheet or an alert names the screen beneath and has no `body`.
- A decision takes `drawn_in` (`"<target>/<state>"`): the state its wireframes are drawn in when that is not the primary state.
- A decisions `settled` line may carry `given`, `when`, `then`, `cost` and `screen`. That makes it a scenario by convention: required behavior nobody has to decide, but somebody has to build. It is drawn, priced, planned and built like a decided scenario, and it shows in the spec under its own heading with its source.
- A layout screen takes `setup`: what demo mode sets up for its route.
- `draft.versions[].option` is the full option shape.

What each stage is given (the guides list it; `prompt.js` must match)
- `ground`: adds `today`.
- `decisions`: `unit` carries the allowance; `signoff`; `wide`: the regular-width states the feature ships to, with their rules (empty when there are none).
- `layout`: adds the brief. `scenarios` includes the scenarios by convention. `settled` is the plain rules only.
- `plan`: adds the brief. `layout` comes without drawings.
- `build`: each screen comes with its `route` and `setup`. The system text includes `wire.md`.
- `review`: the system text includes `wire.md`, and the inputs start with the project's `PROJECT.md` and team `AGENTS.md`; so do `draft`'s.
- `setup`: adds `spec templates` (the built-in ids and the project's own files) and the text of the template in use when it is the project's own.
- `ask`: adds `unit` (with the allowance and its basis) and `decided` (when there is anything): confirmed facts, each decision on the path with its chosen option or "open" and, under it, every option with its present cost (n, lo to hi) and which is thin and which chosen, the scenarios settled by convention, and the layout's screen names and routes.

What the program adds, so the agent does not have to write it
- Each rendered work order lists its screens with their routes and states, and its parts with stable IDs. Builders link verification to those IDs using the app’s accessibility conventions, including roles and labels for native controls.
- The parts list of a layout includes ids that are not on nodes: nav items, tabs, sheets, alerts, alert actions, panes, and a row's `act`.

Drawing (`src/core/wire.js`)
- Nav items and tabs are drawn where the device puts them: on iPhone Duo, in the vertical bar on the trailing side (the `strip` region of the device kit).
- An `over` moment draws its sheet or alert on a drawing of the screen beneath when the caller can supply it, else on a blank screen. A sheet and an `alert` dim what is behind them; a `dialog` does not.
- An `alert` is drawn centered. A `dialog` is a small card placed with CSS anchor positioning from the first drawn part named in `from`: below it, else above, with an arrow; over it when it is a bar button; against the trailing side, level with it, when it moved to the vertical bar of iPhone Duo. Without that part, or without anchor positioning, the card sits centered, 40% down. `anchor-scope` on `.wf` keeps the names inside one screen.
- A destructive action is marked. A `selected` row is filled. `swipe` actions are listed in a small caption under the row, not drawn as revealed buttons. A field's `error` is drawn under it.

## 10. The web app

`src/server/http.js` serves the app and its API from one port (default 4747). No framework. The only packages are Grok Build's SDK and its peer, loaded only inside that harness's worker process. `src/web/` is static: plain ES modules, no build step.

Static paths
```
/                      src/web/index.html (the app; every unknown path that is not /api, /core, /kits or /files returns it)
/web/*                 src/web/*
/core/*                src/core/*        the browser imports record.js, validate.js, render.js, plan.js and wire.js as they are
/kits/*                kits/*            devices.js, devices.css, component kits, templates
```
The browser computes every derived value itself with `src/core/record.js` (path, totals, scenarios, ready check). The server never sends derived state.

Who is asking
- A request from this machine (loopback) is the owner. No sign-in.
- `playout serve --share` listens on every interface and prints a link with an access key. A visitor opens the link, gives a name and picks a seat (`product` or `engineering`), and gets a session cookie. Without the key the app's own static files still load (the four static paths above, which hold nothing of any project), so that a dead link shows the app's signed-out screen; `POST /api/join` checks the key it is sent; every other request, every other `/api` route and every project file included, is refused with 401. The owner can end sharing and remove a seat.
- A visitor is never told where a folder of this machine is. In every reply, event and text file sent to anyone but the owner, the full path of a project, a repository, Playout's own two folders and the home folder (`~`) is cut to the folder's name (`src/server/mask.js`); a provider's `path` is the file's name.
- Every operation is recorded with `{ by, seat }` from the session. The owner picks their own name and seat in the app, for the browser they pick it in: the first reply to a browser sets a `playout_owner` cookie, `POST /api/me` changes the seat kept for that cookie, and a browser (or a script that sends no cookie) that never chose sits as the operating system's user, seat `owner`. Windows of one browser profile share cookies, so they share a seat; a second browser or a private window can sit elsewhere. `lead` may act for either seat; the record still shows who it was. `owner` (PL-612) holds every seat's authority and decides alone: a pick is the choice at once, choosing a decision that open comments hold settles them in the owner's name (`closed.seat: "owner"`), backing backs for product and engineering together, and no rule waits for a second person. Only the person at this machine can sit in it; a shared link offers product and engineering.
- A chosen seat survives a restart. `$PLAYOUT_HOME/seats.json` holds `{ owner: { hash: { name, seat, seen } }, visitors: { hash: { id, name, seat, seen } } }`, written atomically, where `hash` is the SHA-256 of the browser's cookie: no cookie value and no access key is ever written. An entry not seen for 30 days is forgotten (`seen` is noted at most once a day). A visitor's seat counts only while the server shares: with `--share` again, their cookie lets them back in without the new key, until the owner removes them or ends sharing, which forgets them. A server started without `--share` leaves their entries waiting. Someone who opened the link and did not join is not kept.

API (JSON in and out; errors are `{ error: "one sentence" }` with a 4xx or 5xx status)
```
GET  /api/me                                  { name, seat, owner, share: { on, url? }, version, build, packages }
                                              build: an id of the app's files (src/web, src/core, kits) and version
POST /api/me                                  { name, seat }
POST /api/join                                { key, name, seat }                        a visitor's sign-in
GET  /api/providers                           detectProviders()
GET  /api/kits                                { devices: [{ id, name, states }], components: [{ id, name }], templates: [id] }

GET  /api/projects                            [{ id, dir, name, targets, kit, unit, features, updated }]
POST /api/projects                            { name, dir?, folders?, create?, kit?, targets? } → project   (playout init)   kit: null is no component kit
                                              folders: [{ label, path }] with full paths; Playout's files go in the first one.
                                              A list that cannot work is refused (400, with `index` and `field` of the row);
                                              `create` may be a list of the missing folder paths to make
                                              A `dir` that does not exist is refused (400, `missing: true` beside `error`);
                                              with `create: true` it is made, one level only, when its parent is there
                                              the reply adds outcome: 'created' | 'opened an existing project' (a folder with a
                                              playout.json, or a folderless project of that name: it stands as it was)
GET  /api/projects/:p                         { id, dir, name, settings, projectMd, teamMd, repoAgentsMd, hasRepo,
                                                folders: [{ label, path, dir, found, agentsMd }],
                                                templates: ["templates/<name>.md"], features: [{ id, title, size, step, updated }] }
PUT  /api/projects/:p/files/:name             { text } → project    name: PROJECT.md | AGENTS.md | playout.json  (playout.json is validated first)
                                              A new `allowance.n` needs a new `allowance.basis`, not starting with
                                              "The default." (400); so does a set-up proposal or apply that changes it
                                              A command setting that is not text is refused (400). A command the save
                                              adds or changes counts as trusted on this computer (PL-148)
POST /api/projects/:p/trust                   { commands: [text] } → { untrusted: [{ where, command }] }   owner only
                                              trusts those of the project's commands, as shown (PL-148)
GET  /api/projects/:p/files/templates/:name   { name: "templates/<name>.md", text }          owner only
PUT  /api/projects/:p/files/templates/:name   { text } → project   (it must fill, 400)       owner only
POST /api/projects/:p/setup                   { said, examples? } → { job }               the `setup` stage; its result is the proposal
POST /api/projects/:p/setup/apply             { changes } → project                       applies approved changes only, all or none
                                              The proposal: { reply, changes: [Change], refused, notes }
                                              Change = { file: PROJECT.md | AGENTS.md | playout.json, why, find?, replace }
                                                     | { file: "templates/<name>.md", why, before: text | null, after: text }
                                              A proposed template comes first in `changes`. `apply` takes the same
                                              objects (`why` may be left out); 409 when a template is no longer `before`

POST /api/projects/:p/features                { brief, title?, size?, targets? } → { record }   400 a target the project does not ship to
GET  /api/projects/:p/features/:f             { record, log: [last 200 entries], files: [review.json and metrics.json when there,
                                                then the names in out/ (out/builds.json is the build replies), shots/, compare/,
                                                from the feature folder and its $PLAYOUT_HOME copy, each once],
                                                jobs: [running jobs of this feature: RunningJob], problem? }
                                              problem: the project's spec template is missing, so the spec cannot be
                                              written and `handOff` is refused with this sentence
POST /api/projects/:p/features/:f/op          { op, args } → { record }                   one record.js operation; `who` comes from the session
POST /api/projects/:p/features/:f/run         { stage } | { from, to } | { auto: true } → { job }
                                              409 without `auto`: a `layout` or `plan` run (or a range that starts at one)
                                              while a fact is unconfirmed or a decision of slice 1 unchosen
POST /api/projects/:p/features/:f/estimate    {} → { job }                                 an agent estimates the answers in own words
                                              not yet estimated; 409 when there are none. Also started by itself after
                                              `writeOwn`, `choose` and `restore` when one is unestimated and no job runs
POST /api/projects/:p/features/:f/ask         { question } → { job }
POST /api/projects/:p/features/:f/draft       { comment, answer? } → { job }               409 when no version could be put on the
                                              comment (it is settled, or about a line settled by convention or no decision)
POST /api/projects/:p/features/:f/build       { orders? } → { job }                       400 unknown id; 409 an order waits for one neither done nor named
POST /api/projects/:p/features/:f/review      { send? } → { job }                     send: scenario ids to send back to a builder first
                                              Both 409 before anything runs while a project command is malformed (reason
                                              `bad-commands`, `problems`) or not trusted on this computer (reason
                                              `untrusted-commands`, `commands`: [{ where, command }], `project`, `action`):
                                              the app shows them and asks the owner to trust them (PL-148)
POST /api/projects/:p/features/:f/export      {} → { files }                               409 with `problem`'s sentence when there is a spec to write and no template
GET  /api/projects/:p/features/:f/reports     { reports: [report + { at, stale, outcome } | { id, error, skipped? }], versions }
POST /api/projects/:p/features/:f/reports/:id { action: 'correct', field, before, after, why, remember? } | { action: 'open' }
                                              | { action: 'reject', why } → { record, remembered? }
                                              403 remember from anyone but the owner; 404 no such report; 400 unreadable;
                                              409 refused (answered already, a seat that may not, the line is gone)
POST /api/projects/:p/features/:f/corrections { order?, field, before, after, why, remember? } → { record, remembered? }   with no report
POST /api/projects/:p/features/:f/handoff     { order, building? } | { scenario, later? } → { text, state?, problem? }   the Copy text;
                                              for the owner it writes out/ first and points at the files; only the order's
                                              own drawings that are not current are drawn, so other screens do not hold
                                              it up; a visitor gets the order inside the text
GET  /files/:p/:f/*                           a file of the feature (out/, shots/, compare/): the $PLAYOUT_HOME copy first, else the repository's

GET  /api/jobs/:id                            { id, kind, stage, state: 'running'|'done'|'failed'|'stopped', started, ended?, request?,
                                                events: [...], result?, error?, lookup?, lookup_why? }
                                              lookup, lookup_why: as in RunEntry, once a research or ask call of the job
                                              has settled how it looks things up; also on RunningJob
POST /api/jobs/:id/stop

GET  /api/share                               { on, url?, seats: [{ id, name, seat }] }      owner only
POST /api/share                               { on: false } | { remove: id } → the same      turn sharing off, or remove one visitor
GET  /api/events?project=:p&feature=:f        server-sent events
```
`op` is the name of a `record.js` operation (`confirmFact`, `choose`, `setSlice`, `comment`, `back`, `settle`, `handOff`, …) and `args` its arguments after the record, without `who`. The server adds `who` and, for `handOff` and `grantException`, the project settings. A person in the `lead` seat acts in the seat the operation needs, and the log line says `via: "lead"`; backing a version is the exception, since which seat backs is the point of it. A refused operation (wrong seat, ruled out, facts not confirmed) is a 409 with the reason. `reprice` takes `[decision, option, n, why]`, or `[settledLine, null, n, why]` for a scenario by convention. `choose` takes `[decision, option, note?, seen?, noteWas?]`, `writeOwn` `[decision, text, was?, seen?]`, `clearOwn` `[decision, was?]` and `noteChoice` `[decision, note, option?, was?]`. `POST /run` with `{ "stage" }` after the decisions has an agent estimate unestimated answers in own words first, as a run of several stages does. `{ "stage": "facts" }` (Decide's Find the facts) writes the exports again when it succeeds, as a run of several stages does, so the exported record and spec follow the saved Facts. A run that stopped in Facts is run again from Facts (Brief's Retry facts and the job strip's Run again): what came before it is saved, and earlier Facts stay readable until a Facts run succeeds.

Server-sent events
```
event: job       { id, kind, stage, state, type: 'status'|'text'|'tool'|'usage'|'check'|'agent-start'|'done', text?, entry?,
                   orders?, build?, check?, step?, runsOn?, request? }            entry is the RunEntry when a stage ends
                 RunningJob = { id, kind, stage, state: 'running', type: 'status', started, request?, runsOn?, events: [job events so far], lookup?, lookup_why? }
event: hello     { build }                      first on every connection: the build of the app this server serves
event: record    { feature, version, by }       somebody changed the record: fetch it again. Heard by the
                                                feature's streams and by the project's streams without a feature
event: project   { project, what: [kind] }      a project file changed on disk (PROJECT.md, playout.json, AGENTS.md,
                                                reports): every stream of the project hears it. kind: 'project'|'reports'
event: projects  {}                             the list of projects or a project's summary changed: heard by
                                                streams opened without a project (home)
event: presence  { people: [{ name, seat, feature? }] }          who else is here: every other browser once, under the
                                                                 seat it holds now; the one being told is not listed
```
A `text` event never carries the lines of an edit (`<<<<<<< SEARCH`, `=======`, `>>>>>>> REPLACE`) or what stands between them.
One job per feature runs at a time; a second request gets a 409 naming the running one. Jobs live in memory; their RunEntry is in the record.

A job's `kind` is `run`, `ask`, `draft`, `build`, `review` or `setup`. `stage` is a plain stage name: a record stage, `export` (the end of a pipeline run, which writes the files and draws the screens), `build` or `fix`, `review`, `ask`, `draft` or `setup`. Beside it, an event may say:
- `orders: [id]` on every event of a build or fix call: the work orders of that call. Calls run side by side.
- `build: { steps: [[id]], left: [id] }` once, before a build's first call: the orders of each step, in the order the steps run, and the orders the build leaves.
- `check: { name: 'build'|'test'|'screens', state: 'running'|'passed'|'failed'|'not_run', command, ms?, why? }` on a `check` event: one check of a review. `stage` stays `review`.
- `step: 'compare' | 'reviewer'` on a review's events: it is holding the build against the wireframes, or the reviewing agent is at work.
- `round: { n, by, scenarios }` on the status event that starts a fix round of a review: the round's number, who sent it (`playout` for an automatic one), and the scenarios it works on.
- `runsOn: { provider, model?, effort? }` on an `agent-start` event: the job has just started this agent. Every agent a job starts says so, and the job keeps the last one as its own `runsOn`, so Agent activity names the agent that runs, never one guessed from the routing, and none before the job has started one.

A reload loses nothing: the feature reply lists the feature's running jobs, and a client that connects to the event stream is told, before anything live, every running job the stream would hear, as a `job` event carrying a `RunningJob`. `request` is what the job was asked to do, on the job and on each live event: `{ stage }` or `{ from?, to?, auto? }` for a `run`, `{ stage: 'build', orders? }` for a build, `{ stage: 'review', trigger?: 'build'|'outside', send? }` for a review, and `{ stage }` alone for the rest. A client takes a job with `events` as the whole story and rebuilds it from them. A job keeps its last 500 events, and never drops one that carries a RunEntry, a `build` or a `check`.

Never served: anything outside the four static roots and a feature's own folder. A path with `..` is refused.

## 11. Live by default

The standard: whatever changes what an open Playout page shows appears on that page by itself. Nobody reloads and nobody presses a button to see it. That holds for a change made in this browser, by another person on a shared Playout, by an outside agent (`playout update`, `playout report`), by the command line in another process (`new`, `run`, `build`, `review`, `export`, `init`) and by a file edited on disk, as the /playout skill does. Every new screen follows it.

How a change gets to the page
- The server tells. A Playout job or operation sends its own events. Every other write is seen by the project watcher (`src/server/live.js`), which works out what changed and sends `record`, `project` or `projects` (section 10). A job's own record writes are told when it ends; a `record.json` or `log.jsonl` whose revision is not one this process wrote (`ownRevision` in `store.js`) is an outside edit and is told at once, job or not. Only bytes this process wrote count: a log it appends to after outside bytes stays outside until the watcher has seen it (`seenOutside`). The watcher also covers each code folder's `BACKLOG.md` and everything under its `work/`, and sends `backlog` with `{ project, repo, items }` (the backlog routes send it for their own writes). The web client subscribes to `backlog` (`src/web/js/api.js`), reads that folder's backlog into `state.backlogs[<label>]` (`actions.refreshBacklog`, `GET /api/projects/:p/backlog`), refreshes through the same path as `project` (`liveRefresh` in `state.js`), plus the open feature, and dispatches `playout:backlog` for any view that shows the backlog. A change of `playout.json` or `local.json` makes the watcher read the folders again, so a code folder attached while the server runs is watched from then on (and a detached one no longer is). The project page shows `moveProblem` and each `absent` folder in its notice, before anything else. Outside updates under `.playout/updates/` are taken in as soon as they land, so an outside "done" shows on the page at once and starts the review 20 quiet seconds later; the review's job and then its verdicts show as they come.
- The page asks again. On `record` the open feature or project is fetched again; on `project` the project, and the reports when they changed; on `projects` the list on home. A reply equal to the one on screen changes nothing.
- Idle costs next to nothing: one open event stream per page, and file watches that wake only when a file changes. A folder that could not be watched is tried again once a minute.

Never in the way (`src/web/js/live.js`)
- A change is applied at once unless the person is in the middle of something: composing a word with an input method, pressing, selecting text, or with a dialog or popover open. Then it waits, and applies by itself as soon as they stop. A focused field with text typed in it does not hold a change back: the page refreshes underneath and the field keeps its focus, caret and words (`keepPlace` in `live.js`). The field drawn again is found by its id, or by its place and the same name, placeholder, label and `data-k`; a field with none of these is never taken for another. A field typed in and then left (a surface's Title after tabbing to Value) gets its words back the same way when it is drawn again; a field drawn again with exactly the person's words holds them by itself, so a later change to the record shows as it is, and so does a field the view keeps and sets itself while the person is elsewhere (a settings field, `reflect` in `settings/parts.js`). If the refresh removes the field, its words are shown in a toast with Copy that stays, beside later toasts, until Dismiss is pressed; the words of several fields gather in it. On a phone, where toasts sit under the top bar, the page moves down under it while it shows, so it hides nothing. Words are taken as sent, and not put back or kept, only when the refresh put them on the page as words of their own (more often than before: "Yes" is not in "Yesterday", nor "Mon" in "Monday") or into another field, so a field sent with Enter and drawn empty stays empty. Every repaint goes through `keepPlace`, the person's own saves and job updates too, and while an input method is composing a word in a field on the page it waits for the word to be finished; the repaints that waited then land as one, each worked out from the state as it is then (a job update builds on the one before it). A field just focused is taken as composing nothing, so a word whose field was removed mid-way holds nothing back. A view that keeps its own scroll, such as the decision canvas, uses `keepWords` for the focus, caret and words alone. After a second of waiting for composing or a selection, a short note says when it will show ("New changes show when you finish the word.", or "when you clear the selection."). An open dialog or popover gets no note, since it would sit over it; the change lands as soon as it closes, or behind it 1.5 seconds after it was heard, so an outside edit shows within two seconds. The open feature is read again at once (`liveRefresh` in `state.js`) and only its reply waits, counted from when the event came (`whenCalm(key, fn, since)`), so the read in between does not add a second wait. A record that cannot be read (conflict markers, invalid JSON) is said in a note that stays until it reads again (`problemNote` in `live.js`), with what is on screen and every draft kept. A choice the server refused stays with its decision, with "Choose again" and "Dismiss", until one is used. The words in the field being typed in, an open dialog or popover, scroll and selection are never taken away.
- A repaint keeps the scroll of every pane, focus and the caret. Rows that are new or changed land with the spring; a short note says "Updated by" and who, when another person or agent made the change.
- Yellow is not used for any of this. The notes are black on white, at the top, and never take a click.

When Playout stops and starts again
- While Playout is not running nothing can show; after a few seconds the page says so, and keeps trying every few seconds. Nothing is lost: everything that changed while it was down is on disk.
- When it answers again the page catches up by itself: it fetches the person, the agents, and the project or feature on screen again. A page that could not load at all opens by itself once Playout runs.
- If the server now serves a newer build of the app (`hello` or `/api/me` with another `build`), the page loads the new app when nothing would be lost: no typed text on the page and no dialog open. It comes back to the same address and scroll, and says "Playout was updated."

What still needs a step
- Installing or signing in to an agent tool: Playout looks for agent tools once when it starts, so a restart is needed. The page catches up by itself after that.
- A command-line run's progress lines are not streamed to the page; its saved results show as they land.
- Taking up a newer build reloads the page, so state only the page holds, such as the decision that was selected, starts fresh. The address and scroll are kept.
