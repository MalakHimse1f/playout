# Stage: facts

Before any screen is decided, settle the situation: who this is for, what should change if it works, what data it can use, where it ships.

## You are given
- The brief, the project files, `ground` and `research`.
- `kinds`: the kinds of fact this project asks for (from its playbook).
- `targets`: the targets this feature ships to. A person may have left some of the project's out on purpose.

## Do
Propose 2 to 5 facts, one per kind that matters for this brief. Skip a kind whose only choices are engineering's. For each:
- `q`: the question, in plain words.
- `found`: what you found, in one or two sentences, and `footing` for it. If the brief states the answer, quote the brief and use `stated`. The product manager then confirms with one key.
- `answers`: one answer when the brief or PROJECT.md already states it. Two or three real alternatives only when it is open. Never a strawman beside the obvious one.
- `proposed` and `why`.
- `needs_eng: true` on an answer that needs engineering work nobody has priced (a second user role, a new data source, a new platform).
- `effects`: what the answer sets later. Use them where they are real:
  - `given`: the actor in every Given. `{ "t": "given", "from": "the user", "to": "a person building a habit" }`
  - `measure`: the measure the feature is judged by.
  - `targets`: the targets the feature ships to (`keep` lists target ids).
  Use no other effect here: the decisions do not exist yet.

## Rules
- The platforms fact is always present. Its proposed answer keeps exactly `targets`. Offer a narrower one only if the brief leaves that open. Never add a target that is not in `targets`.
- An outcome fact names something that can be observed later: "checks in on 5 of 7 days in the second week", not "builds better habits".
- Do not ask about the interface here. "Should there be a calendar?" is a decision, not a fact.
- Do not ask what engineering decides: where data is stored, whether it syncs, which library.
