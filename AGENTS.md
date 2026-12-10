# For agents working on this repository

Two sites live here: the **outer site**, the landing page that GitHub Pages serves from the root (`index.html`, `styles.css`, `assets/`, `CNAME`), and the **inner site**, the members' forum in `server/`, which runs on its own server and keeps its data in `server/data/` (or the volume at `/data` on Fly.io). `README.md` says how each is run and published.

## Standing instructions from the owner

1. **Never erase the site's current data.** Every update must leave what the site holds as it was: the database, members' pictures, linked accounts, `NUMBERS_KEY`, the landing page's content. Migrations only add; retired features are put away behind a flag, not deleted; experiments run against a scratch `DATA_DIR`, never `server/data/` or the live forum. The full rule, which applies to every change, is in [`.cursor/rules/preserve-site-data.mdc`](.cursor/rules/preserve-site-data.mdc). Read it before touching `server/src/db.mjs`, the data folder, `fly.toml`, the `Dockerfile` or anything that deploys.
2. **The repository is public.** Nothing private goes into git: no data, no `.env`, no keys, no telephone numbers, no members' names.
3. **Always push after changes; deploy nothing unless asked.** Every change you make goes to git, every time, without waiting to be asked: no session ends with work of yours that is only on this machine. When a change you made is done and checked (`npm test` in `server/`), stage only the files you changed, commit, push the working branch, open a pull request into `main` and merge it, which is what publishes the landing page. Leave out every file you did not change, the owner's uncommitted work among them, and say in the hand-over what went out. This does not reach the forum: no `fly deploy`, and nothing done to the live forum or its data, unless the owner asks for it.

## Pushing from the inner site to the outer site

The groundwork is in `server/src/outer.mjs` and `server/bin/outer.mjs` (see "From the forum to the landing page" in `README.md`). It gathers what would go out and can show it; the step that sends is deliberately not written yet.
