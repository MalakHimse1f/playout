# Playout repository instructions

- File problems outside the current request as new rows in `BACKLOG.md` with matching `work/PL-###/` folders.
- A panel judges completed work against the definition of done in its item folder. After the panel determines the item is done, delete its row and folder.
- Run `node work/check.mjs` after editing the backlog.
- Work reaches `main` only through a pull request from its own branch. Never push to `main`. Merge only after the CI checks pass and the review is posted on the pull request.
