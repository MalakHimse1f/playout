# PL-527: The server sends the list of stages each job ran, and the page uses it

Enhancement
Category: Enhancements
Parent: PL-373
Serves: Better tools
Changes: flow stage reports

## Desired behavior

Found by the PL-373 run and review (2026-12-06). The page works out which stages a job ran from the server's stage end reports, so a future job kind that finishes a middle stage without an end report would show that stage not run. The server sends an explicit list of the stages each job ran, live and in the job's saved result, and the page marks stages done from that list.

```gherkin
Scenario: The page marks done the stages the server lists
  Given a job ran Ground and Facts and waited before Decisions
  When the job ends and the server sends the stages it ran
  Then the page marks Ground and Facts done and Decisions not done
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: A stage without an end report is still done when listed
  Given a job finishes a middle stage without sending its end report
  And the server lists that stage among the stages the job ran
  When the page shows the job, live and after a reload
  Then that stage is shown done
```
