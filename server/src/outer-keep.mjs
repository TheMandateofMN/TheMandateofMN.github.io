/*
 * The draft of the outer site as it is kept: what src/outer-draft.mjs works
 * out, written down by src/db.mjs. The pages of the draft (src/routes-outer.mjs)
 * and the command that goes with it (bin/outer-site.mjs) both change it from here,
 * so that whichever does, it is done the same way: a change is made to the
 * draft as it stands at that moment and kept as the next version, and what
 * changes nothing is not a version.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { config, REPO_ROOT } from "./config.mjs";
import { outerDraft, transaction } from "./db.mjs";
import { changes, DraftError, exported, rekey, same, sound } from "./outer-draft.mjs";
import { read } from "./outer-page.mjs";

/* the most of a page that is read when it is fetched: the landing page is a hundredth of this */
const MOST_PAGE = 2 * 1024 * 1024;

/** by whom a version was made: a member, by their number here, or a command, by what it says it is */
const maker = ({ userId = null, madeBy = null }) => ({ userId, madeBy: userId ? null : madeBy || "a command" });

/**
 * Changes the draft. `work` is handed the document as it stands and the version that is, and
 * returns { doc, summary } as the changes of src/outer-draft.mjs do; a summary of "" says
 * nothing was changed, and then nothing is kept. It answers { n, changed, summary } and whatever
 * else `work` returned.
 */
export function change(work, by = {}) {
  return transaction(() => {
    const latest = outerDraft.latest();
    if (!latest) throw new DraftError("Nothing has been drafted yet: bring in the landing page first.");
    const { doc, summary, ...rest } = work(latest.doc, latest);
    if (!summary) return { ...rest, n: latest.n, changed: false, summary: "" };
    return { ...rest, n: outerDraft.save({ doc, summary, base: latest.n, ...maker(by) }), changed: true, summary };
  });
}

/** where the landing page is read from: what OUTER_PAGE says, or index.html beside the forum, or the landing page itself */
export const pageFrom = () => config.outerPage || (existsSync(join(REPO_ROOT, "index.html")) ? join(REPO_ROOT, "index.html") : config.landingUrl);

/** the landing page's source, and where it was read from */
export async function landingPage(from = pageFrom()) {
  if (!/^https?:\/\//i.test(from)) {
    if (!existsSync(from)) throw new DraftError(`There is no landing page at ${from}.`);
    return { source: readFileSync(from, "utf8"), from };
  }
  let answer;
  try {
    answer = await fetch(from, { headers: { accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new DraftError(`The landing page could not be reached at ${from}.`);
  }
  if (!answer.ok) throw new DraftError(`The landing page answered ${answer.status} at ${from}.`);
  const source = await answer.text();
  if (source.length > MOST_PAGE) throw new DraftError("What came back is far too long to be the landing page.");
  return { source, from };
}

/**
 * Brings a page into the draft: what the page says becomes the next version. Whatever in it is
 * what the draft already had keeps its key, so that what was said of a block is still about it.
 * A page that says what the draft already says changes nothing.
 */
export function take(source, by = {}) {
  const found = read(source);
  return transaction(() => {
    const latest = outerDraft.latest();
    const doc = rekey(found.doc, latest?.doc ?? null);
    if (latest && same(doc, latest.doc)) return { n: latest.n, changed: false, summary: "" };
    const differences = latest ? changes(latest.doc, doc).length : 0;
    const summary = latest
      ? `Brought in the landing page as it stands, which differs from version ${latest.n} in ${differences} ${differences === 1 ? "place" : "places"}.`
      : "Brought in the landing page as it stands.";
    return { n: outerDraft.save({ doc, summary, base: latest?.n ?? null, ...maker(by) }), changed: true, summary };
  });
}

/**
 * Keeps a whole document as the next version: one that was revised elsewhere and is handed
 * back. Its blocks keep the keys they are given in it; one with no key is new, unless it says
 * just what a block that has gone from the document said, and is then that block. What was
 * handed out says which version it is (`version.n`); a revision of a version that is no longer
 * the latest is refused, unless `over` says to keep it all the same.
 */
export function revise(given, { summary = "", over = false, ...by } = {}) {
  if (!given || typeof given !== "object") throw new DraftError("That is not a draft.");
  return transaction(() => {
    const latest = outerDraft.latest();
    const doc = rekey(sound(given.doc ?? given), latest?.doc ?? null);
    if (latest) doc.next = Math.max(doc.next, latest.doc.next);
    if (latest && same(doc, latest.doc)) return { n: latest.n, changed: false, summary: "" };
    // what it was revised from is said in what was handed out: if the draft has moved on since, keeping this would undo that
    const from = Number(given.version?.n) || null;
    if (latest && from && from < latest.n && !over)
      throw new DraftError(
        `That was revised from version ${from}, and the draft is now at version ${latest.n}: keeping it would undo what was changed since. Revise from the draft as it is now, or say that it is to be kept all the same.`
      );
    const said = String(summary).replace(/\s+/g, " ").trim() || (latest ? `Revised: ${changes(latest.doc, doc).length} changes.` : "Drafted.");
    return { n: outerDraft.save({ doc, summary: said, base: latest?.n ?? null, ...maker(by) }), changed: true, summary: said };
  });
}

/** goes back to an earlier version: what it said becomes the next version, and the ones between are kept as they are */
export const restore = (n, by = {}) =>
  change((doc) => {
    const old = outerDraft.get(n);
    if (!old) throw new DraftError("There is no such version.");
    const back = { ...old.doc, next: Math.max(old.doc.next, doc.next) };
    return same(back, doc) ? { doc, summary: "" } : { doc: back, summary: `Went back to version ${n}.` };
  }, by);

/** everything of the draft that whoever revises it needs (see `exported`), as it stands now */
export const gathered = (options = {}) =>
  exported({ latest: outerDraft.latest(), notes: outerDraft.notes.open(), published: outerDraft.published(), history: outerDraft.list(), ...options });
