# PL-566: The search tool tells the agent the Tavily key is in the "system keychain" on every platform, and nothing says how to save it

Bug
Category: UI/UX
Parent: PL-200
Serves: Better tools
Changes: Concept/Brief autopilot tools

## Current behavior

Found by the PL-200 run and review of PR #4 (2026-12-08). The "Brave Search, Tavily or Firecrawl" tool says Tavily connects with its key saved as "Playout Tavily" in the system keychain. On Windows the store is Windows Credential Manager. Nothing in the app says how to save the key or checks that the saved key works.

## Desired behavior

The tool names the store of the computer Playout runs on (macOS Keychain, Windows Credential Manager, or the Linux secret service) and says how to save the "Playout Tavily" key there. Once a key is saved, the tool row says one is found.

## Definition of done

```gherkin
Scenario: Key store named for the platform
  Given Playout runs on Windows
  When the owner reads the Brave Search, Tavily or Firecrawl tool
  Then it names Windows Credential Manager and how to save "Playout Tavily"

Scenario: Saved key is found
  Given a key is saved as "Playout Tavily"
  When the owner opens the autopilot tools
  Then the tool row says a Tavily key is found
```
