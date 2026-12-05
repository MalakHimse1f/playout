# PL-105: Open linked backlog questions don't mark Decide as waiting

Bug

## Current behavior

Decide's step status ignores open linked D-NN questions, so an open backlog question does not show Decide as needing the person. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

Decide shows as needing the person while any linked D-NN question is open.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): every D-NN file whose Status says Open counts, in every item the feature links (its own link and each decision-level link). That includes a malformed file that says Open and a conflict, since each still waits on a person. A file the feature itself links with authority "record" is left out: it is answered in Playout, nothing rewrites its Status until PL-107, and Decide's own decision checks already say whether it waits (changed after review, 2026-12-05). It counts before the feature's own facts and decisions, so Decide needs the person even when it has no facts yet. The desktop reads it from the backlogs it already holds; `GET /backlog` rows now say `open` on each decision.

## Definition of done

```gherkin
Scenario: Open linked question marks Decide
  Given a feature links an Open D-NN question
  When the person opens the project
  Then Decide shows as needing them
```
