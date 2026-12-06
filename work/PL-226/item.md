# PL-226: One set of readiness fields rendered as PRD, pitch or RFC, plus an API-first start with no screens

Enhancement
Category: New features
Serves: Better tools
Changes: Settings/Playbook document view

## Desired behavior

Lane, 2026-12-05: "FLEXIBLE enough to support the various types of ways that engineers and agents work"

The audit (docs/research/engineer-ready-audit.md) ranks shared readiness data with different document formats as the third flexibility gap. PRD, Shape Up pitch and RFC views are only Partial. The concept path centers on screens, and API-first work has no start of its own.

Playout keeps one set of readiness fields per feature: problem, outcome, decisions, risks, scope and exclusions, contracts, open questions and acceptance. The team picks a document view in the Playbook. Spec stays the default. PRD, Pitch and RFC are new views over the same fields. Pitch adds appetite, rabbit holes and no-gos. RFC adds alternatives, affected owners, migration and rollout, and approval state. A field with no content shows "Not stated". The view never makes up content. Gherkin and work orders are the same whatever view is chosen.

A new feature can start "Without screens". It skips Layout. Its first inputs are the contract and data decisions (PL-221), and its acceptance includes at least one consumer example, such as a request and the expected response. The ready check treats contract and consumer example as required instead of layout coverage.

```gherkin
Scenario: Same fields, RFC view
  Given a feature has decisions, risks and a linked contract
  And the Playbook view is RFC
  When I export the spec
  Then the RFC shows those decisions as alternatives with the chosen one marked
  And slice.feature is the same as with the Spec view
```

## Desired user experience and UI

Settings, Playbook gets "Document view" with Spec, PRD, Pitch and RFC, each with a one-line description and a preview. A team can also mark which fields its view requires. New feature gets a choice between "Start with screens" and "Start without screens (API or data)". A screenless feature shows a Contract card where Layout would be. See wireframe.html.

## Definition of done

```gherkin
Scenario: Pitch view shows appetite and no-gos
  Given the feature has an allowance and out of scope lines
  And the Playbook view is Pitch
  When I open the spec
  Then it shows the allowance as appetite and the out of scope lines as no-gos

Scenario: Missing field is not invented
  Given the feature has no migration notes
  And the Playbook view is RFC
  When I open the spec
  Then Migration and rollout says "Not stated"

Scenario: Required field holds the slice
  Given the team requires Rabbit holes in its Pitch view
  And the feature has none
  When the ready check runs
  Then it fails and names Rabbit holes

Scenario: Start without screens
  Given I start a new feature without screens
  When I reach the ready check
  Then there is no layout line
  And it requires a contract and a consumer example

Scenario: Default unchanged
  Given a team has never chosen a view
  When I export a spec
  Then it renders as today's Spec
```
