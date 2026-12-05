# PL-033: Decide how outside submissions reach another machine

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): Agents on other machines submit reports and order updates directly through the key-protected share link that PL-051 built, so nobody copies files by hand. Without the key nothing is accepted.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): The agent sends the share link's key in an `x-playout-key` header on each request, as phone builds do (PL-054), with no join step; a joined session's cookie and the owner on the Mac are accepted too. Submissions are capped by size (64 KB a body, 4000 characters a field, as the files are read) and by count (500 waiting files a project, the most Playout reads), not by a per-sender rate. `playout report` gets no `--to <share-url>` option: a share link names no project or feature, so curl is documented instead (docs/BACKLOG-API.md section 10).

The question was: Should users on other machines keep sharing their report and update files themselves, or should Playout let them submit those directly?

```gherkin
Scenario: Review an outside handoff
  Given an outside agent on a different machine has a report or order update
  When the agent follows the chosen submission workflow
  Then the report or update reaches the intended Playout project
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Verify both kinds of submissions
  Given an agent on another machine submits a wrong-line report and an order update
  When the owner opens the project
  Then both submissions appear on the intended order through the chosen workflow
```
