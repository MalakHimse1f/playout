# PL-228: Figma frames, design-system packages and existing code as pinned sources, with Compose and React Native examples

Enhancement
Category: New features
Serves: Better tools
Changes: Layout/Sources tab

## Desired behavior

Lane, 2026-12-05: "FLEXIBLE enough to support the various types of ways that engineers and agents work"

The audit (docs/research/engineer-ready-audit.md) ranks external design and code as authoritative inputs as the fifth flexibility gap. Figma as source of truth is Partial: the profile can name a URL, but no frame, version or asset is pinned. Compose and React Native are Partial because only SwiftUI ships a kit and scaffold.

Layout gets Sources. A person adds a Figma frame link, a design-system package with its version, or an existing code path at a commit. Each source is pinned: Figma file, node and version, package name and version, or path and commit. Each is mapped to one or more screens or parts. A source can be marked authoritative for its screen. Then the work order says to build from the source, and the Playout drawing is a reference.

When a source moves on (a newer Figma version, a package bump or a changed file), Layout shows what changed and asks before refreshing. Nothing refreshes on its own. Reading a Figma version needs a connected Figma tool. Without one, the link is kept and marked "version not checked". Tests use a fake Figma reader.

Playout ships two more examples like the SwiftUI one: a Jetpack Compose kit and scaffold with Gradle checks, and a React Native kit and scaffold with shared and per-platform checks. Each has a demo fixture and a check command.

```gherkin
Scenario: A pinned Figma frame reaches the order
  Given the Streak screen has an authoritative Figma frame at version 412
  When the work orders are written
  Then the Streak order links that frame at version 412 and says to build from it
```

## Desired user experience and UI

Layout gets a Sources tab beside the drawings. Each source row shows its kind, a short name, the pinned version, the screens it maps to, an Authoritative toggle and Remove. Add source asks for a link or path, then a screen or part to map. A changed source shows a notice "Figma frame changed: version 412 to 418" with Show changes and Refresh. Work orders show a Sources box. Settings, Targets offers Compose and React Native next to SwiftUI. See wireframe.html.

## Definition of done

```gherkin
Scenario: Map a design-system package
  Given I add the package @acme/ui at 4.2.0 and map it to the Today screen
  When the work orders are written
  Then the Today order names @acme/ui 4.2.0

Scenario: Drift is shown, not applied
  Given the authoritative Figma frame moved from version 412 to 418
  When I open Layout
  Then I see a notice with Show changes and Refresh
  And the work orders still say version 412

Scenario: No Figma tool connected
  Given no Figma tool is connected
  When I add a Figma frame link
  Then it is saved and marked "version not checked"

Scenario: Existing code as a source
  Given I add src/screens/Streak.tsx at commit 63de0a5 for the Streak screen
  When the work orders are written
  Then the Streak order points at that file and commit

Scenario: Compose example checks pass
  Given a new project uses the Compose scaffold
  When I run its check command on the demo fixture
  Then the checks pass
```
