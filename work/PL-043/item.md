# PL-043: Verify live Layout comments and notes with a real agent

Enhancement
Category: Minor bugs
Serves: Better tools
Changes: flow Layout comments

## Desired behavior

```gherkin
Scenario: Redraw from a comment
  Given Layout is open and a person comments on a visible change to one part
  When a real agent answers and redraws that part
  Then the open Layout shows the answer and changed drawing without a reload
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Keep behavior a drawing cannot show
  Given the person comments that an avatar and title bar should shrink on scroll
  When the real agent replies that this cannot be shown in the drawing
  Then the original wording becomes a spec note in the affected orders and brief, and handoff remains available
```
