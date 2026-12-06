# PL-325: The agent settings trust prompt shows only a Windows path and calls them shell commands

Bug
Category: UI/UX
Parent: PL-316
Serves: Better tools
Changes: Backlog/trust dialog

## Current behavior

Found by the PL-316 run and review (2026-12-06). The trust dialog lists agent settings files by path only, with backslashes on Windows (`.gemini\settings.json`), and gives no way to see the file's content. `playout trust` and the command-line hold text say Playout "runs these with a shell" even for agent settings.

## Desired behavior

Each settings file is shown with forward slashes and can be opened to read before trusting, and the wording says these are settings an agent loads.

## Definition of done

```gherkin
Scenario: Trust .gemini/settings.json
  Given a build needs an untrusted .gemini/settings.json
  When the trust dialog opens
  Then it shows .gemini/settings.json and offers to read it
  And it does not say it runs it with a shell
```
