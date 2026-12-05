# PL-106: A decision answered in its backlog file still blocks the Spec gate

Bug

## Current behavior

A feature decision whose answer lives in its linked D-NN file still blocks the Spec gate and pipeline, because nothing maps D-NN letters to the feature's options. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

A decision answered in its linked D-NN file counts as answered for the feature, through a mapping from the file's letters to the feature's options.

## Definition of done

```gherkin
Scenario: Backlog answer unblocks the spec
  Given a feature decision linked to a D-NN file with authority backlog
  When the D-NN file is answered
  Then the feature's Spec gate treats that decision as answered
```
