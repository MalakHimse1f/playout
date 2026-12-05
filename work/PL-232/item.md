# PL-232: Ask the agent to reorder the backlog any way, and keep backlog rules the agent follows when it adds items

Enhancement
Category: New features
Serves: Better tools
Changes: Project page/backlog heading

## Desired behavior

Lane, 2026-12-05: "I'd like the Playout backlog (the actual product, not the one dictating the order in which we build it) to allow the user to ask the agent to reorder the backlog in ANY manner, and support a method of creating rules the agent reads when adding items to it. The user should also be able to reorder it manually. The user should also have UI to sort, filter and group the backlog."

Depends on PL-233, whose order write this item uses. Today agents only append rows at the end (`appendRows` in `src/server/concept-backlog.js` and `src/core/adopt.js`).

Reorder from plain words. The person writes any request, such as "bugs first, smallest first" or "group by area, then by priority". One agent run reads every row, each item's summary and the rules, and returns the full new order with a short reason for each row it moved. Playout refuses a reply that drops, adds or repeats an ID and asks the agent once more. Nothing is written until the person applies the preview. Apply writes through PL-233's order write from the revision the agent read. One Undo puts the previous order back until the order changes again, and it is refused if rows were added or removed since.

Backlog rules. The rules live in BACKLOG.md itself, so outside agents that read the backlog see them too. Proposed change to docs/REPOSITORY-FORMAT.md section 2, one bullet: "An optional `## Rules` section between How this works and the table holds the team's rules for ordering and filing items, one list line each, in plain words. Every agent that adds, files or reorders items reads it first and follows it. A client writes it only when a person edits the rules, and keeps every other byte." Every Playout agent that adds or reorders rows gets the rules in its prompt: Make a backlog from a concept, import (PL-056), this reorder, and PL-199 when it is built. A new item lands where the rules put it, never above an item it waits on (PL-222). With no rules, items are still added at the end. Format rules for writing items stay with PL-206.

Example, this repository's own rule: serious bugs, then UI and UX issues, moderate bugs, enhancements, new features, minor bugs; smallest first within each.

```gherkin
Scenario: Reorder from a request
  Given the backlog has 40 items in no clear order
  When I ask "bugs first, smallest first" and apply the preview
  Then BACKLOG.md lists every Bug before other types, smallest first by the agent's reading
```

## Desired user experience and UI

The Backlog section's heading row gets two buttons: Ask to reorder and Rules. Ask to reorder opens a one-line composer with Preview order. While the agent works the card shows the shared working indicator and Stop, and the job is in Agent activity. The preview replaces the list: "14 of 40 moved", each moved row with "up 6" or "down 2" and its reason, unmoved rows dimmed. Buttons: Apply order, Ask differently, Cancel, and a "Keep this as a rule" box. After apply, the heading row shows "Reordered by the agent at 4:12 pm" with Undo, not only a toast (see PL-202).

Rules opens a sheet with the rules as editable lines, Save and "Saved in BACKLOG.md under Rules. Agents read these when they add or reorder items." Make a backlog's confirm sheet shows where each new item will go and which rule put it there. Visitors see rules and order but cannot change them. See wireframe.html.

## Definition of done

```gherkin
Scenario: Preview writes nothing
  Given the backlog has 40 items
  When I ask "group by area, then by priority" and see the preview
  Then BACKLOG.md is unchanged and each moved row shows how far it moved and why

Scenario: Apply and undo
  Given I applied an agent's new order
  When I choose Undo in the Backlog heading
  Then BACKLOG.md is byte for byte as before the reorder

Scenario: The file changed after the preview
  Given an agent added a row while the preview was open
  When I choose Apply order
  Then nothing is written and the preview says to ask again

Scenario: Rules are kept with the backlog
  Given I add the rule "Bugs go above every other type"
  When I save the rules and reload
  Then BACKLOG.md has a Rules section with that line and the checker still passes

Scenario: New items follow the rules
  Given the rules say "Concept items go after every Bug"
  When I write a backlog from a concept
  Then the new rows sit right after the last Bug row
  And the confirm sheet named that rule before I wrote them
```
