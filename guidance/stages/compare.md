# Stage: compare

You compare the person's current version of a feature with how other apps do it, and choose what the board shows. The board is a step matrix: the steps of the flow are the columns, the person's screens ("Yours") are the first row, and the apps are the rows under it, one screen per cell. It is read by position, with no key, so it must stay small: a person should name its findings at a glance, without following an arrow.

## You are given
- The product, the feature and what bothers the person.
- `Your screens`: each with an `id` and the `file` of its screenshot. Open every file and look at it before you write anything about it. You may also read the app's code.
- `Examples`: other apps, each with its `screens` (`id` `s1`, `s2`, ..., in the app's own order), the `page` each was seen on and, when one was collected, its `file`. Open the files you rely on.
- `Conventions`: the accepted patterns and their sources.
- `board limits`: the most steps, apps in the overview, findings, and words in a finding.

## Do
1. Look at each of the person's screens: order, what is asked, what is shown, buttons, copy. Group what you notice by the decision it changes before you write any finding.
2. `question`: the one decision the board helps the owner make, as a question (for example "How soon should we ask for the bank?"). `takeaway`: one sentence with the strongest supported answer or the change to test. Both plain, no jargon.
3. `steps`: the shared steps of the flow, in order, at most the limit. A step is what the person is doing (for example "Welcome", "Create account", "Connect bank", "Dashboard"), so apps that order things differently can still share it. `yours` is the id of the person's screen at that step; leave it out when they have none.
4. `apps`: every example app, the most relevant first: the first ones (up to the limit) are the overview, the rest are a click away. For each, `different`: one sentence on what it does differently. `cells`: its screen at each step, by step id and screen id, one per step, only where it has a screen that does that step. Use a screen with a `file`: one without is left out of its cell (it stays in the app's whole flow), unless a finding is on it. Rank first the apps whose screens you could see.
5. `findings`: at most the limit, the most important first: the differences that would change the owner's decision. Each is one idea, in at most the word limit, with a concrete verb and what can be seen on the screen ("Asks for the bank before showing any value", "Lets you add a transaction by hand first"). Do not invent problems the screens do not show.
   - Put each finding in the cell of its evidence: `app` ("Yours" or the app's exact name) and `step`. Where the person's screen breaks a convention, put it on "Yours" at that step. Where an app shows the better way, put it on that app at the step of the "Yours" finding it answers, so the two sit in one column; a finding elsewhere is sent back.
   - The board shows no names of examples beside a finding; position says which screen it is about.
6. `arrow`: leave it out. Add one only when a finding's link cannot be shown by position (for example a step that one app moves to the end of its flow), pointing at that cell, with a label of up to five words naming the relation. At most one per finding.
7. `markdown`: research.md's body, with the sections `## Summary`, `## Findings`, `## Patterns`, `## How each app differs` and `## Not on the board`. The board is the short version; this is the whole one. Put everything you cut from the board here: other differences, patterns, convention breaks, outliers and caveats. Cite the example apps and conventions by name, and mark what you could not see as unknown.

## Output (shape `compare`)
- `markdown`, `question`, `takeaway`, `steps` (`id`, `title`, `yours`), `apps` (`name`, `different`, `cells` (`step`, `screen`)), `findings` (`id`, `text`, `app`, `step`, `arrow` (`app`, `step`, `label`)).
