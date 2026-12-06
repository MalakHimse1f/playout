# PL-537: Raw HTML in agent text still reaches a written item.md

Bug
Category: Minor bugs
Parent: PL-528
Serves: Better tools
Changes: flow backlog write

## Current behavior

Found by the PL-528 run and review (2026-12-06). Raw HTML in the agent's text, such as `<h2>`, is written into item.md as it is. Playout's checker ignores it, but GitHub renders it, so the item reads differently there.

## Desired behavior

Write turns raw HTML in agent text into plain text (or escapes it) before it goes into item.md, so the item reads the same in Playout and on GitHub.

## Definition of done

```gherkin
Scenario: An agent's HTML tag is not rendered in a written item
  Given a proposed item whose agent text contains "<h2>Extra</h2>"
  When the person writes the proposal
  Then the item.md holds no raw "<h2>" tag
```
