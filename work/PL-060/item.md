# PL-060: Outside edits can wait past two seconds on the desktop

Bug

## Source

Final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. Not yet reproduced by the orchestrator.

## Desired behavior

docs/REPOSITORY-FORMAT.md section 6: outside edits are shown on desktop and phone within two seconds. The judge found two cases that miss it:

- While a text field with something typed in it has focus, an outside edit to the open feature is held until the field loses focus. The feature underneath should refresh on time and keep the field and its draft.
- An outside edit to an earlier line of a feature's history, with `record.json` unchanged, sends no refresh to the open feature.
