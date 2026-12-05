# PL-034: Verify parallel builders and stop recovery with real agents

Enhancement
Category: Serious bugs
Serves: Better tools
Changes: flow parallel builders

## Desired behavior

```gherkin
Scenario: Watch parallel builders
  Given a slice has independent released orders and multiple real builders are enabled
  When the owner builds the slice
  Then the builder rows show the active agents working concurrently and identify their orders
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Stop after edits
  Given a real parallel build has changed tracked code and the repository also contains the owner’s uncommitted edits
  When the owner stops the build
  Then the unfinished builder changes are recoverable on the saved branch and the working tree is back at the last commit plus the owner’s original edits
```
