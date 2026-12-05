# PL-057: A refused save or the version move can still lose an edit

Bug

## Source

Final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. The orchestrator reproduced the first two cases on a throwaway copy of the merged code; the last two are as the judge reported them and are not yet reproduced.

## Desired behavior

No save and no move ever writes over a newer edit, as docs/REPOSITORY-FORMAT.md section 6 says: if the revision differs, nothing is written and the newer file stays.

- Reproduced: when the settings history is changed in the instant after Playout renames it, the save reports "refused" but its settings file is already written, and the next ordinary read writes the refused draft again over any newer edit. In `recoverOne` (src/server/settings-log.js) the history append runs after the guarded part, so the staged save is never dropped.
- Reproduced: during the move of a version 1 project, an edit to `playout.json` made while the move reads the settings history is put back to the old value and the move reports success. The move compares `playout.json` with a second read taken just before writing, not with the bytes it built the new file from (`replaceAll` in src/server/migrate.js).
- Reported: a desktop settings draft can save over an outside edit made after the draft began, because the save takes the newer revision.
- Reported: `playout answer` without `--revision` answers a question whose options changed since the person read it.
