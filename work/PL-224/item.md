# PL-224: A portable, revision-pinned package for each work item, also readable over MCP

Enhancement
Category: New features
Serves: Better tools
Changes: Backlog/work order Copy menu

## Desired behavior

Lane, 2026-12-05: "FLEXIBLE enough to support the various types of ways that engineers and agents work"

The audit (docs/research/engineer-ready-audit.md) ranks a portable, revision-pinned item package as the first flexibility gap, and scores MCP access to the spec as "Doesn't". The owner's Copy output includes local absolute paths. `playout mcp` exposes only the profile and component catalog.

Each released work order, and each concept backlog item, gets one package. It holds a `manifest.json` and the smallest set of files needed to build the item: the order, its scenarios, fixtures, drawings, contracts and check commands. The manifest names the item ID, the spec revision, the repo commit, setup and check commands, and the result fields an outside update must fill. Every path in it is relative to the package or the repo root. No path points into the owner's home folder.

`playout mcp <project>` adds read-only resources for released items, such as `playout://item/<id>@<revision>/manifest` and each file it lists. An outside update that names an item and revision is matched to that package. An update for an older revision is marked stale.

This first version exports files and MCP reads. It does not push packages to any service.

```gherkin
Scenario: A cloud agent can resolve every path
  Given work order "count-streak" is released at spec revision ab0f02e4
  When I export its package
  Then every path in manifest.json resolves inside the package or the repo checkout
  And no path starts with the owner's home folder
```

## Desired user experience and UI

The Copy menu on a work order gets "Export package". It shows a preview: the files that will be included with their sizes, the pinned revision, and where the package was written. A "Copy MCP address" button copies the item's resource address. When an outside update arrives for an older revision, the order shows "Update is for revision ab0f02e4, current is c41d9e0". See wireframe.html.

## Definition of done

```gherkin
Scenario: Package contains only what the item needs
  Given order "count-streak" references two drawings and one fixture
  When I export its package
  Then the package holds the order, its scenarios, those two drawings, that fixture and manifest.json

Scenario: Read over MCP
  Given order "count-streak" is released
  When an MCP client lists resources from playout mcp for the project
  Then it sees the item's manifest and files at that revision
  And it cannot write any of them

Scenario: Concept items get a package too
  Given a concept backlog item PL-302 was written
  When I export its package
  Then the manifest names the concept revision and the item's wireframe

Scenario: Stale update is marked
  Given the spec moved to a new revision after the package was exported
  When an outside update for the old revision arrives
  Then the order shows the update as for an older revision
```
