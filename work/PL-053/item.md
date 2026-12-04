# PL-053: Layout on a phone

UI refactor

## Intent

Depends on: PL-050 done. Runs in parallel with PL-051 and PL-054. One runner may take this item and PL-052 together. PL-055 uses it.

Today's Layout shows many devices and states on a desktop canvas. Make it phone first while desktop keeps the full canvas. One frame is in focus at a time and the person swipes between its states with a clear position. Device and pose are chosen in a bottom sheet with detents that lists the project's real devices and poses. Frames zoom with a pinch and return on double tap. A comment is pinned to a spot on the frame and written in a composer at the bottom that stays above the keyboard and never covers the pin. Check results and notes sit in regions that collapse. Comments and unsent drafts are kept. Nothing is hidden by the keyboard, toasts or safe areas; touch targets are at least 44 points; reduced motion is respected; light and dark use Playout's shared design tokens and motion. Desktop Playout and the phone app save the same repository files. Open Layout items PL-009 to PL-015, PL-020 and PL-021 overlap; consider them, and fix them here only where this redesign removes them.

## Definition of done

```gherkin
Scenario: Browse states
  Given a feature at Layout on a 390 point wide screen
  When the person swipes left or right on the frame
  Then they move between states of the chosen device and pose, and the position shows

Scenario: Pick a device and pose
  Given a project with more than one device and pose
  When the person opens the device sheet and picks one
  Then the frame shows that device in that pose, and the sheet rests at a middle and a full height

Scenario: Zoom
  Given a frame
  When the person pinches
  Then it zooms and pans smoothly and returns on double tap

Scenario: Comment on a spot
  Given a frame
  When the person long-presses a spot and writes a comment
  Then the comment is pinned there and saved, and the composer never covers the pin or its text

Scenario: Keep a draft
  Given an unsent comment
  When the person changes state, reloads or locks the phone
  Then the draft is there when they return

Scenario: Accessible in both themes
  Given light and dark, larger text and reduced motion
  When Layout is used
  Then every target is at least 44 points, text stays readable and motion is replaced by fades

Scenario: Desktop and shared files
  Given a comment made on the phone
  When desktop Playout opens the same feature
  Then it shows the comment, and the desktop canvas still does everything it did before

Scenario: Show evidence
  Given a disposable sample with a stand-in provider
  When the flow is verified
  Then the tests pass and screenshots show phone width in light and dark, portrait and landscape, and desktop width
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the finished work and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
