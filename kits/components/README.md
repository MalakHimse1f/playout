# Component kits

A kit says what each wireframe node is built with. `swiftui.json` is built in. To add yours, copy it and edit.

1. File: `{ v: 1, id, name, platform, min_os, catalog: [entry] }`. `id` matches `"kit"` in `playout.json`.
2. Entry: `{ node, name, built_with, kind, limits? }`, one per `node`.
3. `node`: a node type from `guidance/wire.md`, or `nav`, `nav-item`, `tabs`, `tab`, `panes`, `sheet`, `alert`, `action`.
4. `name`: what your team calls it. `built_with`: the real API or component a developer would use, variants included.
5. `kind`: `sdk` (the platform's own), `design-system` (yours, shared) or `custom` (written for this product).
6. `limits`: a real constraint a designer must respect, such as a maximum item count. Leave it out when there is none.
7. Only nodes listed in a project's catalog may be drawn; leave out what your team does not offer.

`examples.js` holds three example screens used by the kit demo and the tests.
