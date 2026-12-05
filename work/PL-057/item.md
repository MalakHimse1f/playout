# PL-057: A refused save or the version move can still lose an edit

Bug

## Current behavior

Found by the final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. The orchestrator reproduced the first two cases on a throwaway copy of the merged code; the last two are as the judge reported them and are not yet reproduced.

- Reproduced: when the settings history is changed in the instant after Playout renames it, the save reports "refused" but its settings file is already written, and the next ordinary read writes the refused draft again over any newer edit. In `recoverOne` (src/server/settings-log.js) the history append runs after the guarded part, so the staged save is never dropped.
- Reproduced: during the move of a version 1 project, an edit to `playout.json` made while the move reads the settings history is put back to the old value and the move reports success. The move compares `playout.json` with a second read taken just before writing, not with the bytes it built the new file from (`replaceAll` in src/server/migrate.js).
- Reported: a desktop settings draft can save over an outside edit made after the draft began, because the save takes the newer revision.
- Reported: `playout answer` without `--revision` answers a question whose options changed since the person read it.
- Checked 2026-12-05 by the runner: the desktop draft report does not reproduce. Run against the server's own write (test/web/settings-draft-race.test.js), an outside edit of the same setting refuses the save before it is sent, one that lands after the save's fresh read is refused by the revision the save names, and one of another setting is kept, the draft saved on top of it. No fix; the test keeps it so. The `playout answer` report reproduces: without `--revision` the command took the file's current revision.

## Desired behavior

No save and no move ever writes over a newer edit, as docs/REPOSITORY-FORMAT.md section 6 says: if the revision differs, nothing is written and the newer file stays.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): `playout answer` with an option or own words now needs `--revision` for an open decision. Without it nothing is answered; the refusal shows the decision as it is now, so a changed option is named, and the exact command with the current revision to run if that is what the person read. A decided one is still refused as answered already. STEERING.md, the playout skill and docs/ARCHITECTURE.md name the read-then-answer pair. The other way, remembering the revision the last `playout answer <dir> <ID> <D-NN>` showed on this Mac, was left out: more state, and it cannot know about a read in an editor or the phone app.

## Definition of done

```gherkin
Scenario: A refused settings save leaves nothing behind
  Given the settings history changes just after Playout renames it during a save
  When the save is refused
  Then the settings file is unchanged
  And the next read does not write the refused draft

Scenario: The version move keeps a concurrent edit
  Given a version 1 project is being moved to the current format
  When playout.json is edited while the move reads the settings history
  Then the move stops without writing and the edit stays

Scenario: A desktop draft does not overwrite a newer outside edit
  Given a settings draft began before an outside edit to the same file
  When the draft is saved
  Then the save is refused and the outside edit stays

Scenario: Answering a changed question needs a fresh read
  Given a question's options changed since the person read it
  When they run playout answer without --revision
  Then the answer is refused and names the change
```
