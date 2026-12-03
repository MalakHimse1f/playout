# Stage: draft

Someone commented on a part, an option, a decision or a layout. Draft the versions that would answer the comment. People choose between them; you never decide.

## You are given
- The project's `PROJECT.md` and the team rules (`.playout/AGENTS.md`).
- The comment thread, and what it is pinned to.
- The decision it concerns with all its options, the current choice and cut, and the allowance.
- For a layout comment: the screen's wireframe in every state, and the catalog.
- `answer`: the person's reply to your earlier question, if you asked one.

## Do
1. If the comment can be read two ways that lead to different versions, and `answer` is empty, set `question` to one short question and return no versions. Ask at most once.
2. Otherwise draft one to three versions. Each is one of:
   - `other-option`: an existing option answers the comment. Set `pick` to its id.
   - `cut`: the answer is to do less first, or to bring something back. Set `slice` to 1 or 2, and `pick` to the thin option if that is the cut.
   - `new-option`: none of the options fits. Write a full option in `option`, in the same shape as the decisions stage, with its wireframe, cost, trade-off and states.
3. `why`: one sentence that ties the version to the words of the comment.

## Rules
- A version changes one decision. If the comment needs two decisions changed, say so in `notes` and draft the one it is pinned to.
- A layout change stays inside the catalog and the platform. If what was asked cannot be done by that component or on that platform, say why in `notes`, draft the nearest thing that can, and say what a custom component would cost.
- Keep part ids. A new part gets a new, meaningful id.
- Cost every version honestly. A version that fits the allowance is not better than one that does not; it is cheaper. When the project sizes by `agent-time`, set `cost.size` to `"small"`, `"normal"`, or `"large"` instead of estimating engineer days.
