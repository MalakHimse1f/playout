# PL-374: The Brief wires replay their animation once when the board settles after load

Bug
Category: Minor bugs
Parent: PL-170
Serves: Better tools
Changes: Brief/wires

## Current behavior

Found by the PL-170 run and review (2026-12-06). The Brief wires replay their animation once when the board settles about a second after load (451 to 460 px wide), because the size is part of what decides a redraw. This predates PL-170.

## Desired behavior

A small size change after load redraws the wires without replaying the animation.

## Definition of done

```gherkin
Scenario: Board settles after load
  Given a feature's Brief has finished cards
  When the board width changes by a few pixels after load
  Then the wires redraw without the animation
```
