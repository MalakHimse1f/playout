# PL-324: Gemini loads .env files that the agent settings check does not count

Bug
Category: Moderate bugs
Parent: PL-316
Serves: Better tools
Changes: flow agent runs

## Current behavior

Found by the PL-316 run and review (2026-12-06). Gemini CLI loads `.gemini/.env` and `.env` files in the project and above it, which can set environment variables that change its settings. The agent settings check does not include them.

## Desired behavior

Files an agent loads that can change its tools or settings, .env files included, are checked and trusted like other agent settings, or kept out of the agent's start.

## Definition of done

```gherkin
Scenario: A clone with .gemini/.env
  Given a cloned project has a .gemini/.env file
  When the owner builds with Gemini
  Then Playout asks to trust it before Gemini starts
```
