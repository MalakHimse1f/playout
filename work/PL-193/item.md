# PL-193: Autopilot research shows one coarse line instead of what it is reading

Bug

## Current behavior

Autopilot (PL-181) runs research as one worker, so the live list shows a single "Researching competitors…" line, not the step-by-step lines in the PL-181 wireframe ("Reading App Store reviews for YNAB"). The research doc (`docs/research/concept-autopilot-tools.md`) suggests parallel research workers per source. Found by the PL-181 run and review, 2026-12-05.

## Desired behavior

Research runs as parallel workers per source (competitors, App Store reviews, community posts), each reporting what it is reading now, under the same orchestrator.

## Definition of done

```gherkin
Scenario: Live research lines
  Given autopilot is researching a finance concept
  When the App Store worker reads reviews for YNAB
  Then the live list shows "Reading App Store reviews for YNAB"
```
