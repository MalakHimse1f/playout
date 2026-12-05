---
name: playout
description: Start a feature in Playout from the current repository. Use when the user types /playout with a feature idea, or asks to "play out", scope or spec a new feature with wireframes before building it. Sets the project up if it is new, creates the feature, starts the research, and gives the user the link to decide in the browser.
---

# Playout: start a feature from this repository

Playout is a local tool. It turns a short brief into the decisions the feature contains, shows each choice as a lo-fi wireframe with its cost, and hands back a spec and work orders. The user decides in a browser tab. You only set it up and start it.

The command is `playout`. If it is not on the PATH, use `node "<PLAYOUT_DIR>/bin/playout.js"`, where `PLAYOUT_DIR` is the folder this skill was installed from (written in `playout-dir.txt` beside this file).

## Steps

1. **Find the project.** The project folder is the repository root (`git rev-parse --show-toplevel`), or the current folder when there is no repository.
2. **Set it up if it is new.** If `<project>/.playout/playout.json` does not exist:
   - Run `playout init "<project>"`.
   - Fill in `<project>/.playout/PROJECT.md` from what the repository shows: what the product is, its platforms and oldest OS versions, the UI framework, the design system. Read manifests and the README only. Mark anything you inferred as "assumed". Keep it under 40 lines.
   - Leave `<project>/.playout/AGENTS.md` as created unless the repository has a definition of ready, a spec template or a pull request template. If it does, summarize what a spec must contain there in a few lines.
   - Set `targets` in `playout.json` to the platforms the app ships to.
   - Tell the user in two sentences what you wrote and that they can change it by talking to Playout ("We estimate in points", "We don't use Gherkin").
3. **Create the feature.** Run `playout new "<project>" --brief "<the user's words, unchanged>" --json`. Do not rewrite, expand or improve the brief. The user's own words are the input.
4. **Start it.** Run `playout serve --open "<project>" "<feature id>"` in the background. It prints the address. If a server is already running it reuses it.
5. **Hand over.** Give the user the link and stop. Say that research starts when they open it, and that the facts and decisions are theirs to make there.

## Rules
- Change Playout's files only through `playout` commands: never edit by hand anything in `.playout/` (`record.json`, logs, `playout.json`, the settings and audit logs), an item's `item.md` or other files under `work/`, or any row or cell of `BACKLOG.md`. Setting up a new project (step 2) and filing a question (next rule) are the only exceptions.
- To ask a person about a backlog item, make exactly two edits. First add `work/<ID>/decisions/D-NN.md` with the next free number (`D-01` when there is none), in this shape:

  ```
  # D-NN: <the question as a short title>

  Status: Open

  ## Question
  <enough context to decide>

  ## Options
  - A: <label>. <what it means and costs>
  - B: <label>. <what it means and costs>

  Recommendation: A. <why>

  ## Answer
  ```

  Then change that item's Status cell in `BACKLOG.md` to `Needs decision`, and nothing else in the file. Never answer it yourself: the person reads it with `playout answer "<project>" <ID> <D-NN>` and answers with `playout answer "<project>" <ID> <D-NN> <letter> --revision <revision shown>`, or in the phone app, which sets the Status back. If they answered in the file and no decision of the item is still Open, set that one cell back: `In progress` when you are working on it, otherwise the first status listed under "How this works". When the repository has `work/check.mjs`, run `node work/check.mjs` after; it must pass.
- Never answer the facts or choose the options yourself. Those are the user's decisions.
- Never start building the feature. Building starts from the work orders, after the user hands off the slice.
- Do not run `playout run --auto` unless the user asks for an unattended run.
- If `playout providers` shows no signed-in agent tool, say which ones Playout can use (Claude Code, Codex, any ACP agent) and stop.

## Building from a work order without Playout
Exported work orders are in `<project>/.playout/features/<feature id>/out/orders/`, one file each, with drawings in `out/wires/`. An order says what a person should be able to do and see. How to build it is yours to choose.

If a line of an order is wrong or cannot work (a "Done when" line no code can meet, a part the platform does not have, a rule the repository contradicts), do not edit the order or the spec. Report it, then go on with the rest, or stop if the order cannot be built without that line:
- `playout report "<project>" --order <id> --spec <spec_version> --line "<the line, copied as written>" --happened "<what you found>" --fix "<what it should say>"`
- Without the command, write a file in `<project>/.playout/reports/` (any name ending in `.md`) with the lines `order:`, `spec:`, `line:`, `happened:` and `fix:`. Each order ends with the same lines filled in.

Playout does not need to be running. A person sees the report on that line, corrects it or says why it stays, and the next agent is told what changed.

When you finish or stop, tell Playout how the order ended. It changes that order's state and nothing else, and a person can undo it:
- `playout update "<project>" --order <id> --spec <spec_version> --status done --did "<what you changed>" --checks "<commands you ran and whether they passed>"`
- Not done: `--status question --why "<your question>"`, or `--status blocked --why "<what blocks it>"`.
- Without the command, write a file in `<project>/.playout/updates/` (any name ending in `.md`) with the lines `feature:`, `order:`, `spec:`, `status:`, `did:`, `checks:`, `why:` and `by:`.

After a "done", Playout checks the work against the spec. Copy the item again to see the verdict on its scenario.

A person can also copy any backlog item from Playout and paste it to you. That text names the files to read, where the item stands and the same way to report back.

## Later, when the user comes back
- "Build the work orders": `playout build "<project>" <feature id>`. Playout then runs the checks and the review on its own and gives every scenario a verdict (unless the project turned that off; then run `playout review "<project>" <feature id>`). Report the checks and any scenario that was missed or could not be checked.
- "Export the spec": `playout export "<project>" <feature id>`; the files are in `<project>/.playout/features/<feature id>/out/`.
