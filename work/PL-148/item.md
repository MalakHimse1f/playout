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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): trust is kept per project and per exact command text in `$PLAYOUT_HOME/trusted-commands.json`, not in `.playout/local.json`. A clone can carry a local.json (and local.json can hold check commands), so no file in the repository can grant trust. A pull that changes one command asks again for that command only.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): every command setting counts (`checks.setup`, `build`, `test`, `screens`, `allow`, and each folder's `setup`, `build` and `test`), and every runner goes through one check in `runCommand` (src/server/command.js), which refuses a command that is not trusted. Build agents are offered only trusted commands.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a settings save the owner makes in Playout (Settings, an applied set-up proposal, a restore) trusts the commands it adds or changes. Commands it leaves as they were keep whatever trust they had, so saving another setting after a pull does not trust the pulled commands.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): Playout asks when a build or a review starts in the app. A dialog lists the commands by their Settings names, with "Not now" and "Trust and build" (or "Trust and review"), and starts the job once they are trusted. A build from the phone is refused with a sentence saying to start one on the Mac, because the phone cannot show and trust them. The command line has `playout trust <dir>` (lists them) and `playout trust <dir> --yes` (trusts them). `playout attempt` needs `--trust` to run the sample's commands. An automatic review after an outside build waits until they are trusted.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a command setting that is not text (or an `allow` that is not a list of text) is refused when saved (400) and before a build or review (409, "Correct them in the project's settings, under Checks."). It is never shown as something to trust.

## Definition of done

```gherkin
Scenario: Clone with commands
  Given a cloned repo's playout.json has setup, build or test commands
  When the owner starts the first build
  Then Playout shows the commands and runs them only after the owner trusts them
```
