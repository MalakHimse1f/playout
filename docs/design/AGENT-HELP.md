# Agent help in Playout: patterns, parts and where they go next

From the settings design pass, 2026-12-03. The owner's rule: **agent help is never a chat.** Each place gets controls made for it, sized to the job, with the agent picked at the moment of asking. Everything below follows the house look: black, white and gray, a dot grid, spring motion with blur, quiet selected states (a fill, never a left-edge line), and no disclosure triangles or browser drop-downs.

## 1. The three shared patterns

Pick the pattern by what the person is doing. Do not pick it by what the agent does.

### A. Crafted dialog: "make me a new thing"

Use it when the person starts something new that takes a minute or more and comes back as a reviewable object, such as a kit, a profile or a draft.

- **Example:** Settings → Kits → **Create kit** (`src/web/js/settings/kit-create.js`).
- **Asking.** The dialog asks only what the job needs, in plain fields: what it is, where it comes from (a segmented control for project file or URL / attach a file / paste notes), and the **agent picker** with a line on cost and time ("Runs on your subscription. Usually one to three minutes."). The primary button shows its shortcut (Ctrl Enter).
- **Building.** The same dialog shows the real steps as a checklist. Each step stamps once when done. It also shows a live status line from the job, a clock, **Stop** and **Close**. Closing never cancels the job; a toast says when it finishes.
- **Done.** The dialog shows the result's name, its checks as chips and one action that takes the person to review it. Failure keeps the request and offers **Change and try again**.
- **Never.** The dialog has no free-form back-and-forth and no message history.

### B. Short thread: "change this one part"

Use it when the person reacts to a specific part of something that already exists. It works like canvas comments: a button on the part, a few turns, then a decision.

- **Example:** the **Comment** button on each component of a kit's contact sheet (`src/web/js/settings/kit-threads.js`).
- **The thread.** The **Comment** button sits on the part itself and shows the open count as a badge. The thread shows under the part, never in a side panel.
- **Each comment** names who wrote it. For the agent that is the harness, model and effort it ran on ("Codex · GPT-6 Luna · Medium"). While the agent works, a quiet "Reading the component and your comment" line shows in its place.
- **Answers.** The agent either answers in one short reply or drafts a revision. A draft goes through the same mechanical checks as anything else and shows as a card: name, checks to look at, **Compare**.
- **Limits.** Six owner turns and 800 characters. After that the thread says to accept or withdraw it.
- **Ending a thread.** The thread ends with **Accept <revision>**, which opens it for review, or **Withdraw**. Closed threads fold into one line ("Accepted · harbor-r3") that opens with the app's disclosure.
- **Agent.** Each reply can switch agents with a small picker in the composer.

### C. Inline proposal: "help me fill this in"

Use it when the person wants a setting or text changed and the result is a diff they apply.

- **Example:** **Ask for help** on every settings section (`src/web/js/settings/setup.js`, wired in `page.js`).
- **The box.** It opens inside the section it is about: "Help with this section". It has a text box, example chips taken from that section and the agent picker. The request goes to the server with `focus`, so the agent only proposes changes for that section.
- **Before and after.** The proposal comes back as before/after for each field or file. Nothing changes until the owner applies it, and applying goes through the normal settings save and history.
- **Permissions.** It never loosens a permission. The server refuses a proposal that turns on web search, adds or changes a check or allowed command, or changes `repo` (`loosens` in `src/server/assist.js`, called from setup proposal validation). The agent is told why and tries again without that change. The owner sets those fields by hand. The help run itself uses the setup stage's own tool level, which this pass does not change.
- **Whole project.** "Describe how your team works" keeps the whole-project version, opened from the page head.

## 2. The agent: a default, and a switcher at the moment of asking

- **Your agent for help** lives in Settings → Agents and models, owner only. It is harness + model + effort, saved on this computer in `PLAYOUT_HOME/help.json`, not in the project. It starts every pattern above.
- **Stage by stage** stays as project routing, saved in `playout.json`, so a feature's runs match whoever starts them. The page says the difference in one line each.
- **The switcher.** Every ask shows the agent picker with the current choice. A change applies to that ask only.
- **No help agent set.** If the owner has not picked one, the picker shows the routing it will fall back to ("Project routing", "Component kit routing") with the agent it resolves to.
- **Which harnesses show.** Only harnesses that can run here are offered. The rest are listed at the foot of the picker under "Not set up here", each with the reason: not installed, not signed in, a runtime that changed on disk, or not ported to Playout yet.

## 3. Reusable parts

| Part | File | Use |
|---|---|---|
| `disclosure({key, summary, body, open, onToggle, cls})` | `src/web/js/controls.js` | Replaces `<details>`. A real button with `aria-expanded`, a plus that turns into a minus, height and blur on the spring, keyboard and touch. A function body is built on first open. |
| `picker(key, label, options, value, pick, {disabled, align})` | `src/web/js/controls.js` | Replaces `<select>`. Listbox popover with arrows, Home/End, type-ahead, Enter, Tab and Escape. |
| `agentPicker({key, label, providers, value, inherit, off, onPick, cls})` | `src/web/js/assist/agent.js` | Harnesses down the side, model search with older models behind "Show N older models", effort docked beside it. Left and Right move between columns. On a phone it becomes a bottom sheet. Structure follows T3 Code's ProviderModelPicker (MIT, see THIRD_PARTY_NOTICES.md). |
| `agentWords(value, providers)`, `modelName`, `harnessMark` | `src/web/js/assist/agent.js` | "Claude Code · Sonnet 5.5 · Low" for a line of text. Readable names for models a harness lists by id alone ("gpt-6.2-sol" reads "GPT-6.2 Sol"). Two-letter marks, never logos. |
| `setupBox(ctx, {focus, hints, placeholder, examples, onClose})` | `src/web/js/settings/setup.js` | Pattern C, keyed per focus so two sections can each hold a draft. |
| `createKitDialog(ctx, {previous})` | `src/web/js/settings/kit-create.js` | Pattern A. Copy its phase structure (ask, building, done, failed) for any new "make me" dialog. |
| `kitThreads(ctx, {project, kit, part, partName, open, canWrite})` | `src/web/js/settings/kit-threads.js` | Pattern B. Returns `{el, button, refresh, destroy}`. Put the button on the part and the element under it. |
| Styles | `src/web/css/assist.css` | Every part above, coarse-pointer sizes, and the 640 and 480 px rules. Contains no left border. |
| Server: `readHelpAgent`, `checkAgent`, `withAgent`, threads (`openThread`, `replyInThread`, `closeThread`, `runKitFeedback`) | `src/server/assist.js` | `checkAgent` turns a requested agent into 400 or 409 with a plain sentence when it cannot run here. `withAgent(routing, stage, agent)` applies the choice to one run without touching the project. |
| Routes | `src/server/http.js` | `POST /api/me/agent`; `GET/POST /api/projects/:p/kits/:k/threads`; `POST …/threads/:t` (reply, accept, withdraw). `setup` and `kits` take `agent`, and `setup` also takes `focus`. |

Rules for a new place:

- Reuse these parts rather than restyling them.
- Every agent call takes an optional `agent` and falls back to the help agent, then to routing.
- A thread or proposal never writes a project file until the owner acts.
- Visitors never start jobs from these controls.

## 4. Places outside settings that lack these controls (recommendations only, not built)

| Place | What is there now | Recommendation |
|---|---|---|
| **Ask drawer** (`src/web/js/ask.js`) | A question box with per-target details in a native `<details>` ("On each target"). The routing agent is chosen implicitly. | Keep it as a question and answer, not a chat. Add the agent picker beside **Ask**, defaulting to the help agent. Swap the `<details>` for `disclosure`. design2 A's **Review addition** becomes pattern C, a typed proposal under the answer. |
| **Decide** (`src/web/js/steps/decide.js`, research and decisions) | **Run research again** and **Ask the agent for another version** start runs on project routing. | When the person asks again, show the picker in a small popover on the button: "Run again with…". Keep routing as the default. A request for another option is pattern A in miniature: say what should differ, then show the draft beside the current one. |
| **Layout close-up** (`src/web/js/layout/closeup.js`) | `<details>` for platform rules and parts underneath. The agent check already offers text fixes in place. | Swap both `<details>` for `disclosure`. The studio's **Try text fixes** already matches pattern C, so keep that shape for any agent fix on a part. |
| **Layout comments** (`src/web/js/layout/threads.js`) | A native `<select>` for "Which decision". | Swap it for `picker`. If agents answer canvas comments later, use pattern B with the same turn limit. |
| **Layout hand-off** (`src/web/js/layout/handoff.js`) | `<details class="sp-more">`, with open state kept in a Set. | Swap for `disclosure` with `open` and `onToggle`, the same way the studio's check now keeps its state. |
| **Spec** (`src/web/js/steps/spec.js`) | A native `<select>` for "Show wireframes on". Revision requests go through Ask. | Swap it for `picker`. A comment on one Given/When/Then line should be pattern B on that line, ending in accept or withdraw. |
| **Backlog pane** (`src/web/js/backlog/pane.js`) | Builder stop-and-ask replies. A `<details>` for files changed. | Builder questions are already a thread on the order. Give them pattern B's shape: who answered, turn count, end with resolve. Swap the `<details>`. |
| **Backlog review** (`src/web/js/backlog/review.js`) | `<details>` for check output and "found, and where". | Swap for `disclosure`, with failing checks opened from the start. "Ask the builder to fix" is pattern B on the failing check. |
| **Backlog page repaint** (`src/web/js/steps/backlog.js`) | Keeps folds by reading `details.open` across repaints. | Change it at the same time as pane.js and review.js. `disclosure` keeps state through `open`/`onToggle`, so the fold memory can move to a keyed Set. |
| **Home, new project** (`src/web/js/views/home.js`) | Native `<select>` for component kit and "Start its rules from". | Swap both for `picker`. Add a **Create kit** link that opens pattern A once the project exists. |
| **kit-demo.html** | A static developer page with a `<details>` for wireframe JSON. | Leave it. It is a developer fixture, not part of the app. |

## 5. design2/DESIGN.md: which screens follow which pattern

`C:\Users\Lane\AppData\Local\Temp\playout-gaps\design2\DESIGN.md` already says its packages follow AGENT-HELP.md. Package by package:

- **A · Ask → slice → Layout.** **Review addition** is pattern C: the typed proposal with target table, cost and sign-off, applied by product with **Add to slice 1**. **Request surface kit** opens pattern A with the kind set to surface. Swap the Ask drawer's `<details>`, and add the agent picker beside Ask.
- **B · Project profile.**
  - **Read connected repository** and **Import engineer's scan** are pattern A: the dialog asks only for the source, shows the read as steps, and ends on "Review the profile".
  - **Answer five questions** is a crafted dialog of its own, five fields that save partial replies. It is not a thread and not a chat.
  - Applying a profile proposal is pattern C, before/after for each entry, applied by the owner acting as engineering.
  - **Correct** on one catalog entry is pattern B on that entry.
- **C · Engineering decision.** **Prepare hand-over** is pattern A. If an agent drafts the question, the dialog shows the draft for the person to edit, and nothing is sent anywhere. Recording the outcome is a plain form; no agent is needed.
- **D · Playbook.** **Ask to change playbook** is the section's pattern C box with focus "Playbook". **Try on a past slice** shows under the proposal as its trial result. Backers' approvals stay on the existing comment, propose and back flow (pattern B's shape).
- **E · Pricing.** **Refresh estimate** is pattern C on the option: the new number before/after, with its examples. **Record actual** is a plain form; no agent.
- **F · Device, surface or preset kit.** Pattern A, adding **Kind** as the first segmented control in the Create kit dialog. Comments on a device pose or a surface form are pattern B on that part, exactly as for components.
- **G · One scenario.** **Report a gap** is pattern A with its three routes as the first choice. "Open one decision" then drafts alternatives inside that dialog.
- **H · I don't know yet.** No agent control is needed, because the fallback is deterministic.

## 6. Native `<details>` and `<select>` left in src/web

Settings and the layout studio's agent check no longer use either. The rest are outside this pass and owned by other builders' areas:

- `ask.js` (1 details)
- `backlog/pane.js` (1)
- `backlog/review.js` (2)
- `steps/backlog.js` (keeps folds through `details.open`)
- `layout/closeup.js` (2)
- `layout/handoff.js` (1)
- `layout/threads.js` (1 select)
- `steps/spec.js` (1 select)
- `views/home.js` (2 selects)
- `kit-demo.html` (developer fixture)

Section 4 has a recommendation for each. The swap is mechanical with `disclosure` and `picker`. Do it together with each area's owner, because closeup.js and the backlog files have uncommitted work from other builders.
