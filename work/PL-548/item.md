# PL-548: A concept assumption that affects the whole product reaches the items

Enhancement
Category: Enhancements
Parent: PL-222
Serves: Better tools
Changes: flow concept backlog

## Desired behavior

Found by the PL-222 run and review (2026-12-06). A concept assumption that affects the whole product, such as the audience, lands on no item, so nobody building an item sees it. It could go on the first item or into a shared note that every item links to.

```gherkin
Scenario: A product-wide assumption is not lost
  Given a concept with an assumption about the audience
  When its backlog items are written
  Then the assumption is on the first item or in a shared note every item links to
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: A product-wide assumption is not lost
  Given a concept with an assumption about the audience
  When its backlog items are written
  Then the assumption is on the first item or in a shared note every item links to
```
