# Concept autopilot tools

Tested December 5, 2026, on a US personal-finance concept. Start with public web search, a small set of source collectors, and a Playout-owned research and design workflow. Ship two meaningfully different concepts when the evidence supports both. Give each a standalone clickable prototype and a matching spec.

| Name | Kind | Step | Cost / key | Default | Why |
| --- | --- | --- | --- | --- | --- |
| Native web search + direct page fetch | CLI capability + HTTP | Research | Existing agent access / no extra key | Yes | Finds current competitors, official docs, and indexed discussions. |
| Apple Search + customer-review RSS | Public HTTP | Research | Free / no key | Yes, for iOS | Gave review text, ratings, dates, and IDs for all nine named apps. |
| Playout research and assumptions workflow | Built-in guidance | Research, Decide | No extra cost or key | Yes | Drives the evidence pass, records assumed answers, and keeps claims traceable. |
| Anthropic frontend-design + Playout prototype and spec | Skill + existing flow | Layout, Visual direction, Spec | No extra cost or key | Yes | Gives each concept an intentional visual direction and a shared path to export. |
| Playwright | Local browser library / CLI | Prototype check | Free / no key | Yes, if available | Checks the actual controls and the displayed results. |
| Google Play listings / Python scraper | Public HTTP / community library | Research | Free / no key | No | Listings help confirm coverage. Scraped reviews add Android evidence but depend on an undocumented endpoint. |
| Hacker News Algolia | Public HTTP | Research | Free / no key | No | Good for finding niche tools and open-source alternatives. |
| Jina Reader | Hosted HTTP | Research | Anonymous free tier / no key | No | Useful when normal page extraction is messy and the user accepts another service. |
| Samber deep-research / PM Jobs-to-be-Done / Superpowers | Skills | Research, Decide | Free text / no key | No, full packs | Tested selected methods. Full packs add workflows, license limits, or user approval steps. |
| Impeccable | Skill | Visual direction, Prototype check | Free / no key | No | Useful for a focused design pass. The full workflow has extra setup and decision steps. |
| Brave Search / Tavily / Firecrawl | API or MCP | Research | Keyed free allowances or paid usage | No | Add only where native search or direct extraction consistently falls short. |
| Product Hunt / Reddit API | API | Research | Account and approved access | No | Possible niche discovery or discussion access with the appropriate terms. |
| Figma MCP | Hosted or desktop MCP | Design reference | Figma account / plan limits | No | Useful when the owner already has a relevant Figma file. |

Default here means inside a Concept run where web research is enabled. The current Playout web mode is available through Claude Code and Codex. Its research adapters restrict shell and file tools, and the project can keep web research off. Keep those boundaries. Use approved Playout-owned HTTP collectors to hand evidence to any selected agent, including Gemini/Antigravity, OpenCode, Cursor, or Pi. Without a search-capable route or configured search provider, report which sources were covered and mark the rest as assumptions. [Playout Concept docs](../../README.md:47), [web research routing](../../src/server/stage.js:449), [Codex adapter](../../src/server/runner/adapters/codex.js:16), [Claude adapter](../../src/server/runner/adapters/claude.js:19).

## Candidate test notes

### Native web search and plain HTTP

Claude Code exposes WebSearch/WebFetch in Playout and Codex exposes live web search. Playout can retrieve public URLs with a bounded, read-only HTTP client and pass text and provenance to the agent. No user interview. Provider access and site terms apply.

This Codex session’s web search found product docs, community requests, and smaller forecasters. Plain HTTP loaded both the Simplifi and PocketSmith help pages. Simplifi’s raw HTML was about 176 KB with substantial page code. A DuckDuckGo HTML endpoint returned a human challenge, so it gave no usable keyless search fallback. The current Playout adapter behavior was inspected in source. [Playout provider notes](../../README.md:108), [Simplifi projected cash flow](https://support.simplifi.quicken.com/en/articles/3357429-using-projected-cash-flow), [PocketSmith scenarios](https://www.pocketsmith.com/plan-ahead/what-if-scenarios/).

### Apple Search and App Store review RSS

Resolve a competitor with iTunes Search, confirm the name and seller, then fetch its storefront-specific review RSS by numeric ID. Public HTTP, no interview. This is an Apple feed with no open license established for review text. Store short paraphrases, dates, and links.

Page one returned 50 dated reviews per named app, 450 total, including 240 rated 1–3 stars. Monarch pages 2 and 10 returned 50 each. Page 11 returned HTTP 400. Page-one dates varied from a week for Rocket Money to several years for Toshl. Use date cutoffs, deduplicate by review ID, and keep the sample’s storefront visible. Apple’s developer review API is for reviews of apps an account manages. [Search documentation](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/), [live YNAB feed](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1010865877/sortby=mostrecent/json), [Monarch pagination probe](https://itunes.apple.com/us/rss/customerreviews/page=10/id=1459319842/sortby=mostrecent/json), [App Store Connect customer reviews](https://developer.apple.com/documentation/appstoreconnectapi/customer-reviews).

### Google Play public listings

Fetch or open the public URL with a package ID and known locale. Free, no key or interview. Google’s terms and author rights apply.

US English YNAB, Monarch, and Spendee all returned HTTP 200 with listing text and some review content. Each HTML response was about 1.3 MB, with related apps mixed in. Good for app identity and a few review leads. Use the scraper only when structured Android sampling matters. [YNAB](https://play.google.com/store/apps/details?id=com.youneedabudget.evergreen.app&hl=en_US&gl=US), [Monarch](https://play.google.com/store/apps/details?id=com.monarchmoney.mobile&hl=en_US&gl=US), [Spendee](https://play.google.com/store/apps/details?id=com.cleevio.spendee&hl=en_US&gl=US).

### Google Play review scraper

A pinned local Python helper with `google-play-scraper` emits review ID, score, date, text, and continuation token. MIT code, no interview. The license covers the software. Google and review authors retain their applicable rights.

Version 1.2.7 returned 12 newest entries each for YNAB, Monarch, and Spendee, with continuation tokens. The useful Android signal was a YNAB reviewer who wanted to see whether they were in the red and found envelope allocation too demanding. The package uses an undocumented Google Play endpoint. For a maintained connector, report blocks and parsing failures and fall back to listings. Google’s official Reply to Reviews API requires app permissions. [Python scraper](https://github.com/JoMingyu/google-play-scraper), [package](https://pypi.org/project/google-play-scraper/1.2.7/), [Google review API](https://developers.google.com/android-publisher/reply-to-reviews).

### Reddit and public support forums

Search for a product name plus the concrete problem and read reachable threads. No interview or extra key for indexed results. Reddit’s API has separate access and commercial terms.

The direct Reddit post JSON and subreddit search JSON both returned HTTP 403. Indexed Reddit pages and Simplifi’s forum gave useful reports about pending transactions, daily projected balances, and spreadsheet workarounds. Forum feature requests can outlive a product change, so verify current behavior from current docs. [Reddit data terms](https://redditinc.com/policies/data-api-terms), [daily balance discussion](https://www.reddit.com/r/budget/comments/1k2m0yi), [Simplifi pending transactions discussion](https://community.simplifimoney.com/discussion/15009/projected-cash-flow-does-not-account-for-pending-transactions).

### Hacker News Algolia

Call the public JSON search endpoint by keyword and story/comment type. No key or interview. The search implementation is MIT and submitted content keeps its own rights.

The narrow phrase “personal finance cash flow forecast” returned two stories. One product, Stoke Money, redirects to Scone Money. The other, Forecast Planner, is retired. The broader “personal finance budgeting” query returned 72 story matches, including a Lunch Money lead. Strong for discovery and weak for representative consumer complaints. Check the product’s current homepage before counting a hit as active. [API](https://hn.algolia.com/api), [implementation license](https://github.com/algolia/hn-search/blob/master/LICENSE.txt), [Stoke launch](https://news.ycombinator.com/item?id=50122776), [Forecast Planner retirement](https://www.forecast-planner.com/).

### Jina Reader

Send a public page URL to `r.jina.ai` as plain HTTP. The anonymous tier advertises 20 requests per minute. Apache-2.0 reader code, with separate terms for the hosted endpoint. No interview.

The Simplifi and PocketSmith URLs both returned HTTP 200 and readable Markdown with the source URL, roughly 4 KB and 6 KB. Useful as a fallback for bulky HTML. The external service receives the submitted URL. Keep source citations pointed at the original page. [Reader documentation](https://jina.ai/reader/), [license](https://github.com/jina-ai/reader/blob/main/LICENSE).

### Product Hunt

Indexed public launch pages can help find new entrants. The GraphQL API uses a token and requires separate permission for commercial use. Hosted terms apply. No interview.

Direct public search for “cash flow calendar” returned HTTP 403. The keyed API was left untested. HN and native search returned more actionable evidence on this sample. [Product Hunt API and terms](https://www.producthunt.com/v2/docs).

### Samber deep-research

MIT `SKILL.md` and supporting competitive and product research instructions. Its full workflow can interview for vague briefs and calls for multiple agents and broader tools than Playout’s research mode provides.

Applied the scoped-brief, independent-search, citations, and conflict-check methods in this session. An initial named-app scan mainly surfaced spend trackers. A separate job-based search surfaced daily forecasts, explicit scenarios, and spreadsheet substitutes. Recommend a short, explicitly loaded Playout adaptation. [Skill](https://github.com/samber/cc-skills/blob/main/skills/deep-research/SKILL.md), [license](https://github.com/samber/cc-skills/blob/main/LICENSE).

### Product Manager Skills Jobs-to-be-Done

`SKILL.md` plus a short template for turning pain, workarounds, and context into a job. It asks when customer context is missing or recommends interview evidence. CC BY-NC-SA 4.0 at the repo level. Keep the third-party pack out of the commercial default.

Applying its questions to the supplied evidence shifted the job from tracking spending to deciding whether a purchase leaves enough cash before payday. It also surfaced spreadsheets as a substitute. Write that framing in Playout’s own words and label the inferred audience and motivation. [Skill](https://github.com/deanpeters/Product-Manager-Skills/tree/main/skills/jobs-to-be-done), [license](https://github.com/deanpeters/Product-Manager-Skills/blob/main/LICENSE).

### Superpowers brainstorming

MIT `SKILL.md` pack for shaping multiple approaches and their trade-offs. The full workflow expects a person to choose and approve the design.

Answered its scope questions from the finance brief and research. The trade-off exercise yielded two different starting points, a running ledger and a date-first planner. Its approval steps would stop the full autopilot run. Reuse the trade-off exercise with an assumptions record and have the owner choose among results afterward. [Skill](https://github.com/obra/superpowers/blob/main/skills/brainstorming/SKILL.md), [repo and license](https://github.com/obra/superpowers).

### Anthropic frontend-design

Apache-2.0 `SKILL.md`. It can ask for confirmation when subject or audience is missing. Load a compact visual brief explicitly for each concept.

Applied its typography, hierarchy, and content-first planning to two drafts. The familiar fixed-column ledger and the date-first view gave the same numbers different emphasis. The guidance alone left important questions open, including how to distinguish planned entries and surface the purchase control on mobile. Pair it with required product states and interaction checks. [Skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md), [license](https://github.com/anthropics/skills/blob/main/skills/frontend-design/LICENSE.txt).

### Impeccable

Apache-2.0 skill with local scripts and focused design playbooks. Full new-work setup requests product and visual context and can ask questions.

Ran context loading and the local detector from installed v4.1.1 in a disposable folder. The detector fell back to regex because HTML parser dependencies were missing, so its empty result was inconclusive. Applied its product UI and craft checks to the browser renders. The ledger’s purchase form moved into view on mobile and the numeric columns aligned across days. Browser checks measured planned text at 5.85:1 in the ledger and 5.79:1 in the date grid. Good optional polish pass with Q&A answered by the assumptions record. [Project and license](https://github.com/pbakaus/impeccable).

### Playwright library, CLI, and MCP

Apache-2.0 local library with CLI and MCP options. No account or interview. Prefer Playout-defined checks with the library or a pinned CLI, using a browser installed on the machine.

The cached library’s expected bundled Chromium was missing. Using installed Chrome, it ran a standalone HTML fixture without a server. Both versions passed at 320, 390, and 900 px. Captured renders exposed a control placement problem a click test alone missed. The library was executed. The CLI and MCP packaging were reviewed from docs. [Playwright](https://playwright.dev/), [CLI](https://github.com/microsoft/playwright-cli), [MCP](https://github.com/microsoft/playwright-mcp).

### Brave Search

Search API with a key over HTTP or its MIT MCP wrapper. Brave lists up to $20 in free calls monthly, with prepaid pricing beyond that. The hosted service has its own terms. No interview.

Best optional raw-search fallback when the chosen agent has no search and Playout needs independent query control. Result quality on this brief is untested. [Search plans](https://brave.com/search/api/), [MCP wrapper](https://github.com/brave/brave-search-mcp-server).

### Tavily

Search and readable extraction over HTTP or the MIT MCP wrapper. Requires an API key. The documented allowance is 1,000 credits/month and pay-as-you-go is $0.008 per credit. Hosted terms apply. No interview.

The simplest single opt-in to try when both discovery and extraction need a fallback. Its results and actual credit use on this brief are untested. [Pricing](https://docs.tavily.com/documentation/api-credits), [MCP wrapper](https://github.com/tavily-ai/tavily-mcp).

### Firecrawl

Search and page extraction over HTTP or the MIT MCP wrapper. Cloud plan requires an account and key. Its free tier lists 1,000 credits/month and Hobby starts at $16/month billed annually. Hosted terms apply. No interview.

Worth testing when targeted extraction on dynamic but permitted public pages is a recurring problem. The free keyless Apple and Google tests already covered this sample’s main review need. [Pricing](https://www.firecrawl.dev/pricing), [MCP wrapper](https://github.com/firecrawl/firecrawl-mcp-server).

### Figma MCP

Official remote MCP uses a connected Figma account. Desktop MCP is another route with plan and seat limits. Proprietary service. The user needs to supply an allowed design file for a meaningful run.

Useful for inspecting an owned design system or screenshot references through design context and screenshot tools. The standalone HTML reference flow is sufficient for greenfield concepts. No Figma session was connected or run. [Figma setup](https://help.figma.com/hc/en-us/articles/32132100833559-Get-started-with-the-Figma-MCP-server), [tools](https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts/), [access](https://developers.figma.com/docs/figma-mcp-server/plans-access-and-permissions/).

## Advanced and Add your own

Show each optional source with its stage, whether it goes online, account requirement, and the last test result. Use “worked,” “empty,” “blocked,” and “unavailable” as distinct results. Offer these three inputs:

| Add | What the owner supplies | What Playout uses for a run |
| --- | --- | --- |
| **Skill** | A folder containing `SKILL.md`, or a Git URL plus folder and pinned revision | Name, license, approved references, stage, and interview behavior. Load explicitly. Show any scripts or hooks separately before enabling them. |
| **MCP tool** | A command plus arguments, or an HTTPS endpoint. Example command and args are `npx` and `-y @playwright/mcp@<version>`. | List tools, enable the selected tools for a stage, and keep credentials in the OS credential store. Carry the owner’s selections into the relevant provider config. |
| **HTTP source** | A public URL or GET template, such as `https://hn.algolia.com/api/v1/search?query={query}&tags=story`, plus result fields and allowed substitutions | Run a bounded test using a real example. Map title, URL, date, rating, and text as available, with a source label and per-run request limit. |

Normal CLI installations discover skills in locations such as Claude’s `.claude/skills` and Codex’s `.agents/skills`, and both support MCP configuration. Playout deliberately limits inherited configuration. Prefer injecting vetted text and using the same Playout-owned source collector across providers. Treat retrieved pages as data, pass source IDs with the relevant excerpt or paraphrase, and use the existing permission model for any executable connector. [Agent Skills format](https://agentskills.io/specification), [Claude skills](https://code.claude.com/docs/en/skills), [Codex skills](https://developers.openai.com/codex/skills), [Claude MCP](https://code.claude.com/docs/en/mcp), [Codex MCP](https://developers.openai.com/codex/mcp).

## What runs in parallel

1. **Research independently.** Run competitor discovery and first-party feature checks, app-store sampling, and community/workaround search in parallel. Review jobs can start with named apps and pick up discovered competitors as names are confirmed.
2. **Make one evidence and assumption record.** One orchestrator owns the target job, non-negotiables, sources and collection dates, coverage gaps, and assumptions. For any interview prompt, record the question, assumed answer, evidence or brief line, and confidence. An inferred answer stays an assumption. When evidence supports only one credible approach, return one.
3. **Give each concept a different job emphasis before splitting the work.** Define each concept’s first screen, primary action, interaction sequence, expected trade-off, and visual direction. Share a small set of common acceptance scenarios and sample data. Build each prototype/spec pair independently from that brief.
4. **Compare and reconcile before export.** The orchestrator reruns the same tasks across prototypes and checks the spec against the clickable result. Merge variants that differ only in color or typography. Keep failed checks visible, and use the existing Concept flow for the owner to pick a direction or correct an assumption.

## Finance concept sample

**Assumed customer and job.** A US household member working from one checking account wants to know whether spending today will leave enough cash through the next bills and payday. Manual start, one currency, 30-day view, and a single unsaved purchase are working assumptions. Bank sync, additional accounts, and budgets are candidates to revisit after the first prototype.

### Competition and table stakes

| Named app | Verified starting point |
| --- | --- |
| YNAB | Scheduled transactions and account reconciliation in a plan for money already available. [Scheduled transactions](https://support.ynab.com/scheduled-transactions-a-guide-BygrAIFA9), [checking account guide](https://support.ynab.com/en_us/how-much-to-keep-in-your-checking-account-a-guide-ryZNWymAc) |
| Copilot Money | Accounts, recurring bills, and a Cash Flow tab for income and spending. [Cash Flow tab](https://help.copilot.money/en/articles/9682232-cash-flow-tab-overview), [recurrings](https://help.copilot.money/en/articles/3760068-creating-recurrings) |
| Monarch | Financial overview, budgeting, and longer-range forecasting with explicit assumptions. [Forecasting](https://help.monarch.com/hc/en-us/articles/48344305092244-Forecasting-in-Monarch), [budget](https://help.monarch.com/hc/en-us/articles/360048883631-Creating-Your-Budget-in-Monarch) |
| Rocket Money | Upcoming bills and subscriptions that can be reviewed and managed. [Bills and subscriptions](https://help.rocketmoney.com/en/articles/2185531-managing-your-bills-and-subscriptions) |
| PocketGuard | Leftover spending estimate built from income, bills, budgeted items, and goals. [Leftover](https://pocketguard.com/help/leftover/) |
| Quicken Simplifi | Projected account balances and dated reminders. Its help explains what the graph includes. [Projected cash flow](https://support.simplifi.quicken.com/en/articles/3357429-using-projected-cash-flow) |
| Goodbudget | Envelope budgeting with scheduled fills and payments. [Scheduling guide](https://goodbudget.com/help/customize-your-goodbudget/how-to-schedule/) |
| Toshl | Planned activity, budgets, and planning graphs. [Planning graphs](https://toshl.com/blog/planning-graphs-arrive-in-toshl-mobile-apps/) |
| Spendee | Wallet budgeting and scheduled transactions. [Scheduled transactions](https://help.spendee.com/article/229-scheduled-transactions) |

**Closest substitutes.** PocketSmith already handles calendar forecasts and explicit what-if scenarios. Dollarbird documents actual and projected balances. Scone advertises daily projections and the low point, and Cash Flow Calendar targets people with irregular income. Forecasting, calendar balances, and scenario planning already exist. The opportunity to test is how fast a person can see exactly which transaction or date causes a shortfall, without learning a wider budgeting system. [PocketSmith scenarios](https://www.pocketsmith.com/plan-ahead/what-if-scenarios/), [Dollarbird balance calculation](https://dollarbird.zendesk.com/hc/en-us/articles/115001151713-How-is-my-actual-and-projected-balance-calculated), [Scone](https://sconemoney.com/), [Cash Flow Calendar](https://www.cashflowcalendar.app/).

**Table stakes for the first release.** Start with a dated opening balance. Enter and edit posted activity, expected income, bills, and recurring items. Show before and after each item and the end-of-day balance, including empty and future days. Keep posted, planned, and preview statuses readable with labels as well as color. Show a negative balance plainly. Allow a purchase amount and date to be tried, changed, and cleared. Preserve the original ledger. If import arrives later, add last-sync or manual-update status, reconciliation, and duplicate safeguards. The broader budgeting category commonly offers sync, spending categories, budgets, and reports. Those represent additional scope for this focused concept.

### Top complaints in the sample

These are qualitative signals from one storefront, a 36-review Android spot check, and selected public discussions. Review windows and user populations differ by app. Product pages establish documented features, while the reviews establish what individual customers reported.

- **An unreliable ledger breaks trust.** Monarch, Simplifi, and PocketGuard reviews described stale connections, missing activity, or transactions that disappear. A Goodbudget reviewer found a duplicate during reconciliation (October 21, review 14692771532). Show the balance’s source and date. Make discrepancies visible before relying on a forecast. [Monarch reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1459319842/sortby=mostrecent/json), [Simplifi reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1449777194/sortby=mostrecent/json), [PocketGuard reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=949414211/sortby=mostrecent/json), [Goodbudget reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=471112395/sortby=mostrecent/json).
- **Routine work can take too many steps.** YNAB reviewers reported awkward transaction changes and a learning curve. A Spendee reviewer said larger transaction rows forced more scrolling (September 12, review 14543533048). A Copilot reviewer described difficult-to-read text, and several review entries in this window concerned one device layout. Keep the ledger dense enough to scan, with readable type and clear focus states. [YNAB reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1010865877/sortby=mostrecent/json), [Spendee reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=635861140/sortby=mostrecent/json), [Copilot reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1447330651/sortby=mostrecent/json).
- **Forecasts are hard to trust when expected entries are hidden, duplicated, or hard to trace.** CalendarBudget feedback wanted to see plans without a matching posted charge. A Dollarbird reviewer reported confusion about automatic forecasts (August 6, review 14396382552). Simplifi users asked about a running-balance column, overdue items, and pending entries. Always show the included items and let someone trace the balance from one row to the next. [CalendarBudget reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1437594497/sortby=mostrecent/json), [Dollarbird reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1214299218/sortby=mostrecent/json), [Simplifi balance-column request](https://community.simplifimoney.com/discussion/19/balance-column), [past-due items request](https://community.simplifimoney.com/discussion/16831/keep-past-due-items-in-projected-cash-flow-until-resolved-edited).
- **Some customers question the cost and setup for a narrow job.** Rocket Money reviewers described unexpected subscription charges or missed subscriptions. PocketGuard reviewers described a short evaluation window or difficult setup. A public spreadsheet example captured the value of forecasting but also the maintenance involved when spending changes. Let someone see the purchase outcome with sample data or a manual balance first. [Rocket Money reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=1130616675/sortby=mostrecent/json), [PocketGuard reviews](https://itunes.apple.com/us/rss/customerreviews/page=1/id=949414211/sortby=mostrecent/json), [spreadsheet discussion](https://www.reddit.com/r/AwesomeBudgeting/comments/1qswyen/i_used_a_spreadsheet_for_5_years_to_project_my/).

### Two wedges tested as clickable drafts

| Concept | Flow and visual direction | What the comparison tests |
| --- | --- | --- |
| **Running ledger** | Open a chronological ledger. Switch day, week, or month. Align amount, before, and after columns. Show a day-end line below each day’s entries. Use light green paper tones, fine rules, and quieter labeled future rows. Keep purchase preview beside the ledger on wide screens and before it on narrow screens. | Can a person tell why the balance changed and which transaction caused the shortfall? |
| **Balance by date** | Open a grid of daily balances in cool blue tones. Choose a date to see the underlying ledger. Preview a purchase and compare how the projected dates change. Use strong selected-date contrast and keep the numbers prominent. | Can a person choose a safer purchase date quickly, then check the math when needed? |

**Shared acceptance example.** Given a $1,100 opening balance, $80 in posted purchases, $850 rent on December 7, and $1,250 pay on December 9, the lowest day-end balance is $170 on December 7. Preview a $240 purchase for December 6. Then December 7 falls to −$70 and the rent row shows $780 before and −$70 after. Move the purchase to December 10 and the minimum returns to $170. Clear the preview and the posted and planned rows still reflect the original ledger. Playwright also tested the date-range controls, invalid amount handling, keyboard date selection, and the designated control within the first small-screen viewport.

**What this proves.** Keyless sources supplied enough evidence for a priority, two different starting points, and concrete interaction checks. The walkthrough exercised a seven-day fixture in local Chrome at three widths per concept. Day/week/month controls used the same limited fixture. Full-month coverage, cross-browser behavior, bank integration, independent user testing, and a complete Playout CLI run remain unverified.
