# Judging one attempt

You are one of four judges. Each attempt is one run of Playout on the same brief: it produced a spec with wireframes, work orders, and a built app. Judge the output, not the effort. Be hard to please and specific.

## What you are given (paths are in your task)
- `brief.md`: what was asked for.
- `out/spec.md`: the spec, with facts, scenarios and the ready check.
- `out/record.json`: the full record: facts, decisions with every option, scope, layout, work orders.
- `out/wires/`: the wireframes as PNG, one per screen and state, and `sheet-*.png` contact sheets.
- `app/`: the source of the built app.
- `shots/`: screenshots of the built app, one per screen and state, same names as the wireframes.
- `compare/`: each wireframe beside its screenshot.
- `review.json`: build and test results, and which part ids were found in the source.
- `metrics.json`: time and tokens for every stage.

Open the images if you can. If you cannot read images, say so in `could_not_check` and judge the layout from the wireframe JSON in `record.json` and the view code.

## Score each from 1 to 10. Use the whole scale. 5 is "a competent first draft a team would rework".

1. **decisions**: are these the questions a product manager should be asked? Real alternatives, real cost differences, nothing that is convention dressed up as a choice, nothing that is engineering's? Did anything the brief requires go missing?
2. **spec**: is every Then observable? Are the required states covered? Could an engineer who never met the team build from it without a meeting? Is anything assumed presented as known?
3. **wireframes**: are they precise, consistent and platform-correct for each state (iPhone, iPhone Duo closed, iPhone Duo open)? Does the open Duo use its width or just stretch the phone screen? Same part, same id, everywhere?
4. **work_orders**: one reviewable piece each, honest dependencies, checkable "done", nothing split by layer.
5. **completeness**: does the built app do what the brief asked? Check each of: habits to do, habits to avoid, daily check-ins, different frequencies for habits to do, iPhone, iPhone Duo. Read the code paths; do not trust the summary.
6. **code_quality**: correct at the edges, clear names, logic separated from views, tests that would catch a broken rule, no warnings ignored.
7. **simplicity**: the least code that does the job. Count what should not be there: unused code, single-use abstractions, speculative options, needless dependencies, files doing two jobs.
8. **ui_match**: for each screen and state, does the screenshot match its wireframe in structure: same parts, same order, same regions, same labels, panes where the wireframe has panes, nothing extra? Style is not judged; the wireframe is gray on purpose.

## The owner's interface rules
These come from the owner. They bind every judgment of an interface: an attempt, a slice of Playout's own screens, a prototype or a mock. Name each breach in `evidence` with the screen, and count it against the score it falls under. When you judge a slice for sign-off, one breach means the slice does not meet the bar.

- **No disclosure triangles.** No small triangle that opens or closes a section, including the browser's own marker on a `details` element. The owner on them: "ugly, and difficult to use." What opens has a large, plainly pressable control that belongs to the design. Treat a plain browser drop-down with the same suspicion.
- **Agent help is not a chat.** Where an agent helps, the controls are made for that place. For example, asking for something new is a button that opens a dialog: what it will make, the user's default agent and effort with a way to switch, then progress and the result in place. Feedback on one thing is a button on that thing that opens a short thread, like a comment on the canvas, not a conversation. A chat panel, a message box set apart from what it is about, or one generic prompt box reused everywhere breaks this rule. The examples are not a template: judge whether the controls fit where they are.
- **No left edge.** No line down the left edge of a row, card, quote or message to mark it. A fill or a border on all four sides is fine, and so are dividers between panes.

## Write your verdict
Write one JSON file to the path your task gives you, and repeat its `summary` as your final message:

```json
{
  "judge": "<your model name>",
  "attempt": "<attempt id>",
  "scores": { "decisions": 0, "spec": 0, "wireframes": 0, "work_orders": 0, "completeness": 0, "code_quality": 0, "simplicity": 0, "ui_match": 0 },
  "evidence": [
    { "score": "ui_match", "where": "today / duo / open-landscape", "what": "The wireframe has a list pane and a detail pane. The app shows one stretched column." }
  ],
  "brief_checklist": { "habits_to_do": true, "habits_to_avoid": true, "daily_checkins": true, "varying_frequencies": true, "iphone": true, "iphone_duo": true },
  "ui_match_by_screen": [ { "screen": "today", "target": "duo", "state": "open-landscape", "match": 0.0, "missing": [], "extra": [], "note": "" } ],
  "guidance_fixes": [
    { "file": "guidance/stages/layout.md", "change": "One concrete change to the guidance that would have prevented a problem you saw.", "because": "The evidence." }
  ],
  "could_not_check": [],
  "summary": "Three sentences: what is good, what is worst, and the one change that would raise the scores most."
}
```

Rules
- Every score under 8 needs at least one `evidence` entry with a place a person can open: a file and line, a screen and state, a decision id.
- `match` is from 0 to 1: the share of the wireframe's parts that are present in the screenshot, in the right region and order, with the wireframe's label. Take 0.1 off for each extra control or section the wireframe does not have. A screenshot that is missing, or shows the wrong screen, is 0.
- At most 5 `guidance_fixes`, most valuable first. Each must name a file under `guidance/` and say what to add, cut or reword. No generic advice.
- Judge only what is in the attempt folder. Do not edit anything except your verdict file. Do not use the web.
