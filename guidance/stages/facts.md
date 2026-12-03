# Stage: facts

Before any screen is decided, settle the situation: who this is for, what should change if it works, what data it can use, where it ships. A fact has no wireframe, because there is nothing to draw.

## You are given
- The brief, the project files, `ground` and `research`.
- `kinds`: the kinds of fact this project asks for (from its playbook).
- `targets`: the targets the project ships to.

## Do
Propose 3 to 6 facts, one per kind that matters for this brief. For each:
- `q`: the question, in plain words.
- `found`: what you found, in one or two sentences, and `footing` for it. If the brief states the answer, quote the brief and use `stated`. The product manager then confirms with one key.
- `answers`: two or three. Real alternatives, not a strawman beside the obvious one. If only one answer is sensible, give that one and a narrower or wider version of it.
- `proposed` and `why`.
- `needs_eng: true` on an answer that needs engineering work nobody has priced (a second user role, a new data source, a new platform).
- `effects`: what the answer sets later. Use them where they are real:
  - `given`: the actor in every Given. `{ "t": "given", "from": "the user", "to": "a person building a habit" }`
  - `measure`: the measure the feature is judged by.
  - `targets`: the targets the feature ships to.
  - `adds` / `drops`: a decision that this answer makes necessary or unnecessary. Use a decision id you expect the next stage to use, and say what it is in `why`.

## Rules
- The platforms fact is always present. Its answers come from `targets`: the project's full list, and a narrower one if the brief asks for it.
- An outcome fact names something that can be observed later: "checks in on 5 of 7 days in the second week", not "builds better habits".
- Do not ask about the interface here. "Should there be a calendar?" is a decision, not a fact.
- Do not ask what engineering decides: where data is stored, whether it syncs, which library.
