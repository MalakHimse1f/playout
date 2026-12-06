# PL-294: Font family lists mishandle BlinkMacSystemFont and quoted names with commas

Bug
Category: Minor bugs
Parent: PL-147
Serves: Better tools
Changes: flow visual direction fonts

## Current behavior

Found by the PL-147 review (2026-12-05). The shared font-family handling draws `BlinkMacSystemFont` in quotes, though like `-apple-system` it may need to stay unquoted, and splits a quoted name that contains a comma (`"Foo, Bar"`) at the comma and rejects it.

## Desired behavior

System font keywords stay unquoted, and a comma inside a quoted name is kept as part of the name.

## Definition of done

```gherkin
Scenario: A system stack and a quoted name with a comma
  Given a direction's font family is "Foo, Bar", BlinkMacSystemFont, sans-serif
  When the sample and the prototype draw it
  Then the CSS lists "Foo, Bar", BlinkMacSystemFont and sans-serif as three families
```
