# Backlog API: read and answer every project's backlog

This is how the phone app and agents read and answer the backlogs of the projects registered in Playout on the Mac. It covers listing projects, reading one backlog, reading one item in full, answering a decision, moving a status, and hearing changes live.

The files and their rules are defined in [REPOSITORY-FORMAT.md](REPOSITORY-FORMAT.md) (the contract). Where this page and the contract disagree, the contract wins. This page only says how to reach those files through the Mac's Playout server.

Everything is JSON over HTTP. An error is `{ "error": "<one sentence>" }` with a status code, plus fields named below when there is more to act on. Playout never commits anything to Git.

## 1. Reaching the server

The Mac runs `playout serve` (port 4747 unless `--port` says otherwise).

**On the Mac itself** (an agent in a terminal): call `http://localhost:<port>`. No key is needed. Use `localhost` or `127.0.0.1` in the address; any other host name is refused.

**From another device** (the phone, an agent elsewhere): the Mac must run `playout serve --share`. It prints a link such as `http://192.168.1.20:4747/?key=AbC...`. The `key` in that link is the access key. Then:

1. Join once with the key, a name and a seat (`product` or `engineering`):

   ```
   POST /api/join
   { "key": "AbC...", "name": "Mira", "seat": "product" }
   ```

   The reply sets a cookie `playout_session=...`. Keep it. (The body describes you: `name`, `seat`, `owner: false`.)

2. Send that cookie on every request: `Cookie: playout_session=...`.

Without the cookie, with a wrong key, or with a made-up cookie, every request below answers **401** and nothing is read or written. The key alone (without joining) is not enough either. When the owner removes a seat or stops sharing, the key changes and old cookies stop working: join again with the new link.

A request with an `Origin` header must come from the server's own address. Native apps and command-line tools send none, which is fine.

Example with curl from another device:

```sh
curl -s -c jar -H 'content-type: application/json' \
  -d '{"key":"AbC...","name":"Agent","seat":"engineering"}' http://192.168.1.20:4747/api/join
curl -s -b jar http://192.168.1.20:4747/api/backlogs
```

## 2. List every project and its backlogs

```
GET /api/backlogs
```

```json
{ "projects": [
  { "id": "shapeshiftr2-1a2b3c4d", "name": "ShapeShiftr 2", "problems": [],
    "backlogs": [
      { "repo": "ShapeShiftr2", "revision": "<sha256 of BACKLOG.md>", "readOnly": false, "problems": [],
        "counts": { "items": 50, "statuses": { "Queued": 30, "Needs decision": 5, "Done": 15 }, "openDecisions": 9, "warnings": 0 } }
    ] }
] }
```

- `id` is the project id used in every other route (`:p` below).
- A project can have several code folders (contract section 9). Each folder that has a `BACKLOG.md` is one entry in `backlogs`, named by its folder label `repo`. A project with no backlog has an empty list.
- `counts.statuses` uses the statuses exactly as the file writes them. `openDecisions` counts decision files that are Open. `warnings` counts every problem found in the file, its rows and its decisions.
- A project or backlog that cannot be read is listed with its reason in `problems`. The list never fails because of one project.

## 3. One backlog's items

```
GET /api/projects/:p/backlog            the project's primary backlog
GET /api/projects/:p/backlog?repo=api   the backlog of the code folder labeled "api"
```

```json
{ "repo": "ShapeShiftr2", "revision": "<sha256>", "readOnly": false, "conflict": false, "problems": [],
  "columns": ["ID", "Title", "Type", "Status"],
  "statuses": ["Queued", "In progress", "Needs decision", "Done", "Installed", "Deployed"],
  "waiting": "Queued", "finished": ["Done", "Installed", "Deployed"],
  "declarations": { "statuses": ["Queued", "In progress", "..."], "finished": ["Done", "Installed", "Deployed"], "customAnswers": true },
  "rows": [
    { "id": "SS-040", "title": "Coach charts", "type": "Enhancement", "status": "Needs decision", "role": "needs-decision",
      "summary": "Coaches see a chart of each client's week.",
      "extra": {}, "folder": true, "feature": null, "problems": [], "readOnly": false, "questions": [],
      "decisions": [ { "id": "D-01", "name": "D-01.md", "title": "Which chart first", "status": "Open", "open": true, "outcome": "open", "problems": [] } ] }
  ] }
```

- `rows` are in the file's order, which is the priority order (contract section 2).
- `area` is the Area cell when the table has an Area column; otherwise the field is left out (as in this example).
- `summary` is one line taken only from the item's description section (Desired behavior, or Intent for a UI refactor): its first line of prose, skipping `Depends on:` and `Decision needed:` lines and code; else the name of its first Scenario; else null. It never comes from another section.
- `statuses`, `waiting` and `finished` come from the file's "How this works" declarations (contract section 4). Show a status you do not know as written.
- `declarations.customAnswers` is true when the backlog takes answers in a person's own words (contract section 3.1).
- `problems` on a row is a warning about that item: `work/SS-050/ is missing`, `work/SS-051/item.md is missing`, a malformed cell, an undeclared status. The rest of the list still loads.
- `readOnly: true` on a row means that item is a conflict (contract section 6): its folder is missing, its `item.md` is missing, or its `item.md` has Git conflict markers (said in its `problems`), or the whole file is read only. Its status cannot change and its decisions cannot be answered. The other rows stay writable.
- `readOnly: true` on the backlog means the file cannot be changed safely (conflict markers, a row of the wrong shape, an ID listed twice). Every write to it is refused until a person fixes the file. `problems` says why.
- A decision's `outcome` is `open`, `option`, `own`, `unrecognized` or `invalid`. An invalid one has its reasons in `problems`. `open` is true while its Status says Open, in any spelling, even when the file is malformed.
- `feature` is the id of the Playout feature linked to the item (contract section 7), or null. `extra` holds the cells of columns the contract does not name, kept as written.
- `questions` are older inline `Decision needed:` lines. They are read only, with no options (contract section 3.2).

## 4. One item in full

```
GET /api/projects/:p/backlog/:id[?repo=label]
```

```json
{ "repo": "ShapeShiftr2", "id": "SS-040", "title": "Coach charts", "type": "Enhancement", "status": "Needs decision",
  "area": "Coach", "summary": "Coaches see a chart of each client's week.",
  "description": "markdown of Desired behavior (or Intent, or Source)",
  "current": "markdown of Current behavior, or null",
  "experience": "markdown of Desired user experience and UI, or null",
  "done": "markdown of Definition of done, or null",
  "sections": [ { "heading": "Desired behavior", "text": "..." } ],
  "item": { "text": "the whole item.md", "revision": "<sha256>" },
  "files": { "wireframe": "wireframe.html", "current": null, "images": ["shots/home.png"] },
  "decisions": [ Decision ],
  "questions": [], "problems": [], "readOnly": false }
```

`sections` holds every `## ` section of `item.md` in order, extra ones included. `item` is null when `item.md` is missing, and `problems` then says so. `readOnly` is as on the item's row above.

`Decision`:

```json
{ "id": "D-01", "name": "D-01.md", "title": "Which chart first", "status": "Open", "open": true,
  "question": "markdown",
  "options": [ { "letter": "A", "text": "Weekly. One chart a week." }, { "letter": "B", "text": "Monthly" } ],
  "recommendation": "A", "recommendationWhy": "Coaches plan by week.",
  "answer": { "choice": null, "own": null, "decided": null, "note": null, "unknown": [] },
  "outcome": "open", "problems": [],
  "revision": "<sha256 of the decision file>", "text": "the whole file" }
```

- An option's `text` is the whole line after the letter, with or without a period (contract section 3).
- `recommendation` is a letter, `none`, or null when the file has none. `recommendationWhy` is the reason written after it (`Recommendation: A. <why>`), or null when the line gives none.
- A decided file has `answer.choice` (a letter, or `Other` for own words), `answer.own` (the person's own words exactly as stored, line breaks kept), `answer.decided` (`YYYY-MM-DD`) and `answer.note`.
- Keep `revision`. An answer must send it back.
- `authority` says who answers it (contract section 8): `backlog` (this file, through section 5 below) or `record` (a feature's decision in Playout; the file is a read-only view). `links` lists the feature decisions that link it: `{ feature, decision, title, authority }`. `writable` is true only when the file is Open, its authority is `backlog` and there is no `conflict`. `conflict` is a sentence when both copies could be written or the links disagree, else null. One exception: with authority `backlog`, a feature decision that has not chosen yet is not a conflict, even though Playout could still write it; it becomes one once the feature also chooses (contract section 14, PL-058 clarification). Show a conflict read only; never answer it. `option` is the feature option a Decided file answers through its one `backlog` link, by the link's map of letters to option ids, else null. A Decided file the link cannot map (a letter the map does not name or that names no option of the decision, an answer in own words, an answer that is no letter, a file that cannot be read) has a `conflict` saying the feature's decision stays open and why (PL-106). `own` is true when the file is, byte for byte, the read-only view Playout last wrote for a feature that answers it (authority `record`, PL-107): Playout brings that view's Status and Answer up to date on every save of the feature (and moves its item on from Needs decision once nothing in it is open, PL-168), so a client does not show that change as an outside edit. `view` is, for such a view with no `conflict`, why it does not hold the feature's answer, else null: `{ open: true, why }` when it stays Open because it cannot hold it (no letter for the chosen option, or own words where the backlog has no Custom answers line), `{ open: false, why }` when Playout could not write it or it was changed since. `why` is a sentence with no local path (PL-168).
- The item has `customAnswers`: true when its backlog takes answers in a person's own words.

### The item's files

```
GET /api/projects/:p/item-files/:repo/:id/<path>
```

`:repo` is the item's `repo` from the reply above, URL-encoded like every path part. `<path>` is a name from `files`, such as `wireframe.html` or `shots/home.png`. Relative links inside a page (such as `kit/devices.css`) resolve to this same route, so a page opened from it loads its own styles and images.

- Served: `.html`, `.css`, images (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.svg`) and fonts, from inside the item's folder only.
- Never served: scripts, decision files, hidden files, anything a link points to outside the folder. These answer 404.
- Every file comes with `Content-Security-Policy: sandbox allow-same-origin; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; base-uri 'none'; form-action 'none'`. No script in a page runs and nothing loads from another site. Show pages in a web view as they are; do not strip the header.

### Link a feature decision to a decision file

```
PUT /api/projects/:p/features/:f/decisions/:d/link
{ "base": "<record revision>", "decision": "D-03" }     # or "decision": null to unlink
```

`:d` is any decision of the feature: one Decide drafted, or one added later, such as a capability added from Ask (`extra.decisions`, PL-172). The file is one of the item the feature links (`record.link`). The reply is `{ record, fingerprint, revision }`, as for the feature's other edits. The link written is `{ repo, item, decision, authority: "backlog", options }`, since the question was born in the item (contract section 8). A decision the feature chose already (a capability arrives chosen) keeps its answer instead: the link is `{ repo, item, decision, authority: "record", options }`, the file gets an `Authority: record` line above its Status line and becomes Playout's read-only view of that answer, and `options` maps each of the file's letters to the option with that name, or to `null` for a letter that names none, so no letter changes its meaning. Unlinking such a decision, or linking it to another file, gives the file back to its item: the `Authority: record` line goes, the file is Open again with every other line as it was, and an item waiting to be picked up is Needs decision again. When the record cannot be saved, the files are put back as they were. A file another decision also links is left as it is. For a `backlog` link, `options` maps each letter whose option text, or its label before the first period, is the name of exactly one option of the decision; a letter that maps no option is left out, so an answer with it shows the "maps no option" `conflict` above. It needs the seat that chooses a feature decision (product, or the lead acting as product) and a decision nothing holds (not handed off, no open or settled comment on it): otherwise 409 with the reason in words. An unlink is kept in the record as `unlinked: [{ decision, repo, item, file }]`, so Decide never links that pair again; linking the pair again removes it. Also refused with 409: an older `base` (reason `stale`, with `current`), a file that is not Open or cannot be read, a file another decision links already or Playout answers, and a feature that links no item. An unknown decision or file is 404.

Decide links on its own too (PL-109): when it saves drafted decisions, one that names an Open, unlinked file of the feature's item in its words (`D-03`, or `SS-040 D-03`), or whose title is that file's title or question once case and punctuation are left aside, is linked the same way. Two candidates, or two drafted decisions for one file, link nothing. A decision drafted again under the same id keeps the link it had, by hand or drafted, with its map cut to the options it still has; the link of a decision no longer drafted is dropped. Every decision of the feature is matched, one added later (a capability from Ask) too, except one it chose already (PL-172). A title that is close but not the same is never linked on its own: Decide suggests that file first in the chooser, for the person to confirm. The feature log's `stage` line lists what was linked as `linked: [{ decision, file }]` and what was dropped as `dropped: [{ decision, file }]`.

## 5. Answer a decision

```
POST /api/projects/:p/backlog/:id/decisions/:d[?repo=label]
```

Body, one of:

```json
{ "base": "<the decision's revision>", "choice": "B" }
{ "base": "<revision>", "choice": "B", "note": "only for coaches" }
{ "base": "<revision>", "choice": "Other", "own": "Keep the numbers,\nbut show the date they were made." }
```

Add `"working": true` when an agent will work on the item right away (see the status below).

- `base` is the `revision` of the decision as you read it. Always send it.
- `choice` is one of the decision's option letters, or `Other` with `own` for an answer in the person's own words. `Other` works only when the backlog declares custom answers (`declarations.customAnswers`); otherwise it is refused and you pick a letter.
- `own` is stored exactly as written: any characters, line breaks kept. It cannot be empty, only spaces, or start or end with an empty line. An own answer takes no note.
- `note` is one line of words that goes with a letter. Leave it out (or send `""`) for no note.
- `own` and `note` are at most 4000 characters each.

What is written (contract section 3): in `work/<ID>/decisions/<D-NN>.md` only the `Status:` line becomes `Status: Decided` and the `## Answer` body gets `Choice:`, `Own answer:` (for Other), `Decided: <the Mac's local date>` and `Note:`. Nothing else in the file changes.

Then the status (contract section 4): when that was the item's last open decision and its row says `Needs decision`, only that row's Status cell changes, to the backlog's waiting status (`Queued`, or `Open` in a backlog that uses Open), or to `In progress` when you sent `"working": true`. Otherwise the status stays.

Reply **200**:

```json
{ "decision": { "revision": "<new sha256>", "written": true, "status": "Decided", "answer": { "choice": "B", "own": null, "decided": "2026-12-04", "note": "only for coaches", "unknown": [] }, "...": "the rest of Decision" },
  "status": { "changed": true, "from": "Needs decision", "to": "Queued" } }
```

When the status could not follow (someone changed the cell meanwhile), `status.changed` is false and `status.why` says why. Any client may finish it later.

### When an answer is refused

Nothing is written in every case below.

| Status | `reason` | When | What to do |
| --- | --- | --- | --- |
| 400 | (none) | Empty, whitespace-only or overlong text, no `choice`, a letter that is not an option, a note on two lines, a note with an own answer | Show `error` to the person; fix the input |
| 400 | `no-custom-answers` | `Other` sent to a backlog without the custom answers declaration | Pick a letter |
| 409 | `stale` | The decision file changed after you read it (another answer, an agent's edit) | `current` holds the newer decision (text, revision, options, answer). Keep the person's words (`draft`), show both, and send again only from `current.revision` after the person confirms |
| 409 | `decided` | The decision was answered already, from the same revision | `current` shows the saved answer. The first valid answer stands. Changing it is a separate action |
| 409 | `conflict-markers` | `BACKLOG.md` or the item's `item.md` has Git conflict markers | `error` names the file to resolve |
| 409 | `missing-item` | The item's folder has no `item.md` | `error` names the file to add |
| 409 | `conflict` | The backlog is read only, the ID is listed twice, the decision file is invalid, or the decision's links conflict (`conflict` above) | `error` says what to fix in the file or the link |
| 409 | `authority` | A feature answers this decision in Playout (`authority: "record"`) | Answer it in that feature's Decide step |
| 404 | (none) | No such project, item or decision | |
| 401 | (none) | No access key (section 1) | Join first |

A 409 always carries `draft`: the `choice`, `own` and `note` you sent, unchanged, so the person's words are never lost.

The first valid answer wins: two people answering the same open decision from the same revision both send that `base`; the first is saved, and the second gets 409 `stale` with the first answer in `current.answer` and its own words in `draft`. If the second client had already read the decided file and sends its new revision, it gets 409 `decided` instead, with the same `current` and `draft`:

```json
{ "error": "This changed. Review the latest version. This decision was answered already.", "reason": "decided",
  "current": { "revision": "<sha256>", "status": "Decided", "answer": { "choice": "Other", "own": "Gray, then a softer gray", "decided": "2026-12-04", "note": null, "unknown": [] }, "...": "the rest of Decision" },
  "draft": { "choice": "A", "note": "mine" } }
```

## 6. Move an item's status

```
POST /api/projects/:p/backlog/:id/status[?repo=label]
{ "from": "Queued", "to": "In progress" }
```

`from` is the status you saw. If the cell holds anything else now, the change is refused with 409 and nothing is written. Only that one cell changes. A status the backlog does not use is refused with 400. `Needs decision` follows the open decisions and is set or cleared by answering, not by hand. Starting an item (leaving the waiting status) needs its full form for its type (contract section 2), and for a UI refactor every image its `current.html` shows from the folder, at any depth and percent-decoded: 409 `light` with each one in `missing`. A row that is read only is refused with 409 (`missing-folder`, `missing-item`, `conflict-markers`). The reply holds the new `backlog`.

## 7. Hear changes live

```
GET /api/events                 every project
GET /api/events?project=:p      one project
```

Server-sent events (`text/event-stream`), with the same key rules as every route. The event to watch is `backlog`:

```
event: backlog
data: {"project":"shapeshiftr2-1a2b3c4d","repo":"ShapeShiftr2","items":["SS-040"]}
```

- `items` lists the IDs whose folder or files changed. An empty list (or a change to `BACKLOG.md`) means the table itself changed: read the backlog again.
- It is sent within two seconds of any change to `BACKLOG.md` or anything under `work/`, whoever made it: this API, desktop Playout, an agent, an editor, `git pull`. Changes that arrive together are told once.
- After an event, read again (section 3 or 4) to get the new revision. Do not reuse a revision from before the event.
- The stream also carries other Playout events (`hello`, `presence`, `project`, `record`, `job`, ...). Ignore the ones you do not use. Comment lines (`: still here`) keep it open. On a dropped connection, reconnect and read again.

## 8. An agent on the Mac without the server

An agent working in the repository on the Mac can answer without HTTP, with the same rules (revision check, the file first, then the status):

```sh
playout answer <dir> <ID> <D-NN>                              # shows the decision and its revision
playout answer <dir> <ID> <D-NN> B --note "only for coaches" --revision <sha256>
playout answer <dir> <ID> <D-NN> --own "Keep the numbers" --revision <sha256>
```

An agent may also edit the files by hand as the contract describes. The server sees the change and tells everyone (section 7). Use the API or the command when you can: they check the revision and keep every other byte.

## 9. A full round, step by step

1. `GET /api/backlogs` and pick a project `id` and a backlog `repo`.
2. `GET /api/projects/<id>/backlog?repo=<repo>` and pick an item whose row has a decision with `outcome: "open"`.
3. `GET /api/projects/<id>/backlog/<ID>?repo=<repo>` and read the decision's `question`, `options`, `recommendation` and `revision`.
4. `POST /api/projects/<id>/backlog/<ID>/decisions/<D-NN>?repo=<repo>` with `{ "base": "<revision>", "choice": "<letter>" }`.
5. On 200, the file and the status are written. On 409, read `current`, show it with `draft`, and ask before trying again.

## 10. Send a wrong-line report or an order update from another machine

An agent building a work order on another machine sends what it found straight to the Mac, so nobody copies files by hand. These two routes take the access key from the share link (section 1) in an `x-playout-key` header on every request; no join is needed. A joined session's cookie works too, and on the Mac itself `localhost` needs no key. Without the key the answer is **401** and nothing is written.

```
POST /api/projects/:p/features/:f/reports    a line of a work order is wrong or cannot work
POST /api/projects/:p/features/:f/updates    how a work order ended: done, question or blocked
```

`:p` and `:f` are in the address of the feature's page in Playout: `/p/<project>/f/<feature>`. The work order's id (`order`) and spec version (`spec`) are in the order's hand-off text.

Each one is written as the same file `playout report` or `playout update` writes in `.playout/reports/` or `.playout/updates/`, with the same rules, and goes the same way from there. A report shows on its line of the order until a person corrects the line or says why it stays. An update is taken into the order at once (or when a running build of the feature ends), is kept with who sent it, and a person can undo it.

Report body (all text; `fix`, `spec` and `by` may be left out):

```json
{ "order": "history", "line": "the line, copied as written", "happened": "what you found", "fix": "what it should say", "spec": "3", "by": "Codex" }
```

Reply **200** `{ "report": { "id": "...", "order": "history", "at": { "field": "done", "...": "where the line is" }, "stale": false, "outcome": null, "...": "the fields sent" } }`. `at` is null when the line was not found on the order; a person still sees the report and keeps or dismisses it.

Update body (`why` is needed unless `status` is `done`; `did`, `checks`, `folders`, `spec` and `by` may be left out). `folders` names the labels of the code folders the build changed, comma separated, in any case: Review then runs those folders' checks and shows a named folder with no check as not covered, as for Playout's own builds. Without it, or when it names a label no folder has (Review then says "Unknown folder in update: <name>"), Review runs every folder's checks:

```json
{ "order": "history", "spec": "3", "status": "blocked", "did": "what you changed", "checks": "npm test: 2 failing", "folders": "Web, API", "why": "The calendar package is missing.", "by": "Codex" }
```

Reply **200** `{ "update": { "id": "...", "applied": true, "...": "the fields sent" } }`. `applied: false` comes with a `reason`: an update for an older spec version, one that arrived twice, or an order with an open question. It is kept all the same. `waiting: true` means a build of the feature is running and the update is taken in when it ends.

Refused, with nothing written:

| Status | When |
| --- | --- |
| 401 | No key, or a wrong one |
| 404 | No such project, feature or work order |
| 400 | A field the route does not take, a field that is not text or is over 4000 characters, a missing `order`, `line`, `happened` or `status`, a status other than `done`, `question` or `blocked`, or `question` or `blocked` without `why` |
| 413 | A body over 64 KB |
| 429 | The project already holds 500 report (or update) files |

With curl, from the other machine:

```sh
KEY=AbC...                      # the key in the share link
MAC=http://192.168.1.20:4747
F=$MAC/api/projects/shapeshiftr2-1a2b3c4d/features/streaks

curl -s -H "x-playout-key: $KEY" -H 'content-type: application/json' \
  -d '{"order":"history","line":"The month shows each day it was done.","happened":"No screen shows a month.","by":"Codex"}' \
  $F/reports

curl -s -H "x-playout-key: $KEY" -H 'content-type: application/json' \
  -d '{"order":"history","status":"blocked","why":"The calendar package is missing.","by":"Codex"}' \
  $F/updates
```

An agent with the project's folder on its own machine can keep using `playout report` and `playout update` instead; the files reach the Mac however that folder does.
