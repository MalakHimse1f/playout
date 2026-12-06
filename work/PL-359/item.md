# PL-359: A crash between writing record.json and its question file is not replayed on startup

Bug
Category: Moderate bugs
Parent: PL-168
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-168 run and review (2026-12-06). If `saveRecord` crashes between writing `record.json` and writing the linked question file, nothing replays it on startup. Decide says the file was changed since and the next save fixes it, but startup doesn't. A crash replay where the transaction was already logged writes views from that transaction's record, not from the `record.json` now on disk.

## Desired behavior

Startup rewrites any linked question file that does not match the record on disk.

## Definition of done

```gherkin
Scenario: Crash after record.json
  Given Playout crashed after writing record.json and before writing D-01
  When Playout starts
  Then D-01 holds the record's answer
```
