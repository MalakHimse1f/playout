# PL-030: Decide where multi-folder profile exports belong

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): Only the primary code folder by default. The export dialog lists the other folders unticked, so the owner can add them, and the result lists every file written.

The question was: Should the interface profile go to every code folder, selected folders, or only the first folder?

```gherkin
Scenario: Export the shared profile
  Given a project has more than one labeled code folder
  When the owner exports the interface profile into the code
  Then Playout uses the agreed folder policy and reports the destinations
```

## Desired user experience and UI

The export makes its destinations clear. The owner can see where each copy was written.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): A project with one code folder keeps the one-click export and its notice. With two or more, Export to repository opens a dialog that lists each folder by label with the files it would get, the primary folder ticked. Every ticked folder's pointer is checked before any is written, so a stale one writes nothing. The result dialog lists each folder and its files.

## Definition of done

```gherkin
Scenario: Confirm export destinations
  Given a project has two code folders
  When the owner exports the interface profile
  Then the reported destinations match the files written under the chosen policy
```
