# PL-570: A git skill is pinned to a commit and shows its license and scripts before it is turned on

Enhancement
Category: Enhancements
Parent: PL-200
Serves: Better tools
Changes: Concept/Brief autopilot tools

## Desired behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). A skill added from a git URL is used at whatever its branch holds when a run starts, and the owner never sees its license or the scripts it carries. Adding one pins it to the commit Playout fetched and shows its license and scripts; it is turned on only after the owner confirms.

```gherkin
Scenario: Pinned at the fetched commit
  Given the owner adds a skill from a git URL and turns it on
  When the skill's branch gets a new commit
  Then autopilot runs still use the commit that was shown
```

## Desired user experience and UI

Adding a git skill opens a review: the commit, the license file's name and first lines, and the list of scripts in it, with Turn on and Cancel. The tool row then shows the short commit. See wireframe.html.

## Definition of done

```gherkin
Scenario: Review before turning on
  Given the owner adds a skill from a git URL
  When Playout has fetched it
  Then the owner sees its commit, its license and its scripts
  And the skill stays off until the owner presses Turn on

Scenario: Pinned
  Given a git skill turned on at a commit
  When its branch moves on
  Then runs use the pinned commit
```
