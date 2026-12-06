# PL-323: An agent picked outside routing stops with an error instead of asking to trust its settings

Bug
Category: Moderate bugs
Parent: PL-316
Serves: Better tools
Changes: flow agent runs

## Current behavior

Found by the PL-316 run (2026-12-06). The up-front trust prompt for agent settings appears only when the project's routing or a build's crew names an ACP agent. An ACP agent picked elsewhere (a feature's discovery crew, an ad hoc ask) stops with an error naming the files instead of showing the trust dialog.

## Desired behavior

Any agent start that needs trust shows the same trust dialog first.

## Definition of done

```gherkin
Scenario: Discovery crew uses Gemini
  Given a project with an untrusted .gemini/settings.json
  And a feature's discovery crew names Gemini
  When discovery starts
  Then the trust dialog lists .gemini/settings.json
```
