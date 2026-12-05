# PL-196: Refactor UI/UX: research how others do a feature and where ours breaks convention

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

A project with an existing codebase gets a new option, **Refactor UI/UX**, next to New feature. The person describes the feature they want to refactor (for example "onboarding" or "the transaction list"). Research agents then: capture screenshots of the current feature from the person's app (from the running app or its screens, with the person's go-ahead), find how other apps do the same thing (common and accepted UI and UX patterns), and say where the current version breaks convention and what makes each competitor's version different. Screens of other apps come from Mobbin (Lane has a subscription) or a similar library, or from the web. Before research starts, the agent checks whether it has access to Mobbin (or the chosen library); without access it tells the person, suggests signing up for the best result, and asks whether to sign up or continue with web sources only. Nothing is bought or signed up by the agent. Results are written to the feature as a refactor research file plus collected images (sources and links kept), ready for the refactor board (PL-197).

```gherkin
Scenario: Start a refactor
  Given a project with an existing codebase
  When I choose Refactor UI/UX and describe "onboarding"
  Then research starts and shows what it is doing now
```

## Desired user experience and UI

Home and project pages: **Refactor UI/UX** beside New feature. A short form: which feature, what bothers you (optional), which library (Mobbin suggested). A preflight card: "Mobbin: connected" or "Mobbin: no access. Sign up for the best examples, or continue with web sources." with two buttons. Then a live progress list like autopilot's ("Capturing your onboarding screens", "Finding onboarding flows on Mobbin", "Comparing 8 apps"). See wireframe.html.

## Definition of done

```gherkin
Scenario: Start a refactor
  Given a project with an existing codebase
  When I choose Refactor UI/UX and describe "onboarding"
  Then research starts and shows what it is doing now

Scenario: No Mobbin access
  Given the agent has no access to Mobbin
  When I start a refactor
  Then Playout says Mobbin is not available, suggests signing up, and asks whether to continue with web sources
  And research does not start until I choose

Scenario: Research output
  When research finishes
  Then the feature has screenshots of the current version, examples from other apps with their sources, the patterns found, and where the current version breaks convention
```
