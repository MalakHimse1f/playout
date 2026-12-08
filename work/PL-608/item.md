# PL-608: A web ref without https:// is read as a file and demotes its line

Bug
Category: Minor bugs
Parent: PL-439
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-439 run and review of PR #8 (2026-12-08). A ref such as "developer.apple.com/design/human-interface-guidelines" has no scheme, so the PL-439 check takes it for a file path, cannot read it, and demotes the line as unreadable evidence.

## Desired behavior

A ref whose first part is a domain name is treated as a web link and not read as a file.

## Definition of done

```gherkin
Scenario: Bare web ref
  Given a convention citing "developer.apple.com/design/human-interface-guidelines"
  When ground is applied
  Then the ref is not read as a file
  And the line is not demoted for unreadable evidence
```
