# PL-334: The partly removed work tree view is checked only by searching source text

Bug
Category: UI/UX
Parent: PL-151
Serves: Better tools
Changes: Review/work tree

## Current behavior

Found by the PL-151 review (2026-12-06). The "Work tree partly removed" state on Review and the Discard dialog's commit count are tested only by searching `merge.js` for their wording, and were looked at only at 1280 px; the long branch name in the heading was not checked at 360 px.

## Desired behavior

A rendered test covers both views, and nothing in them is clipped at 1440, 800 and 360 px.

## Definition of done

```gherkin
Scenario: Partly removed tree on a phone
  Given a feature's work tree had a part removed by hand
  When I open Review at 360 px wide
  Then Work tree partly removed and its Discard button are fully visible
  And the branch name wraps instead of overflowing
```
