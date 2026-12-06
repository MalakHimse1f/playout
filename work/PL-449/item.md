# PL-449: Assumption limits are only in the page: answer length, secrets and which files evidence may read

Bug
Category: Minor bugs
Parent: PL-219
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). The server accepts an assumption answer of any length; only the page limits it to 1000 characters, and answers aren't checked for secrets. Evidence can name any file under the project or `.playout`, so whether a claim stays a fact reveals whether a guessed word is in that file. When the same text appears as two kinds of assumption, the duplicate is dropped and its changes-the-build flag is lost.

## Desired behavior

The server limits answers and refuses ones that look like secrets, evidence reads only source and doc files, and a duplicate keeps the stronger flag.

## Definition of done

```gherkin
Scenario: Long answer sent straight to the server
  Given an answer of 5,000 characters is sent to the server
  When the operation runs
  Then it is refused
```
