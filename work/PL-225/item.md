# PL-225: Publish work items to one issue tracker and read status back

Enhancement
Category: New features
Serves: Better tools
Changes: Backlog/publish to GitHub

## Desired behavior

Lane, 2026-12-05: "FLEXIBLE enough to support the various types of ways that engineers and agents work"

The audit (docs/research/engineer-ready-audit.md) ranks tracker publishing and status return as the second flexibility gap. The Playbook's GitHub, Linear and Jira mappings only write `mapped-orders.json`. They create no issue, keep no remote ID and exchange no status.

The first tracker is GitHub Issues. It sits next to the repo and needs no account beyond GitHub. A project connects one GitHub repository in Settings. From the backlog, a person publishes a released work order or a backlog item as an issue. The issue holds the title, the acceptance scenarios, estimate, dependencies as issue links, links to drawings at the pinned revision, and a link back to the item and spec revision. Playout stores the issue number with the item.

Playout reads back open or closed, assignee and linked pull requests, and shows them on the item. Publishing again updates the same issue. Decisions stay in the repo. Editing acceptance in GitHub does not change the spec, and Playout shows it as a conflict to resolve. The mapping lives in one shared module so Linear and Jira can reuse it later.

Tests and agents never sign in to GitHub and never create real issues. Tests use a fake transport.

```gherkin
Scenario: Publish a work order as an issue
  Given the project is connected to a GitHub repository
  And work order "count-streak" is released
  When I publish it
  Then an issue is created with its scenarios, estimate and a link to spec revision ab0f02e4
  And the work order shows the issue number
```

## Desired user experience and UI

Settings, Connections gets "Issue tracker: GitHub Issues" with a repository field and a Test connection button. In the backlog, each item gets "Publish to GitHub". It opens a preview of the issue: title, body, labels, links and which fields map where. After publishing, the item row shows "#142 open, assigned to Sam, PR #150 linked" and refreshes on reload. A conflict shows the GitHub text next to the repo text with Keep repo version. See wireframe.html.

## Definition of done

```gherkin
Scenario: Preview before publishing
  Given work order "count-streak" is released
  When I select Publish to GitHub
  Then I see the issue title, body and field mapping before anything is sent

Scenario: Status comes back
  Given issue #142 was published from "count-streak"
  And it was closed with pull request #150 linked
  When I open the backlog
  Then the item shows closed with PR #150

Scenario: Republish updates the same issue
  Given "count-streak" was published as #142 and its estimate changed
  When I publish it again
  Then issue #142 is updated and no new issue is created

Scenario: Acceptance edited in GitHub
  Given someone edited the acceptance text in issue #142
  When Playout reads the issue back
  Then the spec is unchanged
  And the item shows a conflict with Keep repo version

Scenario: Tests never reach GitHub
  Given the test suite runs
  When it publishes and reads back issues
  Then every call goes to the fake transport
```
