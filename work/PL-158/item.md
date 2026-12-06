# PL-158: The desktop Backlog section is display-only and misses folder changes

Bug
Category: Moderate bugs
Parent: PL-102
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

Since PL-102 the project page lists each code folder's backlog rows, but: the desktop can't change a row's status or open its files and decisions; backlogs load only when the page mounts, so attaching or detaching a code folder while the page is open doesn't add or drop its backlog (`src/web/js/views/project.js` ~53); a row's linked decision problems (`r.decisions[].problems`) aren't shown; the problem line is a `<p>` inside a `<span>` (`project-backlog.js` ~25); and the page wiring is tested only by matching source text (`test/web/project-backlog.test.js` ~94). Headless Chrome screenshots of a live Playout page never finish because the event stream keeps the page loading, and importing views/project.js over file:// takes about 12 s. Found by the PL-102 run and review, 2026-12-05.

## Desired behavior

The desktop Backlog section updates when folders change, shows decision problems, lets the owner change status and open item files, and is tested by mounting the page.

## Definition of done

```gherkin
Scenario: Attach a code folder with a backlog
  Given the project page is open
  When the owner attaches a code folder that has a BACKLOG.md
  Then its rows appear without reopening the page
```
