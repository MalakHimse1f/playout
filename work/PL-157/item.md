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

## Definition of done

```gherkin
Scenario: Cloned transaction names local.json
  Given a cloned repo carries a settings transaction naming local.json
  When Playout reads the project
  Then the transaction is dropped and nothing is written
```
