# PL-109: Nothing links a feature decision to a backlog question

Bug

## Current behavior

Decision-level links work only when record.json is edited by hand, and Decide can draw a feature decision that copies a linked item's D-NN question without linking it, giving two copies with no conflict. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

When Decide draws a decision that matches a linked item's D-NN question, it links it instead of copying, and people can link one by hand.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a new link, drafted or by hand, gets authority `backlog`, because the question was born in the item and section 8 keeps such a question in its D-NN only. The feature keeps its drafted decision (options, costs, drawings) with the link, as PL-106 reads it.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): Decide links only an Open, readable D-NN of the item the feature itself links, that no decision in the project links yet and that is not Playout's `Authority: record` view. It matches an explicit reference in the decision's words first (`D-03` or `<ID> D-03`; one that names two files or a file it cannot link links nothing, and the title is not tried instead), then a title equal to the file's title or question once case and punctuation are left aside. Two candidates, or two drafted decisions for one file, link nothing, and a decision the feature chose already is not linked. The matching runs in saveRecord for every save of a `decisions` stage, under the project lock.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): `options` maps a letter only to the one option whose name is the file option's whole text or its label before the first period, never two letters to one option. Unmapped letters are left out of the map, so an answer with one shows the existing "maps no option" conflict; the decision card says beforehand which letters map no option.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): linking by hand is a quiet "Link to a backlog question" button on an unlinked decision's card, shown only when the feature's item has an Open, unlinked D-NN; it opens a chooser of those files. A linked card has "Unlink". The route is `PUT /api/projects/:p/features/:f/decisions/:d/link` with the record revision as `base` (docs/BACKLOG-API.md).

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it), after review: a person's unlink is kept in the record as `unlinked: [{ decision, repo, item, file }]` keyed by decision id, and Decide never links that pair again; linking it again by hand clears it. A redraw keeps every link (by hand or drafted) whose decision id is still drafted, its letter map cut to the options still there, so a D-NN answered meanwhile keeps answering it; the link of a decision no longer drafted is dropped and the log's `stage` line says so (`dropped`). Linking and unlinking need the seat that chooses (product, the lead as product, or the agent) and are refused while the decision is held (hand-off, open or settled comment), as a choice is.

## Definition of done

```gherkin
Scenario: Matching question is linked not copied
  Given a feature links a backlog item with an Open D-NN question
  When Decide drafts the same question
  Then the feature decision is linked to that D-NN file
```

Also (PL-106, 2026-12-05): a link with authority backlog now needs `options: { "<letter>": "<option id>" }` mapping the D-NN file's letters to the feature's options; links this item creates must write that map, or every answer shows the "maps no option" conflict.
