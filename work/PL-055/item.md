# PL-055: Use Playout from an iPhone at home, away and offline

Enhancement

## Desired behavior

Depends on: PL-051, PL-052, PL-053, PL-054 and PL-056 done. This item joins them into the phone app, Playout Remote: the fork in `/Users/lane/Documents/playout-remote`, which runs beside Playout on its own port and home folder. Its briefs `work/PR-001` to `work/PR-007` are earlier drafts; PL-049 to PL-055 replace them where they differ. Desktop Playout and the phone app keep saving the same repository files.

```gherkin
Scenario: Find work across projects
  Given several registered projects
  When the person picks a project and searches, filters by type or status, or sorts
  Then the backlog cards follow, each with ID, title, a one-line description and a status chip

Scenario: Read an item
  Given a backlog card
  When the person opens it
  Then they see its description, user experience, definition of done, decisions made and waiting, and its wireframe or screenshots

Scenario: Read offline
  Given the phone cannot reach the Mac
  When the app opens
  Then it shows the last copy of the backlog and items, read only, with when it last synced

Scenario: Answer offline
  Given no connection
  When the person answers a decision
  Then the answer shows as waiting to send, survives closing the app and restarting the phone, and is sent by itself when the Mac is reachable

Scenario: Someone answered first
  Given a waiting answer for a decision that was answered elsewhere meanwhile
  When the app sends it
  Then the saved answer is shown, the person's own text is kept to copy, and nothing is overwritten

Scenario: Build from the phone
  Given an answered item
  When the person taps Send to build, confirms and later taps Stop
  Then they see the agents, last activity, branch and state while it runs, and Stop asks before it stops

Scenario: Adopt a project from the phone
  Given the owner adds an existing folder from the phone
  When they review the proposal from PL-056
  Then they get the same choices as on desktop, and the Mac makes only the accepted changes

Scenario: Install and reach the Mac
  Given the Mac serves the app over the home network or over Tailscale Serve with HTTPS
  When the person adds it to the iPhone home screen and opens it on either network
  Then it opens like an app, and every request and write without the access key is refused
```

## Desired user experience and UI

An installable web app on the iPhone home screen, built phone first with Playout's design tokens, motion and both themes. A header holds the project selector, search, filter and sort; status chips use the repository's own statuses; a quiet label shows when it last synced. Decide and Layout open as built in PL-052 and PL-053. Send to build opens a confirm sheet that names the project, the item and what will run, then a live progress view with Stop. A small settings page holds the Mac's address and the access key and tests the connection. A thin Xcode wrapper is made only if the web app falls short on the iPhone, with the reason written down. See wireframe.html.

## Definition of done

```gherkin
Scenario: Three ways to connect, documented and tried
  Given the home network, Tailscale Serve with HTTPS, and no connection simulated by stopping the server
  When each is tried on an iPhone
  Then the README's table says what works in each, and each row is verified with screenshots

Scenario: Installed over HTTPS
  Given the app served by Tailscale Serve
  When it is added to the home screen and opened with the Mac stopped
  Then it opens from its cache, shows the last sync time and keeps queued answers

Scenario: Both apps on one repository
  Given desktop Playout and the phone app on the same throwaway repository
  When an answer, a comment and a build status change are made on either
  Then the other shows them, and the repository files match the contract from PL-049

Scenario: Accessible in both themes
  Given light and dark, larger text and reduced motion on an iPhone
  When every screen is used
  Then targets are at least 44 points, nothing hides under the keyboard or safe areas, and motion is replaced by fades

Scenario: Test without touching real work
  Given stand-in agents and throwaway repositories
  When the work is verified end to end
  Then the tests pass
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the integrated app and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it on the iPhone before it is marked done
```
