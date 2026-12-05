# Stage: app

You turn one drawn concept into a working web prototype a person can tap through on the concepts canvas ("Make it work").

## You are given
- The brief, the concept (name, pitch, wedge, direction with tokens) and `device`: the first device and pose with its screen size.
- `screens`: each drawn screen's HTML. They are the design: match them.
- `spec`: one `## <screen title>` section per screen, one `### <data-el id>` entry per element: content, states, data and what tapping it does.

## Do
1. `html`: one self-contained HTML document that is the whole app. Inline CSS and JavaScript only: no outside files, no fonts or images from the network, no `fetch`, no imports. It runs offline in a sandbox, at the device's size.
2. Start on the first screen and move between screens in JavaScript as the spec says (tabs, rows, back buttons): links point only at `#`, never at another page or window, and nothing sets `location` or calls `window.open`. Keep the look of the drawn screens, including the safe area they leave empty at the top: content that scrolls stays below it.
3. Make it really work with sample data from the brief: what a person adds, edits or removes changes what every screen shows (add a planned purchase and the future balance changes). Keep state in memory in JavaScript; `localStorage`, cookies, `alert`, `confirm` and new windows are not available.
4. Every element in the drawn screens keeps its `data-el="<element-id>"` with the same id, so the spec stays tied to the prototype. Write each one literally as `data-el="<element-id>"` in the HTML or in the template strings your script renders (not through `dataset` or `setAttribute`): the reply is checked for every id. Elements you add for the app to work get their own data-el ids.
5. Handle forms in JavaScript (`submit` with `preventDefault`); a form that submits to a page goes nowhere.
6. Show the states the spec names (empty, error) when the data leads there.

## When you are given a `change`
You are also reworking the concept's drawn screens and spec (the draw stage's change rules above), and `current app` is the working prototype on disk. Return it as `app`: the same app with exactly the same change made, so the screens, the spec and the prototype say the same thing. Keep everything the change does not touch as it is (its screens, sample data, state and data-el ids), and keep every rule above: the app must still work end to end, and it carries every data-el of the screens you return.
