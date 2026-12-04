# PL-052: Decide on a phone

UI refactor

## Intent

Depends on: PL-050 done and PL-048 done. Runs in parallel with PL-051 and PL-054. One runner may take this item and PL-053 together. PL-055 uses it.

Today's Decide is drawn for a desktop, with option cards and their drawings side by side. Make it phone first while desktop keeps everything it does. One decision is in focus at a time and the person swipes between decisions with a clear position. Each option is a card with its cost; its drawing opens in a bottom sheet with detents and can be pinched to zoom, drawn in the project's real devices and poses. The question's longer context and the costs sit in regions that collapse. Write your own answer and the option note (PL-048) use a composer pinned above the keyboard. Choices and unsent drafts are kept. Nothing is hidden by the keyboard, toasts or the device's safe areas; touch targets are at least 44 points; reduced motion is respected; light and dark use Playout's shared design tokens and motion. Desktop Playout and the phone app save the same repository files. Open phone bugs PL-014 and PL-016 overlap; fix them here only where this redesign removes them.

## Definition of done

```gherkin
Scenario: One decision in focus
  Given a feature at Decide on a 390 point wide screen
  When the person opens Decide
  Then one decision fills the screen with its question, options and costs readable, and the choice is made with one hand

Scenario: Move between decisions
  Given several decisions
  When the person swipes left or right
  Then the next or previous decision comes into focus and the position shows, for example 2 of 5

Scenario: Look at an option's drawing
  Given an option with a drawing
  When the person taps it
  Then the drawing opens in a bottom sheet that rests at a middle and a full height, zooms with a pinch, returns on double tap and closes with a swipe down

Scenario: Write an answer with the keyboard open
  Given the keyboard is open
  When the person writes their own answer or a note
  Then the field, the Save control and the decision's question stay visible above the keyboard and clear of toasts

Scenario: Keep a draft
  Given an unsent answer or note
  When the person leaves Decide, reloads or locks the phone
  Then the draft is there when they return

Scenario: Accessible in both themes
  Given light and dark, larger text and reduced motion
  When Decide is used
  Then every target is at least 44 points, text stays readable and motion is replaced by fades

Scenario: Desktop and shared files
  Given a decision answered on the phone
  When desktop Playout opens the same feature
  Then it shows the answer, and desktop Decide still does everything it did before

Scenario: Show evidence
  Given a disposable sample with a stand-in provider
  When the flow is verified
  Then the tests pass and screenshots show phone width in light and dark and desktop width
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the finished work and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
