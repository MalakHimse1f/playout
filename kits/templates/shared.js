// Blocks the built-in spec templates share, in the template syntax a team's own template uses:
//   {{name}} or {{words.slice}}    a value
//   {{#list}} ... {{/list}}        once per item (once for a true or non-empty value)
//   {{^list}} ... {{/list}}        only when the value is empty or false
// A line holding only a section tag leaves no blank line behind. ~~~ fences code, as ``` does.
//
// Values: title, summary, sliceNumber, nextSlice (the slice after it), sliceCount, size, readyResult, handoff, measure, actor, words.
// Lists: ready, background, scenarios, byConvention, slice2, open, outOfScope, screens, parts,
//   settled, comments, openComments, signoffs, exceptions, assumptions (each with a has... flag).
//   Every list holds records, so name a field inside it: {{#settled}}{{text}}{{/settled}}.
//   The fields of each list are LIST_FIELDS in src/core/render.js.
// A scenario: n, title, system, standIn, fullName, given, when, then, givenClause, whenClause,
//   thenClause, choice, cost, range, reason, tradeoff, setAside, by, on, note, states [state, text].
// A scenario in byConvention was decided by nobody: it has source instead of a choice.
//
// The footing line is always written above a template. Anything the product guarantees that a
// template leaves out is appended below it.

export const status = `**{{words.Slice}} {{sliceNumber}} of {{sliceCount}}.** {{size}}. Ready check: {{readyResult}}.
`;

export const opening = `# {{title}}

{{summary}}

${status}
{{#handoff}}
{{handoff}}

{{/handoff}}
{{#measure}}
Works if: {{measure}}

{{/measure}}
## Ready check

{{#ready}}
- [{{mark}}] {{label}}: {{detail}}
{{/ready}}

{{#hasBackground}}
## Background

{{#background}}
- {{question}} **{{answer}}** ({{how}})
{{/background}}

{{/hasBackground}}
## Scenarios

`;

// What every built-in prints under a scenario, whatever the form of the sentences.
export const choiceLines = `- Chosen: {{choice}}, {{cost}} ({{range}}){{#by}}, by {{by}} on {{on}}{{/by}}
{{#note}}
- Note: {{note}}
{{/note}}
{{#reason}}
- Why: {{reason}}
{{/reason}}
- Trade-off: {{tradeoff}}
{{#standIn}}
- Stand-in for now. Full version in {{words.slice}} {{nextSlice}}: {{fullName}}
{{/standIn}}
- Set aside: {{setAside}}
`;

export const outOfScope = `## Out of scope for this {{words.slice}}

Do not build these. Each one was decided against or deferred.

{{#outOfScope}}
- {{name}}: {{why}}
{{/outOfScope}}
{{^outOfScope}}
- Nothing was set aside.
{{/outOfScope}}

`;

export const notDecided = `{{#hasOpen}}
## Not decided

{{#open}}
- {{title}} ({{words.slice}} {{slice}}): {{choices}}
{{/open}}

{{/hasOpen}}
`;

export const settled = `{{#hasSettled}}
## Settled by convention

{{#settled}}
- {{text}} ({{source}}, {{footing}})
{{/settled}}

{{/hasSettled}}
`;

export const confirm = `## For engineering to confirm

{{#assumptions}}
- {{text}}
{{/assumptions}}
{{^assumptions}}
Nothing is assumed.
{{/assumptions}}
`;

export const decisionRecord = `## Decision record

{{#scenarios}}
- {{title}}: {{choice}}{{#by}}, by {{by}} on {{on}}{{/by}}. {{#reason}}Why: {{reason}} {{/reason}}{{#note}}Note: {{note}} {{/note}}Trade-off: {{tradeoff}} Set aside: {{setAside}}.
{{/scenarios}}
{{#slice2}}
- {{title}} ({{words.slice}} {{nextSlice}}): {{choice}}{{#by}}, by {{by}} on {{on}}{{/by}}. Set aside: {{setAside}}.
{{/slice2}}

`;

export const asDecided = `## Scenarios as decided

{{#scenarios}}
- {{title}}
  - Given: {{given}}
  - When: {{when}}
  - Then: {{then}}
{{/scenarios}}

`;

/** The scenarios nobody has to decide, under their own heading, in a template's own form. */
export const byConvention = (form) => `{{#hasByConvention}}
## Scenarios by convention

Nobody has to decide these. Somebody has to build them.

{{#byConvention}}
${form}
- By convention: {{source}}, {{cost}} ({{range}})

{{/byConvention}}
{{/hasByConvention}}
`;

export const asByConvention = byConvention(`### {{n}}. {{title}}

- Given: {{given}}
- When: {{when}}
- Then: {{then}}`);

const slice2 = `{{#hasSlice2}}
## {{words.Slice}} {{nextSlice}}, already decided

{{#slice2}}
- {{title}}: {{choice}}, {{cost}} ({{why}})
{{/slice2}}

{{/hasSlice2}}
`;

const layouts = `{{#hasScreens}}
## Layouts and components

{{#screens}}
- {{name}} ({{route}}): {{states}}
{{/screens}}

| Part | Id | Built with | Footing |
|---|---|---|---|
{{#parts}}
| {{name}} | {{id}} | {{builtWith}} | {{footing}} |
{{/parts}}

{{/hasScreens}}
`;

const comments = `{{#hasComments}}
## Settled comments

{{#comments}}
- {{author}} on {{on}}: "{{text}}" Settled: {{outcome}}. Backed by {{backers}}.
{{/comments}}

{{/hasComments}}
{{#hasOpenComments}}
## Open comments

{{#openComments}}
- {{author}} on {{on}}: "{{text}}"
{{/openComments}}

{{/hasOpenComments}}
{{#hasSignoffs}}
## Signed off by engineering

{{#signoffs}}
- {{option}} ({{flag}}): {{by}}
{{/signoffs}}

{{/hasSignoffs}}
{{#hasExceptions}}
## Exceptions

{{#exceptions}}
- {{by}}: {{why}}
{{/exceptions}}

{{/hasExceptions}}
`;

export const closing = `${outOfScope}${slice2}${notDecided}${layouts}${settled}${comments}${confirm}`;
