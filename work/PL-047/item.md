# PL-047: Build in an isolated work tree and offer a safe merge back

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): A mix, kept small. Every build runs in its own work tree and branch (PL-054 already does this). After the item is reviewed and matches the spec, the Backlog shows it as Ready to merge with two actions: Copy instructions (work tree, branch, what to check before merging) and Merge, which first warns that Playout cannot see all other work and asks for confirmation. The merge target is the branch the project folder was on when the build started, changeable in one project setting. A project note on the team's git workflow is left for later.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): A feature keeps one work tree and branch (`playout/<feature>-<time>`, under `$PLAYOUT_HOME/builds/trees`) from its first build until it is merged, so its later builds, the review and the fix rounds all work there. Merge is offered only when the review says the slice is finished (every order built, every scenario met or accepted, checks pass); sign-off is not required. Merge first brings the target branch into the work tree, so a conflict stays there and nothing merges; the target then only moves forward, and where it is checked out git refuses rather than change the owner's uncommitted files. After a merge the work tree and its branch are removed. The setting is "Merge into" (`merge_target`) under About the project; the wireframe's git-workflow text area is left out with the project note. A folder not under git is still built where it is.

The question was: How much control should the owner have over where finished work is built and merged, and how git is managed: a standard isolated work tree with a copy-instructions handoff, a choice of merge target, a project note on the team's git workflow, or a mix?

Today agents build in the owner's own working tree and Playout commits each finished step on the owner's current branch. Nothing tells the agents to work in their own work tree, and there is no step for merging the result back.

Goal: make it safe and easy to get the changes done without disrupting any other work, and clear and easy to bring them back into the codebase the owner normally works in, without risk.

Concerns to resolve:

- Building in its own work tree should be the standard practice.
- Merging back should be offered only after the item is complete, reviewed and matches the spec.
- The owner may have another agent, harness or window working on main. Playout cannot reliably see all of that work.
- If Playout cannot know what else is happening, it should say so, warn against merging when anything else is going on, and guide agents to look for other work and threads before they merge.
- The owner may need to hand the finished work tree to another harness to merge or continue.
- The owner may want to say where work merges back to and how work is managed through git.

```gherkin
Scenario: Build away from other work
  Given the owner has other work in progress in the project folder
  When the owner sends work orders to be built
  Then the agents work in their own work tree and the owner's branch and files are unchanged

Scenario: Merge after review
  Given a built item is reviewed and matches the spec
  When the build finishes
  Then the owner is told the changes are done in the work tree and is offered a merge back
```

## Desired user experience and UI

The Backlog shows where the work was built and when it is ready to merge. The owner can copy instructions to give to another harness, sees a warning that Playout cannot see all other work, and confirms before anything merges. Where work merges back to and how git is managed may be settings, such as a merge target or a project note. The wireframe is a starting point.

## Definition of done

```gherkin
Scenario: Leave other work alone
  Given the project folder has uncommitted changes and other work on main
  When a build runs and finishes
  Then the owner's branch, files and uncommitted changes are exactly as they were

Scenario: Hand the work to another harness
  Given a built item is ready to merge and the owner has other work in another harness
  When the owner copies the instructions
  Then the instructions name the work tree and what to check before merging

Scenario: Warn before merging
  Given the owner chooses to merge a reviewed item
  When Playout shows the merge
  Then it warns that Playout cannot see all other work and that the merge should wait if anything else is happening
```
