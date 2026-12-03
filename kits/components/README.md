# Component kits

A kit says what each wireframe node is built with. `swiftui.json` is the built-in reference. In Settings → Kits, ask for a proposal using a project-relative source, static attachment or pasted notes. You can also import a revision JSON directly.

The [revision schema](schema.json) defines the file. Use a fresh ID such as `atlas-r2` for each edit. Every part names a node and its real API, a minimum width and height, a growth rule, a drawing, and motion. Facts give quantities their unit and published, derived or estimated evidence. Cite prose limits as `{fact-id}`, for example `Hit area starts at {tap}`.

Use the shared wireframe vocabulary in [the drawing guide](../../guidance/wire.md). Specimens support rest, focus and disabled states, house corner and fill treatments, and short compositions of accepted primitives. Use `static` for controls that do not move. A `linear-width` transition uses width endpoints and a duration fact.

Playout saves each candidate at `.playout/kits/components/<id>.json`. The five machine checks run on its content and the project's device fixtures. A local engineering or lead seat can approve the exact revision after viewing the contact sheet. Approval, trial and choosing the project default are separate actions. Downloading and importing a revision in a second project starts a new local review.

`examples.js` holds three example screens used by the kit demo and the tests.
