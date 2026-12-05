# PL-196: Refactor UI/UX: research how others do a feature and where ours breaks convention

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

A project with an existing codebase gets a new option, **Refactor UI/UX**, next to New feature. The person describes the feature they want to refactor (for example "onboarding" or "the transaction list"). Research agents then: capture screenshots of the current feature from the person's app (from the running app or its screens, with the person's go-ahead), find how other apps do the same thing (common and accepted UI and UX patterns), and say where the current version breaks convention and what makes each competitor's version different. Screens of other apps come from Mobbin (Lane has a subscription) or a similar library, or from the web. Before research starts, the agent checks whether it has access to Mobbin (or the chosen library); without access it tells the person, suggests signing up for the best result, and asks whether to sign up or continue with web sources only. Nothing is bought or signed up by the agent. Results are written to the feature as a refactor research file plus collected images (sources and links kept), ready for the refactor board (PL-197).

```gherkin
Scenario: Start a refactor
  Given a project with an existing codebase
  When I choose Refactor UI/UX and describe "onboarding"
  Then research starts and shows what it is doing now
```

## Desired user experience and UI

Home and project pages: **Refactor UI/UX** beside New feature. A short form: which feature, what bothers you (optional), which library (Mobbin suggested). A preflight card: "Mobbin: connected" or "Mobbin: no access. Sign up for the best examples, or continue with web sources." with two buttons. Then a live progress list like autopilot's ("Capturing your onboarding screens", "Finding onboarding flows on Mobbin", "Comparing 8 apps"). See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): a refactor is an ordinary feature (kind "improvement", titled "Refactor <feature>") with its run in `refactor/run.json`, shown on the Brief canvas where autopilot's live list is. Home has no New feature button, so home's Refactor UI/UX goes to the project (asking which one when several have a folder) and opens the form there. The form needs the running app's address or uploaded screenshots: entering the address is the go-ahead to capture it, and research is only worth running against real screens.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Mobbin is checked the way docs/research/refactor-ui-research-tools.md recommends: Playout is the MCP client of https://api.mobbin.com/mcp under the owner's connection, read from the OS credential store as "Playout Mobbin" (Keychain, Windows Credential Manager or the system keyring), then initialize, the authenticated tools/list and one standard search with limit 1. The token never reaches an agent, a file or a log; agents get the flows Playout found as evidence. The card shows Mobbin's own words and offers Continue with web sources, Sign up / See plans, Connect Mobbin and Recheck access; research waits for one of them. Connect Mobbin opens Mobbin's integration page for now: signing in to Mobbin from inside Playout (OAuth into the credential store) is PL-213.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): capture drives the Chrome-family browser Playout already finds for screenshots over the DevTools protocol, headless and in a throwaway profile, instead of adding Playwright as a dependency. A capture agent reads the code and writes the plan (states and clicks, kept in `refactor/capture.json`); Playout runs it. A page that shows nothing is reported as not captured.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): the run is capture, then Mobbin flows and web examples alongside the conventions (NN/g, HIG, Material, WCAG, Baymard), then image collection, then one comparison agent that opens every screenshot. It writes `refactor/research.md`, `findings.json` (the structured findings PL-198 can build on), `images/` and `board.json` in PL-197's shape. Example images are downloaded into the project's `refactor/images/` with their source links (Mobbin's image links expire after 30 days); `refactor/` stays out of the project's git, as it is today, so images of other apps are not shared further without permission. A step without an image keeps its link and shows as a source card.

## Definition of done

```gherkin
Scenario: Start a refactor
  Given a project with an existing codebase
  When I choose Refactor UI/UX and describe "onboarding"
  Then research starts and shows what it is doing now

Scenario: No Mobbin access
  Given the agent has no access to Mobbin
  When I start a refactor
  Then Playout says Mobbin is not available, suggests signing up, and asks whether to continue with web sources
  And research does not start until I choose

Scenario: Research output
  When research finishes
  Then the feature has screenshots of the current version, examples from other apps with their sources, the patterns found, and where the current version breaks convention
```
