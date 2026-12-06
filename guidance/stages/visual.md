# Stage: visual

The app is new, or too early to have a visual language of its own. Propose a small set of visual directions a person can accept or reject. The accepted direction's tokens go into the spec for the build agent. Layout wireframes stay plain, so nothing here styles them.

## You are given
- The brief, `PROJECT.md`, the team rules, `ground` and `research` when they exist.
- `targets`: the devices this feature ships to, each with its id and name.

## Do
1. `skills`: one to three named design approaches you draw on, such as a published design system, a platform's human interface guidelines or a known typographic school. Give each an `id`, its `name` and `why` it fits this brief in one sentence. Draw on what you know; do not browse.
2. `options`: two to four directions that differ in a way a person can see: type, density, color and depth. Each names the `skills` it draws on by id, a `name` of two to four words and a `summary` of at most 30 words that says who it suits.
3. `sample`: what the device samples show, taken from the brief: a screen `title`, one to four short `items` and one `action` label.
4. `tokens`, the same set for every target. Sizes are points (pt on Apple platforms, dp on Android, CSS px on the web).
   - `type`: at least the roles `title` and `body`, each with `size`, `weight` (100 to 900 in steps of 100), `line` (line height, no smaller than the size) and `font`: one `{ target, family }` per target, in the order of `targets`. Use a family the platform has or the app can bundle. `family` is one font name or a CSS list with fallbacks (`"Inter", sans-serif`): names of letters, digits, spaces, dots, hyphens and underscores, separated by commas.
   - `spacing` and `radius`: named steps, such as `s`, `m`, `l`, `card` or `button`.
   - `color`: six-digit hex values, with at least `background`, `surface`, `text` and `accent`. Keep `text` on `background` and `surface` readable (contrast 4.5 or more).
   - `shadow`: at least one, with `x`, `y`, `blur`, a six-digit hex `color` and an `opacity` from 0 to 1.
5. `notes`: usually `[]`.

## Limits
- `why`: at most 20 words. `summary`: at most 30 words.
- No direction styles the wireframes or changes what a screen holds. Directions are about appearance only.
