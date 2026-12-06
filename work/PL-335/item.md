# PL-335: The trust dialog doesn't say a moved folder or another clone asks again, and names agents the project doesn't use

Bug
Category: UI/UX
Parent: PL-327
Serves: Better tools
Changes: All screens/trust dialog

## Current behavior

Found by the PL-327 run and review (2026-12-06). Since PL-327 agent settings trust belongs to one repository, but the trust dialog's footer still says only that it asks again "if any of them changes, for example after a pull". It does not say that another clone of the same file, or moving or renaming the repository's folder, also asks again. It also names Gemini, Antigravity and Kiro even when the project uses another agent, such as opencode-acp.

## Desired behavior

The footer says trust belongs to this repository and asks again for a copy elsewhere or a moved folder, and it names only the agents that load the listed files.

## Definition of done

```gherkin
Scenario: Trust dialog for an opencode project
  Given a project whose agent is opencode-acp has an opencode.json
  When the trust dialog opens
  Then it says trust is for this repository and a copy elsewhere or a moved folder asks again
  And it does not name Gemini, Antigravity or Kiro
```
