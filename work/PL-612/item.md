# PL-612: Alone in the engineering seat, a person’s Decide picks can never become the choice

Bug
Category: Serious bugs
Serves: Better tools
Changes: Decide/decision canvas

## Current behavior

Found while fixing the Decide pick (2026-12-10). The owner of a Playout used by one person sits in the engineering seat. Every pick there goes in as a version on a comment and is backed by engineering. The two-backers rule then refuses the same person backing it for product ("You already backed this as engineering. Waiting for a second person to back product."), so the version never settles and the decision is never chosen. Each pick also opens a comment on the decision, and an open comment locks it: after switching to the product seat, that decision still cannot be chosen directly. Nothing on the Decide step says that a second person is needed, or that the product seat chooses directly. The lead seat, the owner's default, cannot back a version at all, so in a decision held by a comment a lead's pick only proposes, and an own answer an agent built out cannot become the choice without switching seats.

## Desired behavior

Lane (2026-12-10): “The trouble is that no seat seems to have absolute authority, which makes it impossible for a solo founder to use. So we need a seat type that has absolute authority.”

Decided 2026-12-10 for Lane (Lane may change it): a new seat, Owner, holds the authority of every other seat. Only the person running Playout on this machine can sit in it; a shared link offers only product and engineering, as before. In the Owner seat a pick, an agent-built own answer included, becomes the choice at once. A decision held by open comments can still be chosen: choosing settles those comments in the Owner's name, and they stay readable as history. Anything that waits for product and/or engineering (backing a version, settling it, ready checks, hand-off, exceptions, allowance, engineering decisions) the Owner completes alone. A browser that never picked a seat starts in Owner (it started in lead). A seat someone picked stays as picked; the seat picker offers Owner to switch to, described as “Decides alone. Picks become the choice.” The two-person rule between product and engineering is unchanged when they are different seats. Records with no Owner in them read as before.

The person running Playout can sit in the Owner seat. There, a pick on the Decide step is the choice at once, with no second backer, even when a comment holds the decision; the comment is settled by the Owner and stays readable. Every step that waits for product or engineering sign-off can be completed from the Owner seat alone. A new browser starts in the Owner seat. Product and engineering still need two distinct people to back a version.

## Definition of done

```gherkin
Scenario: The Owner's pick is the choice
  Given the person running Playout sits in the Owner seat
  When they pick an option of a decision on the Decide step
  Then that option is the choice

Scenario: A decision held by a comment
  Given an open comment holds a decision
  When the Owner picks an option of it
  Then that option is the choice
  And the comment is settled by the Owner and can still be read

Scenario: Picking an own answer an agent built out
  Given an agent built out an own answer as a version on a comment
  When the Owner picks it
  Then it is the choice

Scenario: Product and engineering still need two people
  Given one person backed a version as engineering
  When the same person backs it as product
  Then it is refused, waiting for a second person

Scenario: Only the person running Playout can be Owner
  Given someone joined through a shared link
  When they pick a seat
  Then Owner is not offered and cannot be taken

Scenario: Owner is offered in the seat picker
  Given the person running Playout sits in engineering
  When they open the seat picker
  Then Owner is offered with "Decides alone. Picks become the choice."
```
