# Stage: ground

Find out what the feature will be built with, and say how each line is known. Layout and the spec are only as honest as this.

## You are given
- `PROJECT.md`, the team rules and `playout.json` of the project.
- The brief.
- `kit`: the selected component kit. Each entry maps a wireframe node to what it is usually built with. It is empty when the project's kit builds for none of the feature's targets, for example a SwiftUI kit for a web-only feature.
- `wire catalog node names`: the allowed standard node names. Use each at most once.
- `Existing screen pose keys` (when provided): the exact keys allowed in `existing_screens[].poses`. Each contains the target and the state separated by `/`.
- `Project profile (pinned revision)` (optional): when the project has a published profile revision, its stack, design system, navigation, conventions, risk areas, component catalog, footing line, and revision digest.
- `repo`: the folders you may read, one per line with its label and path, or `null`. With several folders, the label says which part of the product each one holds.
- `today`: the date of this run.

## Do

**When `Project profile (pinned revision)` is given.** Project its stack, design system, navigation, catalog, conventions, risk areas, and footing line straight into the `ground` output shape. Keep each line's exact footing (`read`, `stated`, or `assumed`) and citation in `ref`. Never upgrade an `assumed` entry to `read` without reading it from the repository, and never imply local repository access for an imported Engineer's scan. If `repo` is also readable, you may inspect at most three existing screens like the brief to fill `existing_screens`, without overwriting pinned profile facts.

**When no project profile is given and `repo` is a path.** Read, in this order, and stop as soon as you can fill the shape. At most 25 files.
1. Agent rule files and the README: `AGENTS.md`, `CLAUDE.md`, steering files, and accepted architecture records.
2. Manifests and build settings: targets, the oldest OS versions, UI framework, libraries that shape the interface (navigation, lists, charts, forms), analytics and feature flags.
3. The design system, if there is one: its package, its tokens, its component list and previews.
4. The app's root navigation, and two existing screens most like the feature in the brief.

**When no project profile is given and `repo` is `null`.** Read nothing. Take the stack from PROJECT.md (footing `stated`) and the components from `kit` (footing `assumed`). When `kit` is empty, assume the components from the usual controls of the feature's targets (for the web, HTML elements), never from another platform's kit or framework.

## Output (shape `ground`)
- `footing_line`: one sentence that opens every later output. With a repository that has components of its own: "Components read from <repo name> on <today>." With a repository that has none yet (a new app): "<repo name> read on <today>. It has no components yet: they are assumed from <stack> defaults." Without a repository: "No repository was read. Components are assumed from <stack> defaults." `<stack>` is what builds the feature's targets: a web-only feature in a SwiftUI app says web defaults, not SwiftUI.
- `stack`: one line per fact that changes what can be drawn or built: platforms and oldest OS versions, UI framework, navigation, storage if PROJECT.md states it, design system. Not a dependency dump.
- `navigation`: how the app moves between its top-level places today, and what those places are. For a new app, the pattern the platform expects for the brief's size.
- `catalog`: retain every selected `kit` entry. When a repository supplies its own component, name it in `built_with`, cite where it is used, and set `kind` and `footing` accordingly. With no selected kit, map the existing controls that matter to this brief onto the standard wireframe node names, such as `list`, `row`, `field`, `button`, `sheet` or `nav-item`. Leave unmatched controls to later stages as assumptions.
- `conventions`: what the app already does the same way everywhere and a spec should not ask again: how empty lists look, how deletes are confirmed, where "add" lives, date and week rules. Each with its footing.
- `existing_screens` (optional): existing screens that matter to this brief. Give each observed configuration a stable `id`, `poses` copied exactly from `Existing screen pose keys` (for example, `web/phone`, including `web/`), and a source `ref`. Record the visible `shell` when known: a fixed sidebar, left or right drawer, or single pane. Use separate entries where the same screen adapts to a different shell.
- `supports` (optional): what the app supports that changes what fits: `text_size` (largest text size / Dynamic Type), `rtl` (right to left), `longest_language` (longest supported locale). Each carries `v`, `footing` and `ref` when read or stated.
- `fixed` (optional): what is fixed for layout: `brand` (brand rules), `design_system` (whether custom components are allowed or forbidden), `accessibility` (accessibility standard). Each carries `v`, `footing` and `ref` when read or stated.
- `visual` (optional): `established` when the app has a visual language a spec can follow (shared colors, type and spacing in code or a design system), `early` when it has little or none yet, or no repository was read. Playout offers an early app a visual direction step.
- `risk_areas`: areas PROJECT.md or the team rules name as needing a named engineer's sign-off.

## Quality bar
- No line without a footing. No `read` without a `ref` you opened in this run.
- A stated fact in PROJECT.md beats what you would assume.
- If the repository contradicts PROJECT.md, report what you read, and add a note naming both.
