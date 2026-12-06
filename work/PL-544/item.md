# PL-544: A proposed feature card's spec link is labelled with a file path but opens the spec rendered from the record

Bug
Category: UI/UX
Parent: PL-222
Serves: Better tools
Changes: Backlog/item list

## Current behavior

Found by the PL-222 run and review (2026-12-06). On the Backlog step, a proposed feature item's spec link is labelled with the path .playout/features/<id>/out/spec.md, but it opens the spec rendered from the record at the item's revision, which can differ from that file.

## Desired behavior

The link's label says what it opens: the spec at the item's revision, not a file path it does not open.

## Definition of done

```gherkin
Scenario: The spec link names what it opens
  Given a proposed feature item on the Backlog step
  When the person reads the item's spec link
  Then the label names the spec at the item's revision
  And it does not show the path .playout/features/<id>/out/spec.md
```
