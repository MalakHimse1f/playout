# PL-054: Start builds on the Mac from a phone

Enhancement

## Desired behavior

Depends on: PL-050 done; starting waits only on it. Runs in parallel with PL-051, PL-052 and PL-053: PL-054 and PL-051 each work from the repository contract agreed in PL-049 and saved by PL-050, and neither waits on the other's code. PL-055 integrates their interfaces and puts the build button and progress in the app. If PL-047 has been decided by then, builds follow its answer about work trees and merging.

The phone app can ask the Mac to build a backlog item that is ready, follow the run and stop it. Agents run on the Mac in the item's registered repository and follow that repository's own rules (CLAUDE.md or AGENTS.md). How a run is started is chosen by the implementer from what works on this Mac.

```gherkin
Scenario: Only answered items
  Given an item with an open decision or no definition of done
  When a build is requested for it
  Then it is refused with the reason and nothing starts

Scenario: Start a build
  Given an answered item in a registered project
  When a request arrives with an explicit confirmation and the access key on that request
  Then agents start on the Mac in that project's repository following its rules
  And the item's status becomes In progress

Scenario: Follow a build
  Given a build is running
  When the app asks about it
  Then it gets each agent, its last activity and when, the branch and the run's state
  And when the run finishes the item's status becomes the repository's done status

Scenario: Stop a build
  Given a build is running
  When a confirmed Stop arrives with the access key
  Then the agents stop, the item goes back to its waiting status with a note, and nothing already committed is lost

Scenario: Not by accident
  Given a request without the key, without confirmation, for an unregistered project or naming a path outside the registered repository
  When it arrives
  Then it is refused, nothing starts, and the refusal is recorded with the time, the reason and the asking device

Scenario: One at a time
  Given an item already building, or the Mac at its limit of running builds
  When another build is requested
  Then it is refused with the reason and the running builds continue
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: End to end on a throwaway repository
  Given a throwaway repository with a tiny answered item and a stand-in agent
  When a build is requested, followed and allowed to finish
  Then the stand-in makes the change on a branch, progress shows each agent's last activity, and the item reaches done

Scenario: Each refusal
  Given each refusal case above
  When it is tried
  Then it is refused, nothing starts and the record shows it

Scenario: Stop
  Given a stand-in build running in a throwaway repository
  When Stop is sent
  Then no agent process is left running and the item is back to waiting with a note

Scenario: Test without touching real work
  Given stand-in agents and throwaway repositories
  When the work is verified
  Then the tests pass
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the finished work and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
