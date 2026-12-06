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

## Definition of done

```gherkin
Scenario: Merge a phone build from the Mac
  Given a phone backlog build passed its checks
  When the owner opens the Backlog on the Mac
  Then the build shows Ready to merge with Copy instructions and Merge back
```
