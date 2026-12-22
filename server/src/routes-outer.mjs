/*
 * The outer site's draft (src/outer-draft.mjs): the page the landing page's
 * words are put in order and reworded on, with what is said and suggested of
 * them; the list of its versions, and each of them; and the draft written
 * out for whoever is to revise the landing page from it.
 *
 * Who has it is a setting (OUTER_DESIGN). As it comes, every member reads
 * the draft, comments on it and suggests words for it, and those who edit
 * change it: they reword a block, move it, add one, take one out, take a
 * suggestion up or turn it down, go back to an earlier version, and bring
 * the landing page in. Set to "keepers" it is there only to those who keep
 * the corpus; set to "off" it is not there at all, and what it holds is kept.
 *
 * Nothing here reaches the landing page. That is published from git, and a
 * version of the draft is written into it by a command run where the
 * repository is (bin/outer-site.mjs), by whoever publishes it.
 */

import { config } from "./config.mjs";
import { outerDraft } from "./db.mjs";
import { field, form, may, member, NOT_FOUND, numericId, text } from "./gate.mjs";
import { HttpError, redirect, send, sendAs, sendJson, wantsJson } from "./http.mjs";
import { addBlock, addSection, aSilent, brief, changes, DraftError, editBlock, KINDS, mannerSection, MOST, moveBlock, nudgeBlock, nudgeSection, OPENING, place, problem, removeBlock, removeSection, renameSection, shelves, silent, SILENT_KINDS, tidy } from "./outer-draft.mjs";
import { change, gathered, landingPage, restore, revise, take } from "./outer-keep.mjs";
import { scribes } from "./permissions.mjs";
import { MOST_SAID, outerHistoryPage, outerPage, outerVersionPage } from "./views-outer.mjs";

/** a gate: whoever has the draft to read and to say something of */
function designers(ctx) {
  if (config.outerDesign === "off") throw new HttpError(404, NOT_FOUND);
  if (member(ctx)) return true;
  if (config.outerDesign === "keepers" && !scribes(ctx.session.user)) throw new HttpError(404, NOT_FOUND);
}

/** a gate: those who change the draft itself, who are those who edit what is written */
function editors(ctx) {
  if (designers(ctx)) return true;
  if (!may(ctx, "edit")) throw new HttpError(403, "Only those who edit can change the draft.");
}

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "a former member";

/** the page of the draft as it stands, with whatever is to be told */
const view = (ctx, extra = {}) => outerPage({ session: ctx.session, latest: outerDraft.latest(), notes: outerDraft.notes.all(), published: outerDraft.published(), ...extra });

/**
 * Does something to the draft and goes back to it, at `hash`. What cannot be done is said: to the
 * page's script in a word, and otherwise on the page, with what was typed (`typed`) still in the
 * form it was typed in.
 */
function done(ctx, work, { hash = "", typed = null } = {}) {
  let made;
  try {
    made = work();
  } catch (error) {
    if (!(error instanceof DraftError)) throw error;
    if (wantsJson(ctx.req)) return sendJson(ctx.res, 422, { error: error.message });
    return send(ctx.res, 422, view(ctx, { error: error.message, typed }));
  }
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true, n: made?.n ?? null });
  const to = typeof hash === "function" ? hash(made) : hash;
  redirect(ctx.res, `/outer${to ? `#${to}` : ""}`);
}

const by = (ctx) => ({ userId: ctx.session.user.id });

const noteAsked = (ctx) => {
  const note = outerDraft.notes.byId(numericId(ctx.params.id));
  if (!note) throw new HttpError(404, "That is no longer there.");
  return note;
};

const versionAsked = (ctx) => {
  const version = outerDraft.get(numericId(ctx.params.n));
  if (!version) throw new HttpError(404, NOT_FOUND);
  return version;
};

/** whose suggestion each version took up, by the version's number: said on the pages, beside what the version says of itself */
const suggestedBy = () => new Map(outerDraft.notes.all().filter((note) => note.settled_version).map((note) => [note.settled_version, firstName(note.author_name)]));

/** where on the page something said of `key` is found */
const anchor = (key) => (!key ? "shelf-whole" : /^b\d+$/.test(key) ? `block-${key}` : `shelf-${key}`);

export function outerRoutes(router) {
  router.get("/outer", designers, (ctx) => send(ctx.res, 200, view(ctx)));

  /**
   * Brings the landing page in: the first version of the draft, or, where there is one, the next,
   * if the page says something else than the draft does.
   */
  router.post("/outer/take", editors, form, async (ctx) => {
    let made;
    try {
      const { source } = await landingPage();
      made = take(source, by(ctx));
    } catch (error) {
      if (!(error instanceof DraftError)) throw error;
      return send(ctx.res, 422, view(ctx, { error: error.message }));
    }
    if (!made.changed) return send(ctx.res, 200, view(ctx, { said: "The landing page says what the draft already says. Nothing was changed." }));
    redirect(ctx.res, "/outer");
  });

  /**
   * Keeps a whole draft that was revised elsewhere as the next version: what "As data" gave,
   * with its `doc` changed, pasted back. The blocks that keep their keys are the same blocks;
   * one with no key is new.
   */
  router.post("/outer/revise", editors, form, (ctx) => {
    const typed = { key: "", form: "revise", text: text(ctx, "doc"), why: field(ctx, "summary") };
    let made;
    try {
      let given;
      try {
        given = JSON.parse(typed.text);
      } catch {
        throw new DraftError("That could not be read: it is to be the data of the draft (what “As data” gives), with its doc revised.");
      }
      made = revise(given, { summary: typed.why.slice(0, MOST.summary), over: field(ctx, "over") === "1", ...by(ctx) });
    } catch (error) {
      if (!(error instanceof DraftError)) throw error;
      return send(ctx.res, 422, view(ctx, { error: error.message, typed }));
    }
    if (!made.changed) return send(ctx.res, 200, view(ctx, { said: "That says what the draft already says. Nothing was changed." }));
    redirect(ctx.res, `/outer/v/${made.n}`);
  });

  /* ------------------------------------------------------------ blocks */

  router.post("/outer/blocks", editors, form, (ctx) => {
    const typed = { key: field(ctx, "section"), form: "add", kind: field(ctx, "kind"), text: text(ctx, "text"), why: field(ctx, "why") };
    // a separation or a fold is put after the block it was asked for at: it says nothing, and there is no form to show again
    const apart = SILENT_KINDS.includes(typed.kind);
    done(
      ctx,
      () =>
        change((doc) => {
          const shelf = shelves(doc).find((each) => each.key === typed.key);
          // a new block goes to the foot of its section, and is moved from there
          return addBlock(doc, { kind: typed.kind, text: typed.text, section: typed.key, after: apart ? field(ctx, "after") : (shelf?.blocks.at(-1)?.key ?? ""), why: typed.why });
        }, by(ctx)),
      { typed: apart ? null : typed, hash: (made) => `block-${made.key}` }
    );
  });

  router.post("/outer/blocks/:key/edit", editors, form, (ctx) => {
    const key = ctx.params.key;
    const typed = { key, form: "edit", kind: field(ctx, "kind"), text: text(ctx, "text"), why: field(ctx, "why") };
    done(ctx, () => change((doc) => editBlock(doc, key, { kind: typed.kind, text: typed.text, was: ctx.form.has("was") ? text(ctx, "was") : undefined, why: typed.why }), by(ctx)), {
      typed,
      hash: `block-${key}`,
    });
  });

  /** a block put where it was dragged to: in `section`, after the block `after`, or at its head */
  router.post("/outer/blocks/:key/move", editors, form, (ctx) => {
    const key = ctx.params.key;
    done(ctx, () => change((doc) => moveBlock(doc, key, { section: field(ctx, "section"), after: field(ctx, "after") }), by(ctx)), { hash: `block-${key}` });
  });

  /** and one place up or down, which is how it is moved where nothing is dragged */
  router.post("/outer/blocks/:key/nudge", editors, form, (ctx) => {
    const key = ctx.params.key;
    done(ctx, () => change((doc) => nudgeBlock(doc, key, field(ctx, "way") === "up" ? -1 : 1), by(ctx)), { hash: `block-${key}` });
  });

  /** takes a block out of the draft, which whoever edits does on purpose, one at a time; every version before still has it */
  router.post("/outer/blocks/:key/remove", editors, form, (ctx) => {
    const key = ctx.params.key;
    let shelf = "";
    done(
      ctx,
      () =>
        change((doc) => {
          shelf = place(doc, key)?.shelf.key ?? "";
          return removeBlock(doc, key);
        }, by(ctx)),
      { hash: () => (shelf ? `shelf-${shelf}` : "") }
    );
  });

  /* ---------------------------------------------------------- sections */

  router.post("/outer/sections", editors, form, (ctx) => {
    done(ctx, () => change((doc) => addSection(doc, { name: field(ctx, "name") }), by(ctx)), { hash: (made) => `shelf-${made.key}` });
  });

  router.post("/outer/sections/:key/edit", editors, form, (ctx) => {
    const key = ctx.params.key;
    const name = field(ctx, "name");
    // (a form that says nothing of how the section is read, as an earlier page's does not, leaves that as it is)
    const manner = ctx.form.has("manner") ? field(ctx, "manner") : null;
    done(
      ctx,
      () =>
        change((doc) => {
          const named = renameSection(doc, key, name);
          if (manner === null) return named;
          // one version for both: what it is called, and how it is read
          const read = mannerSection(named.doc, key, manner);
          return { doc: read.doc, summary: [named.summary, read.summary].filter(Boolean).join(" ") };
        }, by(ctx)),
      { hash: `shelf-${key}`, typed: { key, form: "section", text: name, ...(manner === null ? {} : { manner }) } }
    );
  });

  router.post("/outer/sections/:key/nudge", editors, form, (ctx) => {
    const key = ctx.params.key;
    done(ctx, () => change((doc) => nudgeSection(doc, key, field(ctx, "way") === "up" ? -1 : 1), by(ctx)), { hash: `shelf-${key}` });
  });

  router.post("/outer/sections/:key/remove", editors, form, (ctx) => {
    done(ctx, () => change((doc) => removeSection(doc, ctx.params.key), by(ctx)));
  });

  /* ------------------------------------------- what is said of the draft */

  /**
   * A comment, or a suggestion. `on` is the key of the block or section it is about, or nothing
   * for the whole. A suggestion to reword is about a block, and proposes the words it should say;
   * one to add is about a block (to follow it) or a section (to go at its foot), and proposes a
   * block of a kind. Either is kept with what the block said when it was made.
   */
  router.post("/outer/notes", designers, form, (ctx) => {
    const latest = outerDraft.latest();
    if (!latest) throw new HttpError(404, NOT_FOUND);
    const doc = latest.doc;
    const on = field(ctx, "on");
    const kind = field(ctx, "kind") === "suggestion" ? "suggestion" : "comment";
    const action = kind === "suggestion" ? (field(ctx, "action") === "add" ? "add" : "reword") : null;
    const body = text(ctx, "body").trim();
    const proposed = text(ctx, "proposed");
    const block = place(doc, on);
    const shelf = block?.shelf ?? shelves(doc).find((each) => each.key === on);
    const typed = { key: on, form: kind === "comment" ? "say" : action === "add" ? "propose" : "suggest", kind: field(ctx, "proposed_kind"), text: proposed, why: body };
    const refuse = (message) => send(ctx.res, 422, view(ctx, { error: message, typed }));
    if (on && !block && !shelf) return refuse("What that was about is not in the draft any more.");
    if (body.length > MOST_SAID) return refuse(`Keep it under ${MOST_SAID} characters.`);
    const note = { blockKey: on || null, kind, action, body, quoted: block ? block.block.text : shelf && shelf.key !== OPENING ? shelf.name : null, version: latest.n, userId: ctx.session.user.id };
    if (kind === "comment") {
      if (!body) return refuse("Say what you have to say of it.");
    } else if (action === "reword") {
      if (block && silent(block.block)) return refuse(`${aSilent(silent(block.block))} says nothing: there are no words to suggest for it.`);
      if (!block || block.block.kind === "raw") return refuse("Other words are suggested for a block, and not for one kept as it is written.");
      const wrong = problem(block.block.kind, proposed, block.shelf.key);
      if (wrong) return refuse(wrong);
      note.proposed = tidy(block.block.kind, proposed);
      note.proposedKind = block.block.kind;
      if (note.proposed === block.block.text) return refuse("That is what it says already.");
    } else {
      if (!shelf) return refuse("Say where it is to go.");
      const proposedKind = field(ctx, "proposed_kind");
      if (!KINDS.some(([key]) => key === proposedKind)) return refuse("Choose what kind of thing it is.");
      const wrong = problem(proposedKind, proposed, shelf.key);
      if (wrong) return refuse(wrong);
      note.proposed = tidy(proposedKind, proposed);
      note.proposedKind = proposedKind;
    }
    const id = outerDraft.notes.add(note);
    redirect(ctx.res, `/outer#note-${id}`);
  });

  /**
   * Deals with something said: `to` is "resolved", which whoever said it or one who edits does to
   * a comment; "accepted" or "declined", which those who edit do to a suggestion, the first of
   * which makes the change it proposes, as the next version; or "open", to open again what was
   * resolved or turned down.
   */
  router.post("/outer/notes/:id/settle", designers, form, (ctx) => {
    const note = noteAsked(ctx);
    const to = field(ctx, "to");
    const edits = may(ctx, "edit");
    const mine = note.user_id === ctx.session.user.id;
    const back = () => redirect(ctx.res, `/outer#${to === "open" ? `note-${note.id}` : anchor(note.block_key)}`);
    if (to === "open") {
      if (!mine && !edits) throw new HttpError(403, "Only whoever said it, or one who edits, can open it again.");
      // what was taken up made a version, which opening it again would not undo
      if (note.settled_at && note.outcome !== "accepted") outerDraft.notes.reopen(note.id);
      return back();
    }
    if (note.settled_at) return back();
    if (to === "resolved") {
      if (note.kind !== "comment") throw new HttpError(400, "A suggestion is taken up or turned down.");
      if (!mine && !edits) throw new HttpError(403, "Only whoever said it, or one who edits, can resolve it.");
      outerDraft.notes.settle(note.id, { outcome: "resolved", by: ctx.session.user.id });
      return back();
    }
    if (note.kind !== "suggestion" || !["accepted", "declined"].includes(to)) throw new HttpError(400, "That could not be read.");
    if (!edits) throw new HttpError(403, "Only those who edit can take a suggestion up or turn it down.");
    if (to === "declined") {
      outerDraft.notes.settle(note.id, { outcome: "declined", by: ctx.session.user.id });
      return back();
    }
    done(
      ctx,
      () => {
        // whose it was is not written into the version: what it says goes out to whoever revises the draft, and names no one
        const whose = "Took up a suggestion.";
        const made = change((doc) => {
          if (note.action === "reword") {
            const { doc: next, summary } = editBlock(doc, note.block_key, { text: note.proposed, was: ctx.form.has("was") ? text(ctx, "was") : undefined });
            return { doc: next, summary: summary && `${whose} ${summary}` };
          }
          // something to add goes after the block it was suggested at, or at the foot of the section it was suggested for
          const at = place(doc, note.block_key);
          const shelf = at?.shelf ?? shelves(doc).find((each) => each.key === note.block_key);
          if (!shelf) throw new DraftError("Where that was to go is not in the draft any more.");
          const { doc: next, summary, key } = addBlock(doc, { kind: note.proposed_kind, text: note.proposed, section: shelf.key, after: at ? at.block.key : (shelf.blocks.at(-1)?.key ?? "") });
          return { doc: next, summary: `${whose} ${summary}`, key };
        }, by(ctx));
        // a suggestion of what the block already says changes nothing, and is dealt with all the same
        outerDraft.notes.settle(note.id, { outcome: "accepted", by: ctx.session.user.id, version: made.changed ? made.n : null });
        return made;
      },
      { hash: (made) => (made.key ? `block-${made.key}` : anchor(note.block_key)) }
    );
  });

  /** takes away something said, which whoever said it or an admin does, one at a time; it is kept, hidden */
  router.post("/outer/notes/:id/remove", designers, form, (ctx) => {
    const note = noteAsked(ctx);
    if (note.user_id !== ctx.session.user.id && ctx.session.user.role !== "admin") throw new HttpError(403, "Only whoever said it, or an admin, can delete it.");
    outerDraft.notes.remove(note.id, ctx.session.user.id);
    redirect(ctx.res, `/outer#${anchor(note.block_key)}`);
  });

  /* ---------------------------------------------------------- versions */

  router.get("/outer/history", designers, (ctx) =>
    send(ctx.res, 200, outerHistoryPage({ session: ctx.session, versions: outerDraft.list(), published: outerDraft.published(), suggested: suggestedBy() }))
  );

  const versionView = (ctx, version, extra = {}) => {
    const before = version.n > 1 ? outerDraft.get(version.n - 1) : null;
    return outerVersionPage({
      session: ctx.session,
      version,
      latest: outerDraft.latest(),
      published: outerDraft.published(),
      changed: before ? changes(before.doc, version.doc) : null,
      suggested: suggestedBy(),
      ...extra,
    });
  };

  router.get("/outer/v/:n", designers, (ctx) => send(ctx.res, 200, versionView(ctx, versionAsked(ctx))));

  /** goes back to a version: what it said becomes the next version, and every version between is kept */
  router.post("/outer/v/:n/restore", editors, form, (ctx) => {
    const version = versionAsked(ctx);
    try {
      restore(version.n, by(ctx));
    } catch (error) {
      if (!(error instanceof DraftError)) throw error;
      return send(ctx.res, 422, versionView(ctx, version, { error: error.message }));
    }
    redirect(ctx.res, "/outer");
  });

  /** says that a version is the one the landing page shows, which whoever published it knows */
  router.post("/outer/v/:n/publish", editors, form, (ctx) => {
    const version = versionAsked(ctx);
    outerDraft.publish(version.n, ctx.session.user.id);
    redirect(ctx.res, `/outer/v/${version.n}`);
  });

  /* ----------------------------------- the draft, for whoever revises it */

  // those who wrote are named here as the page names them, by the first of their names: this is handed to the member who asked for it
  const named = () => gathered({ who: (id, name) => firstName(name) });

  router.get("/outer/draft.json", designers, (ctx) => sendAs(ctx.res, "application/json; charset=utf-8", `${JSON.stringify(named(), null, 2)}\n`));

  router.get("/outer/brief.md", designers, (ctx) => sendAs(ctx.res, "text/plain; charset=utf-8", brief(named())));
}
