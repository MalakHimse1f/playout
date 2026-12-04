# PL-048: Write your own answer in Decide

Enhancement

## Desired behavior

```gherkin
Scenario: Answer a decision while its drawings load
  Given the text of a Decide decision is visible
  When the user selects Write your own while the option wireframes are drawing
  Then they can write and save an answer as their choice

Scenario: Add context to a proposal
  Given the user wants to choose a proposed option
  When they add a short note and confirm the choice
  Then the proposal and note are saved together

Scenario: Carry the custom choice forward
  Given a custom answer is saved in Decide
  When the user continues to Scope, Layout, Spec and Backlog
  Then all four use the custom answer text in place of any proposal
  And Scope estimates its cost and labels it as estimated
  And Layout draws the states described by the answer

Scenario: Recover an unsent draft
  Given the user has typed an unsent answer or note
  When they reload Decide
  Then the unsent draft is restored

Scenario: Handle a concurrent change
  Given someone else saved a newer choice while the user was editing
  When the user tries to save their answer or note
  Then Playout shows the conflict and preserves both the newer choice and the unsent draft
```

## Desired user experience and UI

Show **Write your own** with the decision text and keep it available while the drawings load. Make the answer and optional note easy to find from the choice controls, with clear feedback for invalid input or a newer choice. Use Playout’s existing design and motion on desktop and phone in both themes.

## Definition of done

```gherkin
Scenario: Use a custom answer like any other choice
  Given a product or engineering seat can make a proposed choice
  When they save a custom answer and reload or share the decision
  Then it follows the same seat permissions and appears in the saved choice, decision log and shared view
  And it can be revised or undone through the usual controls

Scenario: Validate and safely render input
  Given someone enters a custom answer or optional note
  When they submit text and view the saved result
  Then an empty or whitespace-only answer and excessive input are rejected with a clear reason
  And an empty note is treated as absent
  And Markdown and HTML characters are escaped wherever user text is rendered

Scenario: Choose an answer through HTTP or the CLI
  Given a feature created before this change has existing decisions
  When a caller opens it or submits a choice through HTTP or the CLI
  Then existing choices still work and both interfaces accept a valid custom answer
  And --auto still selects proposed options
  And concise user docs explain how to choose a custom answer or add a note

Scenario: Show evidence for the full flow
  Given the existing tests and a disposable sample with a stand-in provider
  When the implementation is verified with the tests and a headless walkthrough
  Then the tests pass and the walkthrough shows writing an answer, reloading and Scope using that answer
  And screenshots show the flow on desktop and phone in light and dark themes

Scenario: Pass the implementation review
  Given the implementing orchestrator presents the finished flow and evidence to three judges
  When each judge reviews usability, fit with Playout’s design and motion, and reliable use by people and agents
  Then each of those three criteria receives at least two approvals
```
