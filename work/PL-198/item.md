# PL-198: The refactored version on the board, explained with arrows and stickies, changeable from Ask

Enhancement
Category: New features
Blocks: PL-199
Serves: Better tools
Changes: Refactor board/Refactored area

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

After research, the board gains a distinct **Refactored** area: the person's feature redrawn as wireframes (Layout's grayscale wireframes, including the scroll and motion behaviors from PL-195), with stickies and curved arrows explaining how the refactored feature works and which finding or example each change comes from. Current and refactored can be compared side by side. Ask on the board can change the refactor ("keep the email step", "make the hero collapse") and the agent reworks it live, marking the parts it is working on as on the concepts canvas (PL-184), and reloads them when done. The refactored wireframes are real layout data, so they flow into Spec and sizing like any feature's layouts.

```gherkin
Scenario: Refactored area
  Given refactor research is done
  When the refactor is drawn
  Then the board shows a Refactored area with wireframes and stickies linked by arrows to the parts they explain
```

## Desired user experience and UI

A framed area labeled "Refactored" beside "Yours" on the board, device frames with wireframes, stickies ("Value first: the plan preview comes before sign-up") with arrows to the wireframe parts. A toggle "Compare with yours" aligns current and refactored screens in two rows. Ask panel opens over the board. See wireframe.html.

## Definition of done

```gherkin
Scenario: Refactored area
  Given refactor research is done
  When the refactor is drawn
  Then the board shows a Refactored area with wireframes and stickies linked by arrows to the parts they explain

Scenario: Ask for a change
  Given the refactored onboarding on the board
  When I ask "keep the email step"
  Then the affected wireframes show they are being worked on and update when the change lands

Scenario: Real layout data
  When the refactor is drawn
  Then its wireframes are stored as layout data the Spec step can use
```
