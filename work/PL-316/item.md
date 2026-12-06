# PL-316: Agents started in a cloned folder may load that folder's own agent config

Bug
Category: Serious bugs
Parent: PL-148
Serves: Better tools
Changes: flow agent runs

## Current behavior

Found by the PL-148 review (2026-12-06). Playout now runs only trusted commands, but agents it starts in a cloned folder may load that folder's own agent configuration: opencode's project `opencode.json` (MCP servers and plugins), and Gemini or Antigravity workspace settings. Claude (`--restricted`) and Codex already ignore project config; the other adapters have not been checked.

## Desired behavior

Every agent adapter starts its agent so that configuration in the project folder cannot add MCP servers, plugins, tools or commands, or Playout asks the owner to trust that configuration first.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): per adapter, checked against the adapter code and each CLI's own help. Claude (`--restricted` ignores user, project and local settings files, so `.claude/settings.json` hooks and plugins; `--strict-mcp-config` ignores `.mcp.json`; `--disable-slash-commands`) and Codex (`--ignore-user-config` skips `$CODEX_HOME/config.toml`, where Codex keeps which projects are trusted, so a project's `.codex/config.toml` never loads; plugins and hooks disabled) already ignore project settings: confirmed on this computer with Claude Code 2.1.336 and codex-cli 0.174.0 against a throwaway folder whose hook and MCP server leave a mark, with no sign-in and no request leaving the computer. OpenCode, Pi, Muse Code and Grok Build only answer text in an empty scratch folder (OpenCode also with `OPENCODE_DISABLE_PROJECT_CONFIG=1`) and refuse to build. The ACP agents (Antigravity, Gemini, Kiro, fx and the providers file's, which may be OpenCode's `opencode acp`) work in the folder itself and have no flag that keeps its settings out, so they start there only once the owner trusted each settings file they would see.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the check is in `runAgent`, which every agent start goes through (src/server/runner/index.js, src/server/agent-config.js). An ACP agent given tools does not start while a settings file in its folders (and the folders above, up to the repository's top, never the home folder) is untrusted; a text-only run works in an empty folder and is not checked. The files counted are those that can start a process or add a tool: `.gemini/settings.json`, `.gemini/extensions`, `.kiro/settings`, `.kiro/hooks`, `.kiro/agents`, `opencode.json`, `opencode.jsonc`, `.opencode`, `.mcp.json`, `.claude/settings.json`, `.claude/settings.local.json`, `.cursor/mcp.json`, `.cursor/hooks.json`, `.codex/config.toml`. Instruction files (AGENTS.md, CLAUDE.md, GEMINI.md, rules, skills) are text and do not count.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): trust reuses PL-148's store and dialog. The owner is asked up front, where PL-148 asks about commands (a build, a review, a phone build, the command line's `playout trust`), and only when the project's settings or the build's crew name an agent that loads folder settings, so a project built with Claude or Codex is never asked about its `.claude` or `.mcp.json` files. The dialog lists each file under "Agent settings", by its path from the project's folder (`opencode.json`, `.gemini/settings.json`); the owner opens the file to read it. Trust is kept in `$PLAYOUT_HOME/trusted-commands.json` under `agentConfigs`, by file name and a hash of the exact content, for every folder, because a build's work tree holds the same files as the folder it came from; any change asks again. An agent chosen elsewhere (a feature's discovery crew, say) that finds untrusted settings stops with an error that names the files and says how to trust them.

Decided 2026-12-06 by the PL-316 review for Lane (Lane may change it): the list also counts files that let a tool run without asking or that other readers load: `.gemini/policies`, `.amazonq/mcp.json` and `.amazonq/cli-agents` (Kiro still reads them), `.cursor/cli.json`, and `.claude/agents` and `.claude/skills`, whose headers can name MCP servers and hooks. A settings folder is hashed whole, links followed; one too large to read whole (over 2000 files) is never trusted. The hold also looks in the feature's work trees, where the agents work: settings an earlier build's agent left there, or files a work tree holds differently from the folder, are asked about before the next build instead of stopping each agent.

## Definition of done

```gherkin
Scenario: A clone with an opencode.json MCP server
  Given a cloned project has an opencode.json that starts an MCP server
  When the owner builds a slice with opencode
  Then that MCP server does not start unless the owner trusted it
```
