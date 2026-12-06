# PL-157: Settings transactions and drafts still have rough edges

Bug
Category: Serious bugs
Parent: PL-100
Serves: Better tools
Changes: flow settings transactions

## Current behavior

After PL-100: `recoverOne` (`src/server/settings-log.js` ~175) only checks a transaction's files are inside `.playout/`, not that they are files a settings transaction may write, so one copied in with a cloned repo can still write e.g. local.json. `recoverTransaction` (`src/server/store.js` ~827) throws on an unsafe name partway through a replay but keeps the transaction, so earlier files are written and every later project read fails. If playout.json goes back to the draft's starting bytes, the earlier refusal isn't cleared (`src/web/js/settings/draft.js` ~112). Playout's own background writes (build crew, default kit: `backlog/commands.js` ~79, `kit-review.js` ~831) now refuse a left-open draft with unsaved edits. Two tests labelled PL-100 (`settings-draft-race.test.js` ~109, `repository.test.js` ~987) pass on the code before PL-100. Found by the PL-100 run and review, 2026-12-05.

## Desired behavior

Transactions may only name files their kind writes and are dropped whole when any name is unsafe; a draft whose file returns to its base is writable again; Playout's own background settings writes don't refuse an open draft.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): what each kind may write is checked in `applyTransaction` (`src/server/store.js`, `refusedName`) before any file is written, for live saves and leftovers alike. A feature save (`commitTransaction`) may name one feature's `record.json`, `log.jsonl` and `requests.json`, the project's `requests.json`, and files under `profile/`. A settings save (`settings-log.js`) may name `playout.json`, `PROJECT.md`, `AGENTS.md`, `templates/*.md`, and features' `record.json` and `log.jsonl` (a kit's pins and trials go through it). It may name `local.json` only when it was staged under `$PLAYOUT_HOME`: a leftover in the repository's `.playout/` that names `local.json` is dropped. Any other name, or any unsafe one, drops the whole transaction, and recovery.log names the file. A settings leftover naming `settings-log.jsonl` is dropped too: no current save stages it.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a settings draft left open treats a change to playout.json as Playout's own when the page saved that change itself. `api.writeProjectFile` records each playout.json save as a move from the revision the save named to the revision it wrote (`src/web/js/settings/own-writes.js`). When the file moved only along those recorded saves, the draft's edits are moved onto the new file by value, as before PL-100, and its next save keeps both. If Playout's save changed a field the draft also edited, the draft is refused as a same-field change and nothing is written over. Any other byte change is still refused. To be recorded, the default kit save (`kit-review.js`) now names playout.json's byte revision (`fileBase`), as the build crew save already did. Saves made by the server alone, or from another tab, are not recorded and still refuse the draft.

## Definition of done

```gherkin
Scenario: Cloned transaction names local.json
  Given a cloned repo carries a settings transaction naming local.json
  When Playout reads the project
  Then the transaction is dropped and nothing is written
```
