# For agents working on this repository

Two sites live here: the **outer site**, the landing page that GitHub Pages serves from the root (`index.html`, `styles.css`, `assets/`, `CNAME`), and the **inner site**, the members' forum in `server/`, which runs on its own server and keeps its data in `server/data/` (or the volume at `/data` on Fly.io). `README.md` says how each is run and published.

## Standing instructions from the owner

1. **Never erase the site's current data.** Every update must leave what the site holds as it was: the database, members' pictures, linked accounts, `NUMBERS_KEY`, the landing page's content. Migrations only add; retired features are put away behind a flag, not deleted; experiments run against a scratch `DATA_DIR`, never `server/data/` or the live forum. The full rule, which applies to every change, is in [`.cursor/rules/preserve-site-data.mdc`](.cursor/rules/preserve-site-data.mdc). Read it before touching `server/src/db.mjs`, the data folder, `fly.toml`, the `Dockerfile` or anything that deploys.
2. **The repository is public.** Nothing private goes into git: no data, no `.env`, no keys, no telephone numbers, no members' names.
3. **Do not commit, push or deploy unless asked.**

## Pushing from the inner site to the outer site

The groundwork is in `server/src/outer.mjs` and `server/bin/outer.mjs` (see "From the forum to the landing page" in `README.md`). It gathers what would go out and can show it; the step that sends is deliberately not written yet.
