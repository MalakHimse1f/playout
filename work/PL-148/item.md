# PL-148: A cloned project's commands run without asking

Bug
Category: Serious bugs
Parent: PL-092
Serves: Better tools
Changes: flow command trust

## Current behavior

When a cloned repo already has `.playout/playout.json`, Playout opens it as an existing project and runs its `checks.setup`, build and test commands with a shell on the first build without asking (`src/server/store.js` ~384). The server also never checks that `checks.setup` is a string (`http.js` ~250). Found by the PL-092 review, 2026-12-05.

## Desired behavior

The first time Playout would run commands it didn't see the owner set on this Mac, it shows them and asks the owner to trust them; malformed command settings are refused with a message.

## Definition of done

```gherkin
Scenario: Clone with commands
  Given a cloned repo's playout.json has setup, build or test commands
  When the owner starts the first build
  Then Playout shows the commands and runs them only after the owner trusts them
```
