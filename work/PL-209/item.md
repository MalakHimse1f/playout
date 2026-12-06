# PL-209: A concept change killed mid-swap leaves a mixed concept, and a stray .next/ can be committed

Bug
Category: Serious bugs
Parent: PL-203
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Since PL-203/PL-205/PL-186 (review 2026-12-05): if Playout is killed during a change's swap, or a roll-back rename itself fails, the concept is left part old, part new, and nothing recovers it on start; the next change or Undo deletes `.next/`. `.next/` and `previous/` count as canonical, so a left-over `.next/` would be tracked and committed. Autopilot drawing writes a concept file by file, so a failed save leaves a partial folder (hidden only because `concept.json` is missing). A link swapped in between the `writeTarget` check and the write is still followed (local attacker only).

## Desired behavior

On start Playout finishes or rolls back an interrupted swap so every concept is wholly old or wholly new; `.next/` is local-only and never tracked; autopilot drawing writes each concept through a temporary folder swapped in whole; writes open files without following links.

- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the one swap a change and Undo make (`swap` in src/server/concept-change.js) writes `.next/swap.json` before its first rename, naming every rename in order, and marks it `swapped` once all are made. On start (and before the next change or Undo of that concept) Playout finishes the swap when every rename was made, and otherwise moves back the renames that were made, last first: an unfinished change or Undo rolls back, as a change that fails writes nothing. Which renames were made is read from the disk (each part in `.next/` or `previous/` is moved by one rename only), so the marker is written once before and once after, not after every rename. A `.next/` with no marker never reached its first rename and is removed. A marker Playout did not write is left alone and the change is refused.
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): "durable" means it survives a killed Playout, not a power cut: the marker is written by the usual write-then-rename, with no fsync of the folder.
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a swap whose move back also fails keeps `.next/` and its marker (it used to delete `.next/`, losing the old parts) and says "Playout puts Runway back together, wholly as it was or wholly changed, when it next starts".
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): an autopilot run's swap of `.drawing/` into `concepts/` needs no extra marker, as `.replaced/` exists only during it. On start, `.replaced/` with no `concepts/` beside it comes back as `concepts/` (rolled back); with `concepts/` beside it, it is removed (finished). A run's next swap settles a left-over `.replaced/` the same way instead of deleting it, and a killed run's `.drawing/` is removed on start.
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): autopilot writes each concept to `.drawing/.<n>.next/` and renames it to `.drawing/<n>` whole; a save that fails removes the temp folder, so no part of the concept is swapped in.
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): every Playout write (writeFileAtomic) creates its temp file exclusively (`wx`: O_CREAT | O_EXCL on macOS and Linux, CREATE_NEW on Windows), so a link already at that name makes the open fail and the next name is tried; it then renames over the target, which replaces a link there rather than writing through it. Windows has no O_NOFOLLOW, and an exclusive create works on both. The copy into `.next/` is exclusive too: COPYFILE_EXCL with cpSync's force off and errorOnExist on, as COPYFILE_EXCL alone still writes through a hard link already in a folder it copies into (review 2026-12-06). A folder on the way swapped for a link after the writeTarget check is still not caught (Node has no openat); that needs a local attacker who can already write in the project.
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): `.next/`, `.next/swap.json`, `.drawing/.<n>.next/` and `.replaced/` were already local only (classifyProjectFile treats any dot folder as local and the offered `.playout/.gitignore` ignores `.*`); a test now pins it. `previous/` stays canonical, as docs/REPOSITORY-FORMAT.md section 5 shares it for Undo.
- Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): recovery runs when the server starts, after the check for a Playout already running on the port, and prints one line for each concept or run it settled.

## Definition of done

```gherkin
Scenario: Killed during a change
  Given a concept change was interrupted after the screens were swapped in but before app/
  When Playout starts
  Then the concept is byte-identical to either the version before or the version after the change
  And no .next/ folder is left
```
