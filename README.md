# Playout

Decide a feature by watching it play out.

You write a short brief. Agents read the project, research the feature and find the facts. Each product decision is then laid out as Given, When and every possible Then. Each Then is drawn as a precise lo-fi wireframe on the real device frame, with what it costs. You choose. The choices are cut to fit your team's allowance, drawn on every device and state you ship to, written up as a spec, split into work orders, built by coding agents and checked against the wireframes.

Playout is self-hosted. It runs on your machine and uses the agent tools you are already signed in to. It has no database and no build step. Only the Grok Build harness needs packages.

## What you need

- Node 22 or newer.
- At least one agent tool, signed in: Claude Code (`claude`), Codex (`codex`), Antigravity for Gemini, or another harness from the list a project shows in its settings under Agents and models. `node bin/playout.js providers` shows what Playout found. Claude Code, Codex and Antigravity have done real runs. The others have only been tried against stand-ins.
- For Grok Build only: run `npm install` in this folder once, and set `CURSOR_API_KEY`. The package is Cursor's SDK, under Cursor's own license. Playout always asks it to sandbox, and does not run it where it cannot.
- Google Chrome, Microsoft Edge or Chromium, for drawing wireframes as pictures. Set `PLAYOUT_CHROME` to use another Chrome.
- For the iPhone sample only: a Mac with Xcode and XcodeGen.

## Start

1. Install Node 22 or later and sign in to your agent tool. For example, run `codex login` for Codex, or run `claude` and follow its sign-in prompts.
2. Extract `Playout.zip`, or open your Playout checkout. On Windows, double-click **Start Playout.cmd**. On macOS, open **Start Playout.command**. You can also open a terminal in the Playout folder and run `node bin/playout.js serve --open` on any platform.
3. Open `http://localhost:4747` if the browser does not open automatically. Choose **Open Trail Notes example** to explore a finished layout and its playable Spec without signing in. Choose **Design a concept** to start with an idea, or **New project** to point to an existing codebase.

Open the menu with your initials and choose **Appearance** to follow your system theme or set Light or Dark for this browser.

Keep the launcher window open while you work. To stop Playout, close it or press Ctrl+C. Run `node bin/playout.js providers` from the Playout folder to see which agents it found. After installing or signing in to an agent, restart Playout. If another program uses port 4747, run `node bin/playout.js serve --open --port 4777` and use the printed address.

From a repository, with Claude Code, the skill does the same in one line: `/playout <what you want built>`. To install the skill, copy `skills/playout/` to `~/.claude/skills/playout/` and put this folder's path in `playout-dir.txt` beside `SKILL.md`.

## Projects

A project is a folder with a `.playout/` folder in it. Three files there are yours to write, in the app or in an editor:

| File | What it is |
|---|---|
| `PROJECT.md` | What the product is, who it is for, the stack. Every agent reads it. |
| `AGENTS.md` | How your team wants specs made, and what agents must stop and ask about. |
| `playout.json` | Targets and their states, the component kit, the allowance, the playbook, which agent and model runs each stage, and the commands that build, test and screenshot the app. A spec template of your own is a file in `.playout/` that `playbook.template` names; set-up can write one under `.playout/templates/`. |

The allowance is the most one slice may cost. A new project starts with a default, and the app says so until someone changes it. A changed number is saved only with a line that says what it is based on.

A project can point at a repository or have none. With a repository, the first stage reads it and says what it found; without one, everything is marked as assumed. Features live in `.playout/features/<id>/`: the record, its log, and `out/` with the spec, the `.feature` file, the work orders and the wireframes.

You can also set a project up by saying how your team works ("we write user stories, not Gherkin; nothing ships without a privacy sign-off"). An agent proposes the changes and you apply them.

From the new-feature brief, open **Research and code exploration** to pick the provider, model, effort and count for each stage. You can change those choices on Brief before running again. Playout directs code explorers to the project’s configured source folders. Read access is managed by each agent tool. If you choose several workers, the first one in the list with a valid report combines the findings after they finish.

## Design a concept

From Projects, choose **Design a concept**. Pick the devices you want to reach, then describe who the product is for and what they should be able to do. Choose a design depth and the first device and pose. Turn on market research if you want to explore competing products and positioning. Research distinguishes verified sources from assumptions when the selected provider has web access.

After making your choices, draw the first layout and open **Try the prototype** in Spec. Use the controls on the mock, or press **Play** to watch a journey. Download the standalone HTML to share it. Spec links to the previous prototype after you export a new revision. `playout export <dir> <feature> --json` lists the current revision and the paths to the available files. Use **Concept settings** in Brief to deepen research or draw the other poses, and **Start a variant** to try another direction from the original brief.

## The steps

| Step | What happens | Who decides |
|---|---|---|
| Brief | You say what you want, the way you would to an agent. | You |
| Research | Agents read the project and the brief. Every line says how it is known: read, stated or assumed. | Nobody yet |
| Decide | Facts first, then each decision with two or three priced, drawn options. None fits? Write your own answer: an agent estimates it and Layout draws it. A choice can carry a short note. | Product. Engineering prices and signs off. |
| Scope | Choices add up against the allowance. What does not fit waits in slice 2, already decided. | Product, with engineering |
| Layout | The slice on every device and state. | Product, design |
| Spec | One slice in your template, with a ready check. Hand-off and acceptance. | Product hands off, engineering accepts |
| Backlog | Work orders, what waits for what, builds, reviews, and what each run cost in time and tokens. | Engineering |

Nothing is decided for you unless you ask for an unattended run.

## Command line

From a fresh copy, write `node bin/playout.js` where this says `playout`, or run `npm link` once.

```
playout serve [--port N] [--share] [--open] [<dir> <feature>]
playout init <dir> [--name N] [--kit K] [--targets iphone/portrait,duo/closed]
playout projects
playout new <dir> --brief <file|text> [--title T] [--id ID]
playout run <dir> <feature> [--from S] [--to S] [--auto] [--config routing.json]
playout choose <dir> <feature> <decision> <option> [--note T]
playout choose <dir> <feature> <decision> --own <text> | --own-file <file>
playout build <dir> <feature> [--order <id>]... [--all]
playout review <dir> <feature>
playout export <dir> <feature>
playout attempt --scaffold <dir> --sample <dir> --out <dir> --config <file> [--id ID] [--to S]
playout providers
```

`--auto` lets a stand-in confirm the proposed answer to every fact, choose the proposed option at every decision, and apply the smallest cut that fits. It is for unattended runs and measurements, not for product work. It never writes an answer of its own: answers in your own words come from `choose --own` or the Decide step, and the next `run` has an agent estimate them before Layout. Words that start with a dash go in as `--own=<text>`.

## Sharing

```
node bin/playout.js serve --share
```

This listens on your local network and prints a link with an access key. People who open the link pick a name and a seat (product or engineering) and work in the same projects with you. You see who joined, can remove a person, and can turn sharing off. Every start makes a new access key, so a restart signs every visitor out: send them the new link. The seats people picked, yours included, are kept in Playout's home folder for 30 days, so a person who opens the new link in the same browser gets their name and seat back without choosing again. Removing a person or turning sharing off forgets their seat. Someone who opens the address without the current link sees a page that asks for it.

Know what you are sharing:

- Agent runs that a visitor starts use your sign-ins and your subscriptions.
- A visitor can read the projects registered on this machine and work on their features: comment, back, choose, ask the agent and have it draft versions. Adding projects and features, running stages, builds, reviews and exports are yours alone.
- Changing a project's settings, its two project files (`PROJECT.md`, `AGENTS.md`) and its set-up is yours alone too, whatever seat a visitor picks: a project's check commands are shell commands that run on your machine.
- It is meant for people you trust on a network you trust. Do not put it on the open internet. If you tunnel it, anyone with the link and key is a visitor.

To give someone their own copy, run `npm run package:portable` from a Playout checkout and share `Playout.zip` with them. The archive comes from the latest commit and contains the launchers and runtime. Each person uses their own agent sign-ins. Their project list lives in `~/.playout`, and each project's work lives in its `.playout/` directory, so they can extract a newer copy in a separate folder. Stop the old copy before launching the new one. For a prototype review, send the standalone HTML and matching spec from Spec.

## How agents are run

- Each stage is one call to an agent tool on the command line, with a lean set of flags: no connectors, no user settings, only the tools the stage needs. Stages that only think get no tools. Build stages get file editing and the project's own build, test and screenshot commands, inside the project's repository.
- Claude Code build runs are held to the project folder by its permission rules, not by an operating-system sandbox. Codex runs without network during code exploration. Its read-only sandbox can read files outside the project. Antigravity approves commands inside the project folder.
- Research runs from the model's memory unless the project sets `"research": "web"` in `playout.json`. From memory, findings are marked as assumed, and the spec says so.
- Web research is off unless the project turns it on. Claude Code and Codex can search the web. Playout disables their shell and local file tools for research. It sends out the search queries the agent writes from the brief and the project context it is given.
- New projects choose an installed agent. With Claude Code installed, the default is Sonnet for planning and Haiku for builds. A Codex-only installation starts with Codex and uses its built-in model default. Change the agent and model of any stage under **Agents and models** in project settings.
- Work orders are built one per call. With `"group": 3` under `routing.build` in `playout.json`, three orders in a row share one call: the agent starts cold less often and takes screenshots once per call, and one open question leaves all three orders open.
- Every run is recorded with its time and tokens, and with its cost when the provider reports one.
- A first reply that fails its checks is kept in the feature folder under `replies/`, so you can see what the agent wrote before the repair.
- Spec Kit is an option for the decide round. With `"speckit": true` under `routing.decisions` in `playout.json`, Spec Kit's own specify and clarify prompts (kept unchanged in `vendor/spec-kit/`) run first on the brief, and what they write is handed to the decisions stage.

## The sample and measured attempts

`samples/habit-tracker/` is a brief and a project for a small iPhone and iPhone Duo app. `scaffolds/ios-swiftui/` is the app skeleton the coding agents build in. One measured attempt runs the whole loop unattended and leaves everything needed to judge it in one folder:

```
tools/measure/start.sh a01 tools/measure/configs/a01.json     # on the Mac
tools/measure/wait.sh a01
node tools/measure/summary.mjs ~/playout-attempts/a01
```

Nobody answers questions in an attempt. When a builder asks one, or reports a check as failed or not run, the program runs the project's build and tests itself. If they pass, that work order is left open for a person and the build goes on. If they fail, the build stops there. `attempt.json` lists what was built, left open, stopped at and never reached.

`guidance/judge.md` is what a judge is told.

Nine attempts were measured on the sample. The best one that ran to the end had Sonnet plan and Haiku build one work order per call, without Spec Kit: 12 work orders in 57 minutes, for about $1.52 at API prices. A whole attempt reads 7 to 17 million tokens, most of them from the cache. On a subscription that adds up: the ninth attempt was stopped by the weekly limit of the Claude subscription it ran on. When a provider refuses a call for a limit, the run stops there and reports the provider's own message.

## Where things are

```
bin/playout.js        the command
src/core/             the record, its checks, the spec and work-order text, the plan, the wireframe renderer (server and browser)
src/server/           stages, pipeline, build, review, the agent runner, the HTTP server
src/web/              the app: plain ES modules and CSS
guidance/             what each agent is told, stage by stage
kits/                 device frames, component kits, spec templates
samples/, scaffolds/  the sample project and the app skeleton
vendor/spec-kit/      Spec Kit's specify and clarify prompts and its spec template, unchanged
docs/ARCHITECTURE.md  the contracts between the parts
```

Playout keeps its own small files (the list of projects, the seats people picked, and `providers.json` if you add agents of your own) in `~/.playout`. Set `PLAYOUT_HOME` to keep them somewhere else.

## Tests

From a source checkout, run the test suite.

```
node --test
```

The tests work in temp folders. If you also use Playout on this machine, run them with `PLAYOUT_HOME` set to a scratch folder, so that no test can reach your own list of projects.

## License

Apache License 2.0. Free to use, change and share, with attribution: keep the copyright notice and the [NOTICE](NOTICE) file in copies and derived works. See [LICENSE](LICENSE).

## Contributing

Work reaches `main` only through a pull request. Each pull request needs the CI checks (`node work/check.mjs` and `node --test`) to pass before it merges.
