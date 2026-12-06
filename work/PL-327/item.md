# PL-327: Trusting an agent settings file trusts identical copies in every other repository

Bug
Category: Serious bugs
Parent: PL-316
Serves: Better tools
Changes: flow command trust

## Current behavior

Found by the PL-316 review (2026-12-06). Agent settings trust is keyed to the file's name and exact content in every folder, not per project, so work trees just work. But a new clone that carries a settings file identical to one the owner trusted elsewhere is trusted silently, even when that file points at code inside the repository (for example `tools/x.mjs`) that differs there.

## Desired behavior

Trust for agent settings is scoped to the repository (and its work trees), so a copy in another repository asks again.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a repository is named by its Git folder on this computer, read from the files as git finds them: a work tree's `.git` file leads to the repository's own Git folder, so every work tree of a repository shares its trust, while a clone or a copied folder has a Git folder of its own and asks again. A `.git` file counts only when the Git folder it names points back at it and sits in the `worktrees` folder of the repository's Git folder, as git keeps it for each work tree, so a folder unpacked from an archive with a hand-written `.git` file, or with a Git folder of its own naming another repository's as its common one, is not taken for the repository it names; a `.git` that is a link (or a junction) is never followed, so it cannot borrow another repository's Git folder or work tree; any other `.git` file (a submodule's too), and a folder in no repository, is the folder's own. The repository is folded into the hash in the trust key (`agent-config <file> sha256:<hash>`, now of the repository and the content), in `agentConfigsIn` in `agent-config.js`, where every caller gets its keys: the check before an agent starts, a build's hold, and the trust the owner gives. Moving or renaming a repository's folder asks again once.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): agent settings trusted before this change were trusted by content alone, for every repository, and nothing says which repository they were trusted for, so they no longer count: each project's agent settings are asked about once more, at its next build or review with an agent that loads them. The old entries stay in `trusted-commands.json` and match nothing. Trusted commands (PL-148) were kept per project already and are unchanged.

## Definition of done

```gherkin
Scenario: Same opencode.json in a stranger's repo
  Given the owner trusted an opencode.json in project A
  When the owner builds a cloned project B with an identical opencode.json
  Then Playout asks to trust B's opencode.json
```
