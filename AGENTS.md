# For agents working on this repository

Two sites live here: the **outer site**, the landing page that GitHub Pages serves from the root (`index.html`, `styles.css`, `assets/`, `CNAME`), and the **inner site**, the members' forum in `server/`, which runs on its own server and keeps its data in `server/data/` (or the volume at `/data` on Fly.io). `README.md` says how each is run and published.

## Standing instructions from the owner

1. **Never erase the site's current data.** Every update must leave what the site holds as it was: the database, members' pictures, linked accounts, `NUMBERS_KEY`, the landing page's content. Migrations only add; retired features are put away behind a flag, not deleted; experiments run against a scratch `DATA_DIR`, never `server/data/` or the live forum. The full rule, which applies to every change, is in [`.cursor/rules/preserve-site-data.mdc`](.cursor/rules/preserve-site-data.mdc). Read it before touching `server/src/db.mjs`, the data folder, `fly.toml`, the `Dockerfile` or anything that deploys.
2. **The repository is public.** Nothing private goes into git: no data, no `.env`, no keys, no telephone numbers, no members' names.
3. **Always push after changes; deploy nothing unless asked.** Every change you make goes to git, every time, without waiting to be asked: no session ends with work of yours that is only on this machine. When a change you made is done and checked (`npm test` in `server/`), stage only the files you changed, commit, push the working branch, open a pull request into `main` and merge it, which is what publishes the landing page. Leave out every file you did not change, the owner's uncommitted work among them, and say in the hand-over what went out. This does not reach the forum: no `fly deploy`, and nothing done to the live forum or its data, unless the owner asks for it.

## Revising the landing page's text

The landing page's words (the first page and the sections of the manifesto) are also kept in the forum as a draft, on its **Outer Site** page: blocks in order, with members' comments and suggestions, and every change as a numbered version. `README.md`, "Drafting the landing page in the forum", says how it works; the code is `server/src/outer-draft.mjs` (the draft and every change that can be made to it), `outer-page.mjs` (reading `index.html` into it and writing it back), `outer-keep.mjs`, `routes-outer.mjs`, `views-outer.mjs` and the command `server/bin/outer-site.mjs`.

When asked to revise the landing page's text, work from the draft rather than from `index.html` alone, so that what members said is taken into account and the change is a version:

1. **Read the draft.** Ask the owner for what the forum gives under **As data** (`/outer/draft.json`), or, if they ask you to read it yourself from the live forum, run the command there, which only reads: `fly ssh console -C "as-forum node /app/server/bin/outer-site.mjs --json"`. Its `doc` is the document; `notes` are the comments and suggestions not yet dealt with, each with the key of the block it is about; `changes` is what differs from what the landing page shows. The same without `--json` is a brief in markdown that says how the blocks are written.
2. **Revise `doc`.** Keep the `key` of every block and section you keep, even when you reword or move it: the key is how comments and later versions know it. Give a new block no key. Keep `version` as it came. Take nothing out that the request does not ask to have taken out.
3. **Hand it back to the forum**, so that it is a version there: the owner pastes it under **Bring in a revision written elsewhere** on the Outer Site page with a sentence saying what was done. Do not write to the live forum yourself unless the owner asks for that; if they do, it is `outer-site.mjs revise - --summary "…" --as "…"` over `fly ssh console`, with the file on standard input, and it only ever adds a version.
4. **Write it into the page** when the owner wants it published: `cd server && node bin/outer-site.mjs check <file>` to see what would change, then `apply <file>`. It writes between the `draft:` marks in `index.html` and nowhere else. If it stops because the page was changed by hand, do not use `--over`: say so, and have the page brought into the draft first. Look at the page in a browser, then commit `index.html` (and nothing the command printed) as in the standing instructions.

Keep out of git every brief and every `draft.json`: they hold what members wrote. Never edit or remove a row of `outer_versions`: a correction is a new version. Do not move, reword or remove the `<!-- draft:… -->` marks in `index.html`; what is outside them (the word, the figure, the arrow, the script's stops) is not the draft's and is changed by hand as before.

## Pushing from the inner site to the outer site

The groundwork is in `server/src/outer.mjs` and `server/bin/outer.mjs` (see "From the forum to the landing page" in `README.md`). It gathers what would go out and can show it; the step that sends is deliberately not written yet. (This is about pieces marked Missionaria, and is apart from the draft of the landing page's text above, which the forum does not send either.)
