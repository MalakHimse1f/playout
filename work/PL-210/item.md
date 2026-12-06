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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): since PL-211 the prototype is built from the drawn screens, which lose their script elements but keep their on… attributes (an img's onerror, the body's onload), and the taps' canned text is set as text, never markup; so a script-set size can only come from a drawn screen. One check (src/server/page-size.js) shows each such screen as the demo shows it in the headless browser Playout already uses for measuring, and reads what html and body then declare; drawing and a change send the screen back to the agent that can fix it, and Make a demo checks the screens its prototype is built from.
Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the browser opens only for a screen with something that runs (an on… attribute or a javascript: address); a screen without one is read as text, and with no browser the text reading is all there is.
Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): Make a demo sends its reply back when a drawn screen sets the page size, as the scenario says, though the agent there writes only taps and cannot fix the screen; the run then fails saying which screen to change. Refusing before asking the agent would save two agent calls for concepts drawn before this check.
Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a failed change, Undo or Make a demo names files inside the concept relative to it with forward slashes (".next/spec.md"), and this machine's other folders by their names.

## Definition of done

```gherkin
Scenario: Prototype sizes the page
  Given Make it work returns a prototype whose script sets body height to 2000px
  When Playout checks the reply
  Then the reply is sent back with \"the prototype sets the page size\"
```
