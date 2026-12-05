# PL-109: Nothing links a feature decision to a backlog question

Bug

## Current behavior

Decision-level links work only when record.json is edited by hand, and Decide can draw a feature decision that copies a linked item's D-NN question without linking it, giving two copies with no conflict. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

When Decide draws a decision that matches a linked item's D-NN question, it links it instead of copying, and people can link one by hand.

## Definition of done

```gherkin
Scenario: Matching question is linked not copied
  Given a feature links a backlog item with an Open D-NN question
  When Decide drafts the same question
  Then the feature decision is linked to that D-NN file
```

Also (PL-106, 2026-12-05): a link with authority backlog now needs `options: { "<letter>": "<option id>" }` mapping the D-NN file's letters to the feature's options; links this item creates must write that map, or every answer shows the "maps no option" conflict.
