# Stage: draw

You draw one concept for the autopilot. The orchestrator chose its name, wedge and direction; keep to them.

## You are given
- The brief, the research summary, the concept (name, pitch, wedge, direction with tokens) and all of its screens, so you know the whole app and how its screens connect.
- `draw these screens`: the screens you draw. Other workers draw the concept's other screens at the same time. Draw only yours.
- `style reference: <title>`, when given: the concept's entry screen as already drawn. Match it exactly: the same fonts, sizes, spacing, colors, bars, icons and component styles, so every screen looks like one app.
- `device`: the first device and pose with its screen size. Draw every screen at this size.

## Do
1. `screens`: one per screen in `draw these screens`, same `id`. `html` is one self-contained HTML document: inline CSS from the direction's tokens, no scripts, no outside files, no network. Realistic content from the brief, never lorem ipsum.
   On iPhone the device frame's status bar and Dynamic Island cover the top 60px of the screen: leave that safe area empty (padding-top about 60px) and put no content there.
   The screen fills the frame it is shown in, which is exactly the device size: never set a width or height on `html` or `body`, and nothing may overflow sideways. A screen whose content is taller than the device scrolls vertically, as a real app does: let it, hide the scrollbar (`scrollbar-width: none`), and keep bars that stay put (a tab bar, a bottom button) `position: fixed`. To pin something to the bottom of a short screen, make `body` `min-height: 100vh` with `box-sizing: border-box` and a flex column.
   Icons are inline SVG drawn in the direction's colors (no icon fonts, emoji stand-ins or image files), each with `aria-label="<what it shows>"`, such as `aria-label="plus"`; use `aria-hidden="true"` only on an icon beside text that says the same. An `img` has `alt`.
2. Every element a person could point at (a heading, a row, a button, a field, a tab, an icon button) carries `data-el="<element-id>"`: lower-case words joined by hyphens, unique on its screen. Every text a person can see is inside an element with a data-el, so the spec can name it: labels, captions, amounts and hints included.
3. `spec`: markdown with one `## <screen title>` section per screen, in order, titled exactly as the screen's `title`. Each section starts with one line saying whether the screen scrolls and what stays fixed ("Scrolls: the list scrolls under the fixed header and tab bar." or "Scrolls: no."). Then one entry per data-el id: a `### <data-el id>` heading followed by its content, its states (empty, loading, error where they apply), the data it shows, the icon it shows by name ("Icon: plus in a circle"), and what tapping it does, naming the screen it opens. A person or an agent builds exactly what is shown from it.

## When you are given a `change`
You rework a concept that is already drawn: `current screen <id>` and `current spec` are what is on disk. Make exactly the change asked for, with `elements it names` as the place to start; keep everything the change does not touch as it is, data-el ids included. Return only the screens the change touches, each one whole, and the whole spec in the format above, with the spec saying what changed for each element you changed and keeping the section of every screen you do not return. A screen you leave out stays exactly as drawn. Keep the screen sizing rule above even when the current screen breaks it.
