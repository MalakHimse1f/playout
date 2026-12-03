// The harnesses T3 Code (MIT) ships as built-in drivers, at pingdotgg/t3code 7b7ca65f9a. See THIRD_PARTY_NOTICES.md.
//   order        ← apps/server/src/provider/builtInDrivers.ts (BUILT_IN_DRIVERS)
//   names        ← packages/contracts/src/model.ts (PROVIDER_DISPLAY_NAMES)
//   defaults     ← packages/contracts/src/model.ts (DEFAULT_MODEL_BY_PROVIDER, DEFAULT_TEXT_GENERATION_MODEL_BY_PROVIDER)
//   binaries     ← packages/contracts/src/settings.ts and packages/provider-*/src/settings.ts (makeBinaryPathSetting)
//   ACP launches ← packages/provider-kiro/src/server/acpSupport.ts (KIRO_ACP_ARGS), packages/provider-fx/src/server/acpSupport.ts
//
// `playout` is the id Playout's settings already use for a harness. `protocol` says how T3 Code talks to it, and
// `runs` whether Playout can run it today: Claude Code, Codex and the ACP agents run through Playout's own adapters.
// The rest are listed with what is missing, so nothing pretends to work.

export const T3_DRIVERS = [
  { kind: 'codex', playout: 'codex', name: 'Codex', binary: 'codex', protocol: 'codex', runs: true,
    defaultModel: 'gpt-6-astra', quickModel: 'gpt-6-luna' },
  { kind: 'claudeAgent', playout: 'claude', name: 'Claude', binary: 'claude', protocol: 'claude', runs: true,
    defaultModel: 'claude-opus-5-5', quickModel: 'claude-haiku-5-5' },
  { kind: 'cursor', playout: 'cursor', name: 'Grok Build', binary: null, protocol: 'sdk', runs: false,
    defaultModel: 'auto', quickModel: 'composer-2',
    missing: 'It runs through the Grok Build SDK worker, which is not ported to Playout yet.' },
  { kind: 'fx', playout: 'fx', name: 'fx', binary: 'fx', protocol: 'acp', runs: true, acpArgs: ['acp'], defaultModel: 'default' },
  { kind: 'opencode', playout: 'opencode', name: 'OpenCode', binary: 'opencode', protocol: 'server', runs: false,
    defaultModel: 'openai/gpt-5', quickModel: 'opencode/big-pickle',
    missing: 'It runs through an OpenCode server the app starts and owns, which is not ported to Playout yet.' },
  { kind: 'antigravity', playout: 'antigravity', name: 'Antigravity', binary: 'agy', protocol: 'acp', runs: true, defaultModel: null },
  // Kiro's default engine is a v2 server T3 Code does not speak, so V3 is requested; --auth-method=cli keeps tokens inside Kiro.
  { kind: 'kiro', playout: 'kiro', name: 'Kiro', binary: 'kiro-cli', protocol: 'acp', runs: true,
    acpArgs: ['acp', '--agent-engine=v3', '--auth-method=cli'], defaultModel: 'default' },
  { kind: 'pi', playout: 'pi', name: 'Pi', binary: 'pi', protocol: 'rpc', runs: false, defaultModel: 'default',
    missing: 'It runs over Pi’s RPC mode, which is not ported to Playout yet.' },
  { kind: 'muse', playout: 'muse', name: 'Muse Code', binary: 'muse', protocol: 'sdk', runs: false, defaultModel: 'default',
    missing: 'It runs through the Muse SDK, which is not ported to Playout yet.' },
  { kind: 'acpRegistry', playout: null, name: 'ACP Registry', binary: null, protocol: 'acp', runs: true, defaultModel: 'default',
    registry: true },
];

/** A model id that means "whatever the harness's own session uses": never sent to the harness. */
export const SESSION_DEFAULT = new Set(['default', 'auto', 'antigravity-default']);

export const driverOf = (playoutId) => T3_DRIVERS.find((d) => d.playout === playoutId) ?? null;
