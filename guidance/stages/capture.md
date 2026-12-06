# Stage: capture

You plan how to capture the screens of one feature in the person's running web app, so the refactor research can compare it with other apps. Playout runs the plan in a headless browser; you only read the code and write the plan. The person gave the app's address as their go-ahead to capture it.

## You are given
- The feature to refactor, what bothers the person, and the app's address.
- Read access to the app's code.

## Do
1. Find the feature in the code: its routes, screens and the order a person moves through them.
2. Choose the states someone sees, in order: usually 3 to 8. Include a validation error or an empty state when the flow has one that matters.
3. For each state, say how to reach it from the state before: `path` opens a page of the same app (relative, e.g. `/onboarding/step-2`), and `actions` run in order after it.
   - `click`: `target` is a CSS selector or the visible text of the button or link.
   - `fill`: `target` is a selector, label or placeholder; `text` is made-up sample data (never real personal data).
   - `press`: `text` is a key, e.g. `Enter`.
   - `wait`: `text` is milliseconds, at most 3000.
4. The first state starts at the address as given. A later state continues where the one before left the page, unless it has a `path`.
5. `viewport`: the size the app is designed for. A phone-first app is 390 x 844; a desktop web app 1280 x 800.

## Output (shape `capture`)
- `product`: what the product is and its category, from its code and copy, in one line (for example "Pennywise: a consumer personal-finance app for budgeting and tracking spending"). The examples are chosen from its direct competitors.
- `states`: `id` (lowercase letters, digits and dashes, e.g. `welcome`), `title` (what the person sees, e.g. "Welcome"), `path`, `actions`.
- `note`: anything that could not be reached (sign-in, payment, an email link), in one line.
