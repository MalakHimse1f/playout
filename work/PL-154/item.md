# PL-154: Phone builds can't be seen or merged from the desktop, and finish as Done regardless

Bug
Category: Serious bugs
Parent: PL-096
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

After PL-096 phone backlog builds offer Ready to merge, Copy instructions and an owner-only Merge back through `/api/builds/:run/merge`, but nothing in `src/web` lists phone builds, so the owner has no page to merge them from. A build whose checks fail still moves its item to Done (`backlog-builds.js` ~333). With no build or test commands a build is ready on the agent's commits alone (~124). Status moves leave BACKLOG.md edited in the owner's folder, so a branch that also edits BACKLOG.md is refused by the --ff-only merge. Builds from before PL-096 have no work tree record, and their branches still need a person. Found by the PL-096 run and review, 2026-12-05.

## Desired behavior

The desktop Backlog lists phone builds with Ready to merge, Copy instructions, Merge back and Discard; failing checks keep the item out of Done; a build with no checks says so before Merge.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): phone builds are listed on the project page under the Backlog of the folder they built, for the owner only, through the same Ready to merge block, Merge back and Discard dialogs as a feature's Review (`backlog/merge.js`, now driven by a feature's or a phone build's calls). One still building is named without actions; merged and discarded ones are not listed. The owner lists them at the Mac without the key (`GET /api/builds`), and discards one through new owner-only `GET`/`POST /api/builds/:run/discard`, which use the feature's own discard and its guards.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a phone build whose checks fail moves its item back to the backlog's waiting status (as a failed build does), not to Done; its work tree stays so the owner can look at it or discard it.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a build with no build or test command stays mergeable, but says "No checks ran" in its note on the phone, in its Ready to merge block and in the Merge back dialog.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the status moves still edit BACKLOG.md in the owner's folder; this item does not fix the --ff-only refusal when the branch also edits BACKLOG.md, because doing it safely means setting the owner's file aside and putting the status back after the merge, which is not small. The refusal already says to commit or set aside the changes there; the fix is left to a follow-up item.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a build from before PL-096, with no work tree record, is listed with "Needs a person" and its branch name, and offers no merge or discard.

## Definition of done

```gherkin
Scenario: Merge a phone build from the Mac
  Given a phone backlog build passed its checks
  When the owner opens the Backlog on the Mac
  Then the build shows Ready to merge with Copy instructions and Merge back
```
