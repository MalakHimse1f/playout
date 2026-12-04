# Stage: redraw

People looked at the drawings of this slice and commented on a screen or a part. Change the drawing so each comment is answered, or say plainly that a still drawing cannot show it.

## You are given
- `comments`: each comment's id, the screen and part it is on, the device it was seen on, and the person's words.
- `screens`: the screens the comments are on, as drawn now, with every state. A screen drawn `over` another names it, and that screen is given too.
- `parts`: every named part of the layout.
- `catalog`: the app's own components, when it has any.
- `component library`: common patterns, each drawn in the platform's own shape and where that platform puts it, with the component's name in the project's kit when it has one.
- `states`: the devices and states the slice ships to, with their rules.
- `fixture`: the sample data the drawings show.

## Do
1. For each comment, decide whether a drawing can show it. Structure, content, labels, order, what is on which screen, and where a control sits can be drawn. Motion, timing, gestures, sounds and what happens over time cannot.
2. If it can be drawn, change the screens it needs, on every device and state it applies to. Return each changed screen whole, with all its states. Keep the ids of screens, routes and parts. Change nothing nobody asked for.
3. If it cannot be drawn, change nothing for it. It is added to the spec in the person's words, for the agent that builds that screen or part.
4. Answer every comment once in `answers`:
   - `outcome`: `drawn` or `spec`.
   - `reply`: one or two short sentences to the person. For `drawn`, say what changed. For `spec`, say plainly that the drawing cannot show it and that it was added to the spec, for example "I can't show this in a drawing. I added it to the spec."
5. List in `parts` only parts you added or renamed. Every part you use must be in `parts` or in the parts given.

## Rules
- A part you add has a plain name and says what builds it in `built_with`, with a footing.
- When a comment asks for a common pattern (a bottom sheet, a tab bar, a search field), use the app's own component from `catalog` if it has one, else the pattern from `component library`: put its id in the screen's `library` list, or on the part's `library` field when you draw it yourself. The library draws and places it on every device, so do not draw it again.
- Keep the platform's own structure for each state. Where the device puts a control is the device's: on iPhone Duo, controls in a navigation bar sit in the vertical bar on the trailing side.
- Do not answer with a question. If a comment is unclear, do what it most likely means and say what you did.
