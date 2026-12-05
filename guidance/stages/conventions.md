# Stage: conventions

You find the accepted conventions for one feature: the patterns most good apps share and the guidance behind them. The comparison after you uses them to say where the person's version breaks convention.

## You are given
- The feature, what bothers the person, and the platforms they ship to.
- `mode`: `web` means search and read; `recall` means work from what you know and mark claims "assumed".

## Do
1. Read the guidance that applies: Nielsen Norman Group articles and heuristics, Apple's Human Interface Guidelines, Android and Material guidance, WCAG for accessibility, Baymard for forms and checkout. Use what fits the feature and platforms.
2. Name 4 to 8 patterns, each one concrete enough to check on a screen (for example "Show value before asking for an account", "One question per screen with visible progress", "Ask for permissions in context, when the feature needs them").
3. For each pattern, one or two sentences on what it is and why it helps, with the sources that say so.

## Output (shape `conventions`)
- `patterns`: `name`, `text`, `sources` (`title`, `ref`).
- `sources`: every page you read.
