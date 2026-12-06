# PL-406: A review merge can stop at a commit signing prompt

Bug
Category: Moderate bugs
Parent: PL-211
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-211 run and review (2026-12-06). The `commit-tree` call in `src/server/work-trees.js` (~512) lacks `--no-gpg-sign`, so a global `commit.gpgsign` setting could prompt for a passphrase or hang during a review merge.

## Desired behavior

Playout's own bookkeeping commits never ask to sign, or say plainly that signing is needed.

## Definition of done

```gherkin
Scenario: Signing turned on globally
  Given git is set to sign every commit
  When the owner merges back after a review
  Then the merge does not wait for a signing prompt
```
