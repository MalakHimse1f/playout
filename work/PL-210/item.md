# PL-210: Concept checks miss script-set page sizes and never check the prototype; errors show local paths

Bug
Category: Moderate bugs
Parent: PL-203
Serves: Better tools
Changes: flow concept checks

## Current behavior

Since PL-203 (review 2026-12-05): the page-sizing check reads only the text, so it misses unquoted `style` attributes and sizes set by script, and the working prototype (`app/index.html`) is not checked at all. A failed change's error message shows full local file paths.

## Desired behavior

The sizing check also catches unquoted style attributes and checks the prototype after it renders; error messages name files relative to the concept.

## Definition of done

```gherkin
Scenario: Prototype sizes the page
  Given Make it work returns a prototype whose script sets body height to 2000px
  When Playout checks the reply
  Then the reply is sent back with \"the prototype sets the page size\"
```
