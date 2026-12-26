/*
 * The Gesserit forum: a corpus, and the members who read it.
 *
 * What a member comes to is the corpus (src/routes-corpus.mjs): everything
 * published here drawn about the essay at its centre. It has two layers. The
 * apocrypha are what is written here; the foundations are the works it
 * descends from, books and passages and films, each of them a post of
 * another kind, and whatever written here its keeper has had join them.
 * Every member can read what is published, add margin notes
 * to what is written here, reply to each other's notes and tag one another
 * with @name. Articles link to one another with [[Title]].
 *
 * The corpus is added to by those who keep it and by nobody else: the
 * admins, and the sub-admins given that. They have a page of their own for
 * it, Editorial, which lists every piece in two tables, the apocrypha and
 * the foundations, each in the order its keeper puts it in and each piece
 * with whether it is published and whether it is for the wider public, and
 * of the apocrypha how far along it is. One piece written here is pinned
 * there, and is the one the corpus is drawn around. The members are kept from another, the
 * Member Log (src/routes-numbers.mjs), where those who are to be members
 * are invited; and the main admin has a third, Stream
 * (src/routes-relay.mjs), from which one message goes to several group
 * chats at once.
 *
 * One of the admins is the main admin. What that admin publishes is the
 * canon, which has a page of its own.
 *
 * Posts take pictures, formulas and LaTeX diagrams. A note can be reworded
 * by its author, and keeps what it said.
 *
 * Some parts are put away for now, and each comes back with a switch (see
 * src/config.mjs): conversations (src/routes-chat.mjs), which are a room for
 * everyone, conversations between chosen members and a room for each
 * project, with the notifications of them on a member's devices; projects
 * (src/routes-projects.mjs), sets of pages that the members chosen for them
 * write together; the earlier wordings of a piece, each of which is still
 * kept as a numbered version but is not shown; the margins of what is
 * written here, the notes in them and the commentaries, which are kept as
 * they were and not shown; and the texts the forum sends from a number of
 * its own, in place of which an admin sends each invitation by hand.
 *
 * gesserit.org itself is a static page on GitHub Pages. This server is meant
 * to sit beside it on a subdomain (forum.gesserit.org) and holds everything
 * that needs a login. Settings are read from the environment; see
 * src/config.mjs.
 *
 *   npm run add-user -- --admin <screen name> "<Full Name>"
 *   npm run add-user -- --main <screen name>
 *   npm start
 */

import { createServer } from "node:http";
import { join } from "node:path";
import { config, REPO_ROOT, SERVER_ROOT } from "./src/config.mjs";
import { adminLog, notes, posts, remarks, revisions, users } from "./src/db.mjs";
import { changes } from "./src/diff.mjs";
import {
  burnPassword,
  Busy,
  createSession,
  csrfMatches,
  destroySession,
  destroySessionsFor,
  findSession,
  generatePassword,
  hashPassword,
  passwordProblem,
  signInBlocked,
  signInCounts,
  signInFailed,
  signInSucceeded,
  sweepSessions,
  verifyPassword,
} from "./src/auth.mjs";
import {
  clientAddress,
  HttpError,
  localPath,
  readBody,
  readForm,
  redirect,
  Router,
  sameOrigin,
  send,
  sendFile,
  sendJson,
  sessionCookie,
  sessionToken,
  wantsJson,
} from "./src/http.mjs";
import { hangUp } from "./src/chat.mjs";
import { admin, allowed, field, form, isAdmin, isMainAdmin, may, member, NOT_FOUND, numericId, publisher, publishes, slowDown, text } from "./src/gate.mjs";
import { isSister, isSubAdmin, permissionKeys, scribes, shellOf } from "./src/permissions.mjs";
import { projects } from "./src/projects.mjs";
import { chatRoutes } from "./src/routes-chat.mjs";
import { corpusRoutes, editWork, saveWork } from "./src/routes-corpus.mjs";
import { projectRoutes } from "./src/routes-projects.mjs";
import { invitationsView, keepMemberNumber, memberNumber, numberRoutes, textsOf } from "./src/routes-numbers.mjs";
import { pushRoutes } from "./src/routes-push.mjs";
import { houseRoutes } from "./src/routes-house.mjs";
import { middleRoutes } from "./src/routes-middle.mjs";
import { outerRoutes } from "./src/routes-outer.mjs";
import { releaseRoutes } from "./src/routes-releases.mjs";
import { relayRoutes } from "./src/routes-relay.mjs";
import * as relay from "./src/relay.mjs";
import { markNamed, markNote, markSvg, markWords } from "./src/mark.mjs";
import { INERT, keep, pictureKept, sendMedia } from "./src/media.mjs";
import { lapse, SCREEN_NAME, SCREEN_NAME_SAYS } from "./src/numbers.mjs";
import { paced, sweepPace } from "./src/pace.mjs";
import { editable, renderPost, typeset } from "./src/render.mjs";
import { find } from "./src/search.mjs";
import { releasedDrawings, releasedPictures, sisterMay } from "./src/shells.mjs";
import { EDIT_ROLES, NEW_ROLE, readRole, roles } from "./src/roles.mjs";
import { MOST_NOTE, MOST_REVIEWER, readStage, REVIEW, stageOf } from "./src/status.mjs";
import { svgOf } from "./src/tex.mjs";
import {
  accountPage,
  canonPage,
  changesPage,
  errorPage,
  flagComments,
  historyPage,
  memberPage,
  MOST_REMARK,
  movePage,
  permissionsPage,
  picturePage,
  postPage,
  remarkList,
  scribePage,
  searchPage,
  signInPage,
  versionPage,
  writePage,
} from "./src/views.mjs";
import { memberEditPage } from "./src/views-numbers.mjs";
import { indexLinks, noteSaved, postSaved, prepare } from "./src/weave.mjs";
import { readCuration } from "./src/works.mjs";

const router = new Router();

const wrote = (ctx, post) => post.author_id === ctx.session.user.id;

/** a post the current member may see: one that is not published is for whoever is writing it, the admins and the sub-admins who edit */
function visiblePost(ctx, id = numericId(ctx.params.id)) {
  const post = posts.byId(id);
  if (!post || (post.status === "draft" && !may(ctx, "edit") && !wrote(ctx, post))) throw new HttpError(404, NOT_FOUND);
  return post;
}

/**
 * A post the current member may change or delete: any, for an admin or a
 * sub-admin who edits; and their own, for those who publish. The corpus is
 * kept by those who keep it, and nobody else changes anything in it.
 */
function ownPost(ctx) {
  const post = visiblePost(ctx);
  if (may(ctx, "edit")) return post;
  if (!publishes(ctx) || !wrote(ctx, post)) throw new HttpError(403, "Only those who keep the corpus can change this.");
  return post;
}

/** everything a post's page shows besides the post: where the margins are put away, nothing of them */
const aroundPost = (post) => ({
  threads: config.margins ? notes.threads(post.id) : [],
  commentaries: config.margins ? posts.commentaries(post.id) : [],
  linkedFrom: posts.linkedFrom(post.id),
});

/** a gate: the margins of what is written here are out. Put away, what is done in them is not there to anyone */
function margins() {
  if (!config.margins) throw new HttpError(404, NOT_FOUND);
}

/** an invitation not taken up in its time is let go of, and its link stops working */
function lapseInvitations() {
  try {
    const lapsed = lapse();
    if (lapsed > 0) console.log(`${new Date().toISOString()} ${lapsed} invitation(s) lapsed without being taken up`);
  } catch (error) {
    console.error("could not let the old invitations go:", error.message);
  }
}

/* ---------------------------------------------------------------- sign in */

router.get("/login", (ctx) => {
  const next = localPath(ctx.url.searchParams.get("next"));
  if (ctx.session) return redirect(ctx.res, next);
  send(ctx.res, 200, signInPage({ next }));
});

router.post("/login", async (ctx) => {
  const body = await readForm(ctx.req);
  const username = (body.get("username") || "").trim();
  const password = body.get("password") || "";
  const next = localPath(body.get("next"));
  const counts = signInCounts(clientAddress(ctx.req), username);
  const fail = (status, error) => send(ctx.res, status, signInPage({ error, next, username }));

  if (counts.some(([key, most]) => signInBlocked(key, most))) {
    console.warn(`${new Date().toISOString()} sign-in refused after too many attempts: ${JSON.stringify(username.slice(0, 40))} from ${clientAddress(ctx.req)}`);
    return fail(429, "Too many attempts. Wait a quarter of an hour and try again.");
  }

  // a password longer than any here can be is not worth the work of checking
  const user = username && password.length <= 1000 ? users.byUsername(username) : null;
  const ok = user ? await verifyPassword(password, user.password_hash) : await burnPassword(password.slice(0, 1000));
  if (!user || !ok || !user.active) {
    for (const [key] of counts) signInFailed(key);
    return fail(401, "That name and password do not match.");
  }

  // only this name from this address is forgiven: getting one account right excuses no guessing at others
  signInSucceeded(counts[0][0]);
  redirect(ctx.res, next, { "Set-Cookie": sessionCookie(createSession(user.id, ctx.req.headers["user-agent"])) });
});

router.post("/logout", member, form, (ctx) => {
  destroySession(ctx.session.tokenHash);
  redirect(ctx.res, "/login", { "Set-Cookie": sessionCookie("", { clear: true }) });
});

/* -------------------------------------------------------------- editorial */

/**
 * Where the corpus is kept from: every piece there is, written here or made
 * elsewhere, with how far along each is and the way to change it. It is for
 * those who keep the forum. Everyone else is taken to the corpus itself,
 * which is what they come for.
 */
router.get("/", member, (ctx) => {
  const { user } = ctx.session;
  // a sister has one place to go, and it is not here
  if (isSister(user)) return redirect(ctx.res, "/apocrypha");
  if (!scribes(user)) return redirect(ctx.res, "/corpus");
  send(
    ctx.res,
    200,
    scribePage({
      session: ctx.session,
      // what is not published is for those who edit; anyone else here sees their own of it
      pieces: posts.ledger({ own: may(ctx, "edit") ? null : user.id }),
      pinned: posts.pinned()?.id ?? null,
      centre: posts.centre()?.id ?? null,
      projects: config.projects ? { mine: projects.of(user.id), open: projects.openTo(user.id).length } : null,
      // what those who edit have said of each piece, dealt with or not, which is theirs alone to see
      remarks: may(ctx, "edit") ? remarks.all() : [],
    })
  );
});

/** what a box in the list of every piece was left as: ticked or not. The form sends "0" with it, so that an empty box is still an answer */
const ticked = (ctx, name) => ctx.form.getAll(name).includes("1");

/** the list of every piece, or for the script that saves as it is chosen, that it was saved */
const backToList = (ctx) => (wantsJson(ctx.req) ? sendJson(ctx.res, 200, { ok: true }) : redirect(ctx.res, "/"));

/** publishes a piece, which puts it on the corpus, or takes it back from there */
function publish(ctx, post, published) {
  if (published === (post.status === "published")) return;
  posts.setPublished(post.id, published);
  // publishing it, or taking it back, changes what links to it and whom it tags
  postSaved(post.id, { by: ctx.session.user.id });
}

/** says how far along a piece is, from the list of every piece */
router.post("/p/:id/status", member, form, (ctx) => {
  const post = ownPost(ctx);
  const chosen = field(ctx, "status");
  // a page left open from when Published was one of the statuses may still choose it
  if (chosen === "published") publish(ctx, post, true);
  else {
    const stage = readStage(chosen);
    if (!stage) throw new HttpError(400, "There is no such status.");
    if (stage !== stageOf(post)) posts.setStage(post.id, stage);
    // a piece that needs review says whom it waits for: a name, as it is typed, which leads nowhere.
    // A form that does not ask leaves the name that is kept as it is.
    if (stage === REVIEW && ctx.form.has("reviewer")) {
      const reviewer = field(ctx, "reviewer").replace(/\s+/g, " ").slice(0, MOST_REVIEWER);
      if (reviewer !== (post.reviewer || "")) posts.setReviewer(post.id, reviewer);
    }
  }
  backToList(ctx);
});

/** the box beside a piece's status that says whether it is published: ticked, the piece is on the corpus */
router.post("/p/:id/published", member, form, (ctx) => {
  publish(ctx, ownPost(ctx), ticked(ctx, "published"));
  backToList(ctx);
});

/** a piece that is there, for those who edit: what they mark and note in the list of every piece is said of any of them */
function listedPost(ctx) {
  const post = posts.byId(numericId(ctx.params.id));
  if (!post) throw new HttpError(404, NOT_FOUND);
  return post;
}

/**
 * Marks a piece's title in the list of every piece, or takes the mark off: struck through, as
 * something that may be cut or is put off for now, or highlighted. Each is said by itself, and
 * what the form does not speak of is left as it is. It changes nothing of the piece anywhere else.
 */
router.post("/p/:id/mark", allowed("edit"), form, (ctx) => {
  const post = listedPost(ctx);
  const said = (name) => (ctx.form.has(name) ? ticked(ctx, name) : undefined);
  posts.mark(post.id, { struck: said("struck"), highlit: said("highlit") });
  backToList(ctx);
});

/** what its keeper notes of a piece in the list of every piece: a few words, as they are typed */
router.post("/p/:id/note", allowed("edit"), form, (ctx) => {
  const post = listedPost(ctx);
  // a form that does not ask leaves the note that is kept as it is
  if (ctx.form.has("note")) {
    const note = field(ctx, "note").replace(/\s+/g, " ").slice(0, MOST_NOTE);
    if (note !== (post.note || "")) posts.setNote(post.id, note);
  }
  backToList(ctx);
});

/** the box that says whether a piece is for the wider public, which those who edit say */
router.post("/p/:id/missionaria", allowed("edit"), form, (ctx) => {
  const post = posts.byId(numericId(ctx.params.id));
  if (!post) throw new HttpError(404, NOT_FOUND);
  posts.curate(post.id, { missionaria: ticked(ctx, "missionaria") });
  backToList(ctx);
});

/**
 * Pins a piece, in place of whichever was pinned; or with `off`, pins none.
 * The piece that is pinned is the Claims: it has a table of its own at the
 * head of the list of every piece, and the bullets of its text are the
 * claims the corpus opens with once it is published. Only a piece written
 * here that has a title can be, and no commentary. The list of every piece
 * offers it of one piece alone, while none is pinned: the one the corpus is
 * drawn around for want of one. It does not offer to unpin.
 */
router.post("/p/:id/pin", allowed("edit"), form, (ctx) => {
  const post = posts.byId(numericId(ctx.params.id));
  if (!post) throw new HttpError(404, NOT_FOUND);
  if (field(ctx, "off")) {
    if (posts.pinned()?.id === post.id) posts.pin(null);
  } else {
    if (post.kind !== "writing" || post.parent_id || !post.title)
      throw new HttpError(422, "Only a piece written here that has a title can be pinned.");
    posts.pin(post.id);
  }
  backToList(ctx);
});

/** what moving a piece to the foundations would leave behind, in words: its text, the letter after its title, both or (as "") neither */
const leftBehind = (post) => [post.body?.trim() && "its text", post.hand && "its superscript"].filter(Boolean).join(" and ");

/** a piece that can be moved to the foundations: one written here, of the apocrypha, that answers no other and is not the Claims */
function movable(ctx) {
  const post = listedPost(ctx);
  if (post.kind !== "writing" || post.layer !== "apocrypha" || post.parent_id)
    throw new HttpError(422, "Only a piece of the Apocrypha can be moved to the Foundations.");
  if (posts.pinned()?.id === post.id) throw new HttpError(422, "The Claims piece stays where it is: it is not moved to the Foundations.");
  return post;
}

/**
 * Moves a piece of the apocrypha to the foundations, which is not undone: it becomes a work at
 * the foot of their table, with nothing yet said of whose it is, what type of thing, its notes
 * or where it is found. A work holds a PDF or a link and no text, so the text the piece had is
 * shown nowhere afterwards, nor the letter after its title (both are still kept: see
 * posts.toFoundations). Where the move would leave either behind it is asked about first: the
 * page's script asks and says so (`sure`), and failing that a page of its own does. `to` says
 * where to go once it is done: "edit", the form the work is now changed with, to say the rest.
 */
router.get("/p/:id/move", allowed("edit"), (ctx) => {
  const post = movable(ctx);
  send(ctx.res, 200, movePage({ session: ctx.session, post, leaves: leftBehind(post) || "nothing", to: ctx.url.searchParams.get("to") === "edit" ? "edit" : "" }));
});

router.post("/p/:id/move", allowed("edit"), form, (ctx) => {
  const post = movable(ctx);
  const leaves = leftBehind(post);
  const to = field(ctx, "to") === "edit" ? "edit" : "";
  if (leaves && !field(ctx, "sure")) return send(ctx.res, 200, movePage({ session: ctx.session, post, leaves, to }));
  posts.toFoundations(post.id);
  // it links to nothing any more and tags no one, having no text; and where it is published, that it now says nothing is its latest wording
  postSaved(post.id, { by: ctx.session.user.id });
  redirect(ctx.res, to === "edit" ? `/p/${post.id}/edit` : "/");
});

/** puts the pieces of one of the two tables in the order given: `ids`, the first first */
router.post("/order", allowed("edit"), form, (ctx) => {
  const ids = field(ctx, "ids").split(/[\s,]+/).filter(Boolean);
  if (ids.length === 0 || ids.length > 5000 || new Set(ids).size !== ids.length || ids.some((id) => !/^[1-9]\d{0,14}$/.test(id)))
    throw new HttpError(400, "That order could not be read.");
  posts.arrange(ids.map(Number));
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true });
  redirect(ctx.res, "/");
});

/** what a few words find in what is written here, its margins and, where there are projects, those the member may read */
router.get("/search", member, (ctx) => {
  const q = (ctx.url.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, config.maxSearchLength);
  send(ctx.res, 200, searchPage({ session: ctx.session, q, found: q ? find(q, ctx.session.user) : null }));
});

/** a post's page, once its diagrams are drawn */
async function showPost(ctx, post, extra = {}, status = 200) {
  await prepare(post.body);
  // a work that is kept here whole is read on its page as a piece is, and what its text draws is drawn as a piece's is
  if (post.kind === "work" && post.work_text) await prepare(post.work_text);
  send(ctx.res, status, postPage({ session: ctx.session, post, ...aroundPost(post), numbers: isMainAdmin(ctx), ...extra }));
}

router.get("/p/:id", member, (ctx) => showPost(ctx, visiblePost(ctx)));

/* ------------------------------------------------ margin notes and replies */

/**
 * The note a reply is being made to. Threads are one level deep, so a reply
 * to a reply joins the thread of the note above it.
 */
function threadFor(post, value) {
  const gone = new HttpError(404, "That note is no longer here to reply to.");
  if (!/^[1-9]\d{0,14}$/.test(value)) throw gone;
  let note = notes.byId(Number(value));
  if (note?.parent_id) note = notes.byId(note.parent_id);
  if (!note || note.post_id !== post.id || note.removed_at) throw gone;
  return note;
}

/** what is the matter with the words of a note or reply, if anything */
const noteError = (body, what) =>
  !body
    ? `A ${what} needs some words.`
    : body.length > config.maxNoteLength
      ? `Keep a ${what} under ${config.maxNoteLength} characters.`
      : null;

router.post("/p/:id/notes", member, margins, form, (ctx) => {
  const post = visiblePost(ctx);
  if (post.status !== "published") throw new HttpError(403, "Notes open once this is published.");
  // the page of a work made elsewhere is what the corpus says of it, and has no margin
  if (post.kind === "work") throw new HttpError(403, "A work made elsewhere has no margin to write in.");

  const parent = ctx.form.has("parent") ? threadFor(post, field(ctx, "parent")) : null;
  const body = field(ctx, "body");
  // only a note on the post itself can point at a passage in it
  const quote = parent ? "" : field(ctx, "quote").replace(/\s+/g, " ").slice(0, config.maxQuoteLength);
  const pos = /^\d{1,9}$/.test(field(ctx, "pos")) ? Number(field(ctx, "pos")) : null;

  const error = noteError(body, parent ? "reply" : "note");
  if (error) {
    const draft = parent ? { draftReply: { parentId: parent.id, body } } : { draftNote: { body, quote, pos } };
    return showPost(ctx, post, { error, ...draft }, 422);
  }

  const userId = ctx.session.user.id;
  const id = notes.create({
    postId: post.id,
    userId,
    parentId: parent ? parent.id : null,
    body,
    quote: quote || null,
    quotePos: quote ? pos : null,
    version: post.version,
  });
  noteSaved({ id, postId: post.id, userId, body });
  redirect(ctx.res, `/p/${post.id}#note-${id}`);
});

/** a note is reworded by whoever wrote it, and by no one else; what it said before is kept */
router.post("/notes/:id/edit", member, margins, form, (ctx) => {
  const note = notes.byId(numericId(ctx.params.id));
  if (!note || note.removed_at) throw new HttpError(404, NOT_FOUND);
  const post = visiblePost(ctx, note.post_id);
  if (note.user_id !== ctx.session.user.id) throw new HttpError(403, "Only its author can reword this.");

  const body = field(ctx, "body");
  const error = noteError(body, note.parent_id ? "reply" : "note");
  if (error) return showPost(ctx, post, { error, draftEdit: { noteId: note.id, body } }, 422);
  if (body !== note.body) {
    notes.reword(note, body);
    noteSaved({ id: note.id, postId: post.id, userId: note.user_id, body });
  }
  redirect(ctx.res, `/p/${post.id}#note-${note.id}`);
});

router.post("/notes/:id/remove", member, margins, form, (ctx) => {
  const note = notes.byId(numericId(ctx.params.id));
  if (!note || note.removed_at) throw new HttpError(404, NOT_FOUND);
  const { user } = ctx.session;
  if (!may(ctx, "moderate") && user.id !== note.user_id)
    throw new HttpError(403, "Only its author or an admin can remove this.");
  notes.remove(note.id, user.id);
  redirect(ctx.res, `/p/${note.post_id}#notes`);
});

/* ---------------------------------------------------------------- writing */

/**
 * What the form says of a piece written here, to be saved over `post` or as
 * a new one. What the corpus says of a piece is read only from those who
 * edit, whose it is to say. A piece needs a title or some words: one that is
 * only a title is one that has not been started.
 */
function readPost(ctx, post = null) {
  const curation = may(ctx, "edit") ? readCuration((name) => ctx.form.get(name), { work: false }) : null;
  const values = {
    title: field(ctx, "title").replace(/\s+/g, " "),
    // browsers send a form's line breaks as CR LF; kept plain, so one wording compares with the next
    body: (ctx.form.get("body") || "").replace(/\r\n?/g, "\n"),
    summary: field(ctx, "summary").replace(/\s+/g, " ").slice(0, 200),
    ...curation?.values,
  };
  const written = Boolean(values.body.trim());
  const status = ctx.form.get("status") === "draft" ? "draft" : "published";
  // How far along it is, is for its keeper to say in the list of every piece. Here it is only begun
  // and ended: a piece is not started until it has words, and in progress once it does; and one that
  // is published from here is taken to be completed, until its keeper says otherwise.
  const publishing = status === "published" && post?.status !== "published";
  const stage = publishing ? "finished" : !post ? (written ? "in-progress" : "not-started") : post.stage === "not-started" && written ? "in-progress" : null;
  const error =
    !written && !values.title
      ? "There is nothing to save yet."
      : values.title.length > 200
        ? "Keep the title under 200 characters."
        : curation?.error || null;
  return { values, status, stage, curation: curation?.values, error };
}

/**
 * What a new post answers, if it is a commentary. Those who publish may
 * write one on what is published; anything else a member would add goes to
 * selection as a piece of its own. Where the margins are put away, nothing
 * is answered.
 */
function answered(ctx, value) {
  if (!value) return null;
  margins();
  if (!may(ctx, "write")) throw new HttpError(403, "Only those who publish here can answer a piece with a commentary.");
  const post = /^[1-9]\d{0,14}$/.test(value) ? posts.byId(Number(value)) : null;
  if (!post || post.status !== "published")
    throw new HttpError(404, "That post is no longer here to write a commentary on.");
  return post;
}

/**
 * What a form says of which category a piece is of, taken out of what is saved with the rest: a
 * piece written here is of the apocrypha, and saying it is a Foundation is asking for it to be
 * moved there, which is done by itself and asked about first (see /p/:id/move). `moving` says
 * that was asked. A piece that had joined the foundations as it was, before there was any moving,
 * may still be said to be of the apocrypha again.
 */
function categoryOf(curation, post = null) {
  if (!curation || curation.layer === undefined) return { curation, moving: false };
  const moving = curation.layer === "foundations" && post?.layer !== "foundations";
  if (!moving) return { curation, moving };
  const { layer, ...rest } = curation;
  return { curation: rest, moving };
}

router.get("/write", publisher, (ctx) => {
  const on = answered(ctx, ctx.url.searchParams.get("on") || "");
  send(ctx.res, 200, writePage({ session: ctx.session, on }));
});

router.post("/write", publisher, form, (ctx) => {
  const on = answered(ctx, field(ctx, "on"));
  const read = readPost(ctx);
  const { values, status, stage, error } = read;
  const { curation, moving } = categoryOf(read.curation);
  // a new piece said to be a Foundation is a work to be added to them, which holds no text: the form for that
  // is gone to, with the title that was typed (the page's script goes there as soon as it is chosen)
  if (moving && !on) return redirect(ctx.res, values.title ? `/submit?title=${encodeURIComponent(values.title)}` : "/submit");
  if (error) return send(ctx.res, 422, writePage({ session: ctx.session, on, values, error }));
  const id = posts.create({
    authorId: ctx.session.user.id,
    parentId: on ? on.id : null,
    title: values.title || null,
    body: values.body,
    status,
    stage,
  });
  if (curation) posts.curate(id, curation);
  postSaved(id, { by: ctx.session.user.id });
  redirect(ctx.res, `/p/${id}`);
});

router.get("/p/:id/edit", member, (ctx) => {
  const post = ownPost(ctx);
  // a work is changed with the form it was added with
  if (post.kind === "work") return editWork(ctx, post);
  send(ctx.res, 200, writePage({ session: ctx.session, post, remarks: remarksOf(ctx, post) }));
});

router.post("/p/:id/edit", member, form, (ctx) => {
  const post = ownPost(ctx);
  if (post.kind === "work") return saveWork(ctx, post);
  const read = readPost(ctx, post);
  const { values, status, stage, error } = read;
  const { curation, moving } = categoryOf(read.curation, post);
  const again = (code, message) =>
    send(ctx.res, code, writePage({ session: ctx.session, post, values, error: message, remarks: remarksOf(ctx, post) }));
  if (error) return again(422, error);
  if (moving && (post.parent_id || posts.pinned()?.id === post.id))
    return again(422, post.parent_id ? "A commentary goes with the piece it answers, and is not moved." : "The Claims piece stays where it is: it is not moved to the Foundations.");
  // the form says which saving of the post it began from; if someone has saved since, say so
  // rather than write over what they did. Sent again from this page, it goes through.
  const base = field(ctx, "base");
  if (base && base !== post.updated_at)
    return again(
      409,
      "This was changed while you were writing. What you wrote is still below. Look at the current text in another tab, bring across anything you want to keep, then save again to put yours in its place."
    );
  posts.update(post.id, { title: values.title || null, body: values.body, status, stage });
  if (curation) posts.curate(post.id, curation);
  postSaved(post.id, { by: ctx.session.user.id, summary: values.summary });
  // what was written is saved as it stands; then, if the piece was said to be a Foundation, the move is asked about
  redirect(ctx.res, moving ? `/p/${post.id}/move?to=edit` : `/p/${post.id}`);
});

/* ------------------------------------------------------ internal comments */

/*
 * What those who edit say to one another about a piece, where it is edited. They are for the
 * admins and the sub-admins who edit, and for nobody else: not for the other members, and not for
 * whoever wrote the piece, unless they edit too.
 */

/** the internal comments of a piece, for those who edit; nothing, which shows nothing, for anyone else */
const remarksOf = (ctx, post) => (may(ctx, "edit") ? remarks.byPost(post.id) : null);

/**
 * After one of them changed: the list as it now is, for the page that asked from its script, or the page
 * again. One made or dealt with from the chatbox of a piece in the list of every piece (`back` says so) is
 * answered with what that box now holds, and how many of its comments are not yet dealt with, or with
 * the list of every piece.
 */
function remarksNow(ctx, postId) {
  if (field(ctx, "back") === "editorial") {
    if (!wantsJson(ctx.req)) return redirect(ctx.res, "/");
    const all = remarks.byPost(postId);
    return sendJson(ctx.res, 200, {
      html: String(flagComments({ session: ctx.session, postId, remarks: all })).trim(),
      count: all.filter((each) => !each.resolved_at).length,
    });
  }
  return wantsJson(ctx.req)
    ? sendJson(ctx.res, 200, { html: String(remarkList({ session: ctx.session, remarks: remarks.byPost(postId) })) })
    : redirect(ctx.res, `/p/${postId}/edit#comments`);
}

/** a comment that is there, on a piece that is */
function remarkAsked(ctx) {
  const found = remarks.byId(numericId(ctx.params.id));
  if (!found || !posts.byId(found.post_id)) throw new HttpError(404, "That comment is no longer here.");
  return found;
}

router.post("/p/:id/comments", allowed("edit"), form, (ctx) => {
  const post = visiblePost(ctx);
  // a work made elsewhere has no page its comments are read on: they are made and read from its flag in the list of every piece
  if (post.kind === "work" && field(ctx, "back") !== "editorial") throw new HttpError(404, NOT_FOUND);
  const body = remarkSaid(ctx);
  const quote = field(ctx, "quote").replace(/\s+/g, " ").slice(0, 600);
  remarks.add({ postId: post.id, userId: ctx.session.user.id, quote, body });
  remarksNow(ctx, post.id);
});

/** what a form says a comment says: something, and no more than a comment may be */
function remarkSaid(ctx) {
  const body = text(ctx, "body").trim();
  if (!body) throw new HttpError(422, "Write the comment first.");
  if (body.length > MOST_REMARK) throw new HttpError(422, `Keep a comment under ${MOST_REMARK} characters.`);
  return body;
}

/** marks as resolved everything said of a piece that is not yet: its thread, as the list of every piece shows it */
router.post("/p/:id/comments/resolve", allowed("edit"), form, (ctx) => {
  const post = listedPost(ctx);
  remarks.resolveThread(post.id, ctx.session.user.id);
  remarksNow(ctx, post.id);
});

/** marks one comment as dealt with, or as open again; with `thread`, opens again the whole thread it was resolved with */
router.post("/comments/:id/resolve", allowed("edit"), form, (ctx) => {
  const found = remarkAsked(ctx);
  const opening = field(ctx, "to") === "open";
  if (opening && field(ctx, "thread")) remarks.reopenThread(found.id);
  else remarks.resolve(found.id, opening ? null : ctx.session.user.id);
  remarksNow(ctx, found.post_id);
});

/** says a comment again in other words: whoever made it, and nobody else */
router.post("/comments/:id/edit", allowed("edit"), form, (ctx) => {
  const found = remarkAsked(ctx);
  if (found.user_id !== ctx.session.user.id) throw new HttpError(403, "Only whoever made a comment can edit it.");
  const body = remarkSaid(ctx);
  if (body !== found.body) remarks.reword(found.id, body);
  remarksNow(ctx, found.post_id);
});

router.post("/comments/:id/remove", allowed("edit"), form, (ctx) => {
  const found = remarkAsked(ctx);
  if (!isAdmin(ctx) && found.user_id !== ctx.session.user.id)
    throw new HttpError(403, "Only whoever made a comment, or an admin, can delete it.");
  remarks.remove(found.id, ctx.session.user.id);
  remarksNow(ctx, found.post_id);
});

/** how a text will look, for the preview beside the editor */
router.post("/preview", member, form, async (ctx) => {
  const body = (ctx.form.get("body") || "").replace(/\r\n?/g, "\n");
  await prepare(body, { keep: false });
  sendJson(ctx.res, 200, { html: typeset(renderPost(body, { initial: config.dropcaps && Boolean(field(ctx, "title")) })) });
});

/* the same text set out for the editor's page: each paragraph, heading, list and figure with the words that made it */
router.post("/blocks", member, form, async (ctx) => {
  const body = (ctx.form.get("body") || "").replace(/\r\n?/g, "\n");
  await prepare(body, { keep: false });
  sendJson(ctx.res, 200, editable(body));
});

/* --------------------------------------------------------------- versions */

/*
 * Every wording a piece is published with is kept as a version (see weave.mjs), whether or not
 * anything is made of it. The pages they are read, compared and put back from are put away, and
 * are here again when they are asked for.
 */
if (config.versions) {
  router.get("/p/:id/history", member, (ctx) => {
    const post = visiblePost(ctx);
    send(ctx.res, 200, historyPage({ session: ctx.session, post, versions: revisions.list(post.id) }));
  });

  router.get("/p/:id/v/:n", member, async (ctx) => {
    const post = visiblePost(ctx);
    const version = revisions.get(post.id, numericId(ctx.params.n));
    if (!version) throw new HttpError(404, "This has no such version.");
    await prepare(version.body);
    send(ctx.res, 200, versionPage({ session: ctx.session, post, version }));
  });

  /** what changed between two versions: by default, what the latest changed */
  router.get("/p/:id/changes", member, (ctx) => {
    const post = visiblePost(ctx);
    const asked = (name) => Number.parseInt(ctx.url.searchParams.get(name), 10);
    const to = asked("to") || post.version;
    const from = asked("from") || to - 1;
    const [before, after] = [revisions.get(post.id, from), revisions.get(post.id, to)];
    if (!before || !after) throw new HttpError(404, "There are no two such versions to compare.");
    send(
      ctx.res,
      200,
      changesPage({
        session: ctx.session,
        post,
        before,
        after,
        versions: revisions.list(post.id),
        diff: changes(before.body, after.body),
      })
    );
  });

  /** puts an earlier version's wording back, as a new version; nothing is lost by it */
  router.post("/p/:id/restore", member, form, (ctx) => {
    const post = ownPost(ctx);
    const version = /^[1-9]\d{0,8}$/.test(field(ctx, "n")) ? revisions.get(post.id, Number(field(ctx, "n"))) : null;
    if (!version) throw new HttpError(404, "This has no such version.");
    posts.update(post.id, { title: version.title, body: version.body, status: post.status });
    postSaved(post.id, { by: ctx.session.user.id, summary: `Restored version ${version.n}` });
    redirect(ctx.res, `/p/${post.id}`);
  });
}

/* -------------------------------------------------- pictures and diagrams */

/** a picture for a post: the file itself is the body of the request */
router.post("/media", member, async (ctx) => {
  if (!csrfMatches(ctx.session, ctx.req.headers["x-csrf-token"]))
    throw new HttpError(403, "This page is out of date. Reload it and try again.");
  const megabytes = Math.round(config.maxUploadBytes / 1024 / 1024);
  const file = await readBody(ctx.req, config.maxUploadBytes, `A picture can be up to ${megabytes} MB.`);
  let original = "";
  try {
    original = decodeURIComponent(String(ctx.req.headers["x-file-name"] || ""));
  } catch {
    // an unreadable name is no reason to refuse the picture
  }
  sendJson(ctx.res, 201, { url: await keep(file, { userId: ctx.session.user.id, original }) });
});

/**
 * A picture. Set in a page, it is the picture and nothing else. Opened by
 * itself it is shown on a page of the forum, which carries its reader's mark
 * as every page does. Either way the file says who fetched it.
 */
router.get("/media/:name", member, async (ctx) => {
  const { name } = ctx.params;
  const { session } = ctx;
  // a browser says when an address is being gone to and not fetched for a page: in a tab, a frame or an app's own window
  const { "sec-fetch-dest": dest, "sec-fetch-mode": mode } = ctx.req.headers;
  // a sister is sent the pictures of what is released to the middle shell, and no other: the rest are not there to her
  if (isSister(session.user) && !releasedPictures().has(name)) throw new HttpError(404, "That picture is not here.");
  if (dest === "document" || mode === "navigate") {
    if (!pictureKept(name)) throw new HttpError(404, "That picture is not here.");
    return send(ctx.res, 200, picturePage({ session, src: `/media/${name}` }));
  }
  slowDown(paced(session.user.id, "pictures"));
  await sendMedia(ctx.res, name, markNote(session));
});

/** the mark laid over this session's pages: who is reading, and when */
router.get("/mark/:name", member, (ctx) => {
  const named = markNamed(ctx.params.name, ctx.session);
  if (!named) throw new HttpError(404, NOT_FOUND);
  send(ctx.res, 200, markSvg(markWords(ctx.session, named.day), named.theme), {
    "Content-Type": "image/svg+xml",
    // it is one member's, and the same all day
    "Cache-Control": "private, max-age=86400",
    "Content-Security-Policy": INERT,
  });
});

router.get("/tex/:file", member, (ctx) => {
  const known = /^[0-9a-f]{32}\.svg$/.test(ctx.params.file);
  // and so with the drawings: a sister is sent those of what is released, and no other
  const hers = !isSister(ctx.session.user) || (known && releasedDrawings().has(ctx.params.file.slice(0, 32)));
  const svg = known && hers ? svgOf(ctx.params.file.slice(0, 32)) : null;
  if (!svg) throw new HttpError(404, "That drawing is not here.");
  send(ctx.res, 200, svg, {
    "Content-Type": "image/svg+xml; charset=utf-8",
    // a drawing's address is a hash of its source, so it never changes
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Security-Policy": INERT,
  });
});

router.post("/p/:id/delete", member, form, (ctx) => {
  const post = ownPost(ctx);
  posts.remove(post.id);
  indexLinks(post.id);
  // back to where it was listed: under what it answered, or in the list of every piece
  redirect(ctx.res, post.parent_id && post.parent_status === "published" ? `/p/${post.parent_id}#commentaries` : "/");
});

/* --------------------------------------------------------- people and names */

router.get("/m/:username", member, (ctx) => {
  const person = users.byUsername(ctx.params.username);
  if (!person) throw new HttpError(404, "There is no member by that name.");
  const pinned = posts.pinned()?.id ?? null;
  send(
    ctx.res,
    200,
    memberPage({
      session: ctx.session,
      person,
      // What a member wrote: the pieces written here that are theirs, in the order Editorial lists them, the one
      // pinned there first. A piece put here for someone else, with a letter after its title to say so, is not
      // this member's writing; nor is a work of the foundations, which they added and somebody else made.
      posts: posts
        .byAuthor(person.id)
        .filter((post) => !post.hand && post.kind !== "work" && post.layer !== "foundations")
        .sort((a, b) => (b.id === pinned) - (a.id === pinned) || a.position - b.position || b.id - a.id),
      notes: notes.byUser(person.id),
    })
  );
});

/** the canon: what the main admin has published. While its page is put away (CANON), the way to it leads to the corpus, where its pieces are */
router.get("/canon", member, (ctx) =>
  config.canon
    ? send(ctx.res, 200, canonPage({ session: ctx.session, keeper: users.main(), posts: posts.canon() }))
    : redirect(ctx.res, "/corpus")
);

/** what the writing boxes offer after an @ or a [[: the other members, and the articles that have titles */
router.get("/suggest.json", member, (ctx) => {
  const body = JSON.stringify({
    people: users
      .active()
      .filter((user) => user.id !== ctx.session.user.id)
      .map(({ username, name }) => ({ username, name })),
    articles: posts.titles(),
  });
  send(ctx.res, 200, body, { "Content-Type": "application/json; charset=utf-8" });
});

/* ---------------------------------------------------------------- members */

/*
 * The members are listed on the page they are invited from, the Member Log (src/routes-numbers.mjs).
 * What is done to one of them is done here. It is for the admins, and for the sub-admins given
 * the members to manage.
 */
const keeper = allowed("members");

/**
 * Someone the one asking may act on: never themselves. A sub-admin reaches
 * the members and no further, or one could give an admin a new password and
 * sign in as them, or put another sub-admin out.
 */
function otherMember(ctx) {
  const target = users.byId(numericId(ctx.params.id));
  if (!target) throw new HttpError(404, "No such member.");
  if (target.id === ctx.session.user.id) throw new HttpError(400, "Use your account page for that.");
  if (!isAdmin(ctx) && (target.role === "admin" || isSubAdmin(target)))
    throw new HttpError(403, "Only an admin can do that to an admin or a sub-admin.");
  return target;
}

/** where the members were listed before they were moved to the Member Log: an old address still leads to them */
router.get("/members", keeper, (ctx) => redirect(ctx.res, "/invitations"));

/** the role a member has, chosen from the list as a piece's status is, or typed to make a new one */
router.post("/members/:id/role", admin, form, (ctx) => {
  const target = users.byId(numericId(ctx.params.id));
  if (!target) throw new HttpError(404, "No such member.");
  // the last thing on the list is not a role: it leads to where the roles are renamed and deleted
  if (field(ctx, "role") === EDIT_ROLES && !field(ctx, "new_role")) return redirect(ctx.res, "/invitations/roles");
  const { title, error } = readRole((name) => ctx.form.get(name));
  if (error) throw new HttpError(422, error);
  if (title !== (target.title || "")) {
    users.setTitle(target.id, title);
    adminLog.record({ by: ctx.session.user.id, action: "role", member: target.id, detail: title || "none" });
  }
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true });
  redirect(ctx.res, "/invitations");
});

/**
 * A member whose line in the log an admin may change: any of them, the main
 * admin and themselves among them. The log is the admins' to keep, and what
 * is changed in it is put down in the admin log.
 */
function renamable(ctx) {
  const target = users.byId(numericId(ctx.params.id));
  if (!target) throw new HttpError(404, "No such member.");
  return target;
}

/**
 * Puts the members in the order given: `ids`, the first first. The main
 * admin is not among them: they stand first, whatever the order of the rest.
 */
router.post("/members/order", admin, form, (ctx) => {
  const ids = field(ctx, "ids").split(/[\s,]+/).filter(Boolean);
  if (ids.length === 0 || ids.length > 5000 || new Set(ids).size !== ids.length || ids.some((id) => !/^[1-9]\d{0,14}$/.test(id)))
    throw new HttpError(400, "That order could not be read.");
  users.arrange(ids.map(Number));
  if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true });
  redirect(ctx.res, "/invitations");
});

/** what is the matter with a screen name someone is to have, if anything; `user` is whose it is to be */
const screenNameProblem = (username, user) =>
  !SCREEN_NAME.test(username)
    ? SCREEN_NAME_SAYS
    : (users.byUsername(username)?.id ?? user.id) !== user.id
      ? "That screen name is taken. Choose another."
      : null;

/* how much may be noted of a member */
const MOST_NOTES = 20000;

const memberEditView = (ctx, target, extra = {}) =>
  memberEditPage({
    session: ctx.session,
    member: target,
    roles: roles(),
    notes: users.notes(target.id),
    main: users.main()?.id === target.id,
    // who is the Mentat, if anyone, and whether whoever is looking would name one where there is none
    mentat: users.mentat(),
    iAmMain: isMainAdmin(ctx),
    ...memberNumber(target),
    ...extra,
  });

router.get("/members/:id/edit", admin, (ctx) => {
  send(ctx.res, 200, memberEditView(ctx, renamable(ctx)));
});

/*
 * A member's line in the log is also changed where it stands, one thing at a time: their screen
 * name and their number are typed over in the log itself (public/log.js), and saved as each is
 * left. What is the matter with what was typed is said in the answer, and nothing is changed.
 */
const cellProblem = (ctx, error) => sendJson(ctx.res, 422, { error });

router.post("/members/:id/username", admin, form, (ctx) => {
  const target = renamable(ctx);
  const username = field(ctx, "username");
  const error = screenNameProblem(username, target);
  if (error) return cellProblem(ctx, error);
  if (username !== target.username) {
    users.setUsername(target.id, username);
    adminLog.record({ by: ctx.session.user.id, action: "screen-name", member: target.id, detail: target.username });
  }
  sendJson(ctx.res, 200, { ok: true, value: username, shown: username });
});

/** a member's number in full, for the admin who is about to type over it: the log shows only its end */
router.get("/members/:id/number", admin, (ctx) => {
  const { number, keeps } = memberNumber(renamable(ctx));
  sendJson(ctx.res, 200, { value: number ?? "", unread: number === null, keeps });
});

router.post("/members/:id/number", admin, form, (ctx) => {
  const target = renamable(ctx);
  const error = keepMemberNumber(target, field(ctx, "number"));
  if (error) return cellProblem(ctx, error);
  sendJson(ctx.res, 200, { ok: true, shown: memberNumber(target).shown });
});

router.post("/members/:id/edit", admin, form, (ctx) => {
  const target = renamable(ctx);
  // their role is read only from a form that asks for it: one that does not leaves it as it is, and
  // so does one that asked for a new role and then typed none
  const unsaid = !ctx.form.has("role") || ([NEW_ROLE, EDIT_ROLES].includes(field(ctx, "role")) && !field(ctx, "new_role"));
  const role = unsaid ? null : readRole((name) => ctx.form.get(name));
  const values = {
    name: field(ctx, "name").replace(/\s+/g, " "),
    username: field(ctx, "username"),
    number: field(ctx, "number"),
    // what is noted of them is read only from a form that asks for it: one that does not leaves it as it is
    ...(ctx.form.has("notes") && { notes: text(ctx, "notes").trim() }),
    ...(role && !role.error && { title: role.title }),
  };
  const again = (error) => send(ctx.res, 422, memberEditView(ctx, target, { error, values }));
  const error =
    !values.name || values.name.length > 80
      ? "Give their name, up to 80 characters."
      : screenNameProblem(values.username, target) ||
        role?.error ||
        ((values.notes ?? "").length > MOST_NOTES ? `Keep the notes under ${MOST_NOTES} characters.` : null);
  if (error) return again(error);
  // their number is kept with the list they were invited from; a form that did not ask for it changes nothing of it
  const problem = ctx.form.has("number") ? keepMemberNumber(target, values.number) : null;
  if (problem) return again(problem);
  if (role && role.title !== (target.title || "")) {
    users.setTitle(target.id, role.title);
    adminLog.record({ by: ctx.session.user.id, action: "role", member: target.id, detail: role.title || "none" });
  }
  if (values.name !== target.name) {
    users.setName(target.id, values.name);
    adminLog.record({ by: ctx.session.user.id, action: "renamed", member: target.id, detail: target.name });
  }
  if (values.username !== target.username) {
    users.setUsername(target.id, values.username);
    adminLog.record({ by: ctx.session.user.id, action: "screen-name", member: target.id, detail: target.username });
  }
  if (values.notes !== undefined && values.notes !== users.notes(target.id)) {
    users.setNotes(target.id, values.notes, ctx.session.user.id);
  }
  redirect(ctx.res, "/invitations?done=saved");
});

/** the main admin hands that place on to another admin; nobody else can */
router.post("/members/:id/main", admin, form, (ctx) => {
  if (users.main()?.id !== ctx.session.user.id) throw new HttpError(403, "Only the main admin can hand that place on.");
  const target = users.byId(numericId(ctx.params.id));
  if (!target) throw new HttpError(404, "No such member.");
  if (target.role !== "admin" || !target.active) throw new HttpError(400, "Only an admin can be made the main admin.");
  users.setMain(target.id);
  adminLog.record({ by: ctx.session.user.id, action: "main", member: target.id });
  redirect(ctx.res, "/invitations");
});

/**
 * Someone who can be made a sub-admin, or be one no longer: a member who can
 * still sign in. An admin has no need of permissions, and nobody chooses
 * their own.
 */
function grantee(ctx) {
  const target = otherMember(ctx);
  if (target.role === "admin") throw new HttpError(400, "An admin can already do everything.");
  if (!target.active) throw new HttpError(400, "Restore them first: someone who has been removed can do nothing here.");
  // what a sub-admin holds is held in the core: a sister is given nothing to wait for her there
  if (isSister(target)) throw new HttpError(400, "A sister holds nothing in the core. Bring them into the core first.");
  return target;
}

/** what a member may do besides what every member may; only an admin chooses it */
router.get("/members/:id/permissions", admin, (ctx) =>
  send(ctx.res, 200, permissionsPage({ session: ctx.session, member: grantee(ctx) }))
);

router.post("/members/:id/permissions", admin, form, (ctx) => {
  const target = grantee(ctx);
  // whatever is not a permission is passed over, and with nothing ticked they are a member again
  const keys = permissionKeys(ctx.form.getAll("can"));
  users.setPermissions(target.id, keys);
  adminLog.record({ by: ctx.session.user.id, action: "permissions", member: target.id, detail: keys.join(" ") });
  redirect(ctx.res, `/invitations?changed=${target.id}`);
});

/**
 * Which layer of the inner site a member is of: an admin brings a sister into the hidden core,
 * or makes one of the core a sister. An admin is of the core, and nobody moves themselves. Made
 * a sister, a member holds nothing a sub-admin holds and is not the Mentat: what the core gave
 * them is the core's to give again.
 */
router.post("/members/:id/shell", admin, form, (ctx) => {
  const target = otherMember(ctx);
  if (target.role === "admin") throw new HttpError(400, "An admin is of the hidden core.");
  const shell = field(ctx, "shell");
  if (!["core", "middle"].includes(shell)) throw new HttpError(400, "There is no such layer.");
  if (shell !== shellOf(target)) {
    users.setShell(target.id, shell);
    if (shell === "middle") {
      users.setPermissions(target.id, []);
      users.setMentat(target.id, false);
      // a page of theirs that is listening to a conversation was let in as one of the core, and would go on being
      // told what is said: every such page is let go of, and comes back by itself, theirs to be refused
      hangUp();
    }
    adminLog.record({ by: ctx.session.user.id, action: "shell", member: target.id, detail: shell === "core" ? "into the hidden core" : "to the middle shell" });
  }
  redirect(ctx.res, "/invitations");
});

/*
 * Who is the Mentat, by whose leave alone something may be released from one layer to the
 * next. While there is one, the place is theirs: to hand to another of the core or to lay
 * down, and no other admin takes it from them, the main admin included. When there is none,
 * the main admin names one. (And the server names one whatever stands: add-user --mentat.)
 */
router.post("/members/:id/mentat", admin, form, (ctx) => {
  const holder = users.mentat();
  if (holder && holder.id !== ctx.session.user.id) throw new HttpError(403, `${holder.name} is the Mentat, and the place is theirs to hand on.`);
  if (!holder && !isMainAdmin(ctx)) throw new HttpError(403, "Only the main admin names the Mentat.");
  const target = users.byId(numericId(ctx.params.id));
  if (!target) throw new HttpError(404, "No such member.");
  const named = field(ctx, "mentat") === "1";
  if (named && (isSister(target) || !target.active)) throw new HttpError(400, "The Mentat is one of the hidden core, who can sign in.");
  if (named !== Boolean(target.mentat)) {
    users.setMentat(target.id, named);
    adminLog.record({ by: ctx.session.user.id, action: "mentat", member: target.id, detail: named ? (holder ? "handed on" : "named") : "no longer" });
  }
  redirect(ctx.res, "/invitations");
});

router.post("/members/:id/password", keeper, form, async (ctx) => {
  const target = otherMember(ctx);
  // or any admin could sign in as the main one, and the canon would be anybody's
  if (users.main()?.id === target.id)
    throw new HttpError(400, "The main admin’s password is theirs to change. If it is lost, it can be reset from the server.");
  const password = generatePassword();
  users.setPassword(target.id, await hashPassword(password));
  destroySessionsFor(target.id);
  adminLog.record({ by: ctx.session.user.id, action: "password", member: target.id });
  send(ctx.res, 200, invitationsView(ctx, { password: { name: target.name, username: target.username, password } }));
});

router.post("/members/:id/remove", keeper, form, (ctx) => {
  const target = otherMember(ctx);
  if (target.role === "admin") throw new HttpError(400, "An admin cannot be removed here.");
  users.setActive(target.id, false);
  // whoever comes back comes back as a member: what a sub-admin could do is an admin's to give again,
  // and who is the Mentat is to be said again
  users.setPermissions(target.id, []);
  users.setMentat(target.id, false);
  destroySessionsFor(target.id);
  adminLog.record({ by: ctx.session.user.id, action: "removed", member: target.id });
  redirect(ctx.res, "/invitations");
});

router.post("/members/:id/restore", keeper, form, (ctx) => {
  const target = otherMember(ctx);
  users.setActive(target.id, true);
  adminLog.record({ by: ctx.session.user.id, action: "restored", member: target.id });
  redirect(ctx.res, "/invitations");
});

/* ---------------------------------------------------------------- account */

/* a member's preferences: the lighting of the pages, their screen name and password, and what they are told of */

const THEMES = ["night", "paper"];

router.get("/account", member, (ctx) =>
  send(
    ctx.res,
    200,
    accountPage({
      session: ctx.session,
      texts: textsOf(users.byId(ctx.session.user.id)),
      said:
        {
          password: "Your password has been changed, and you have been signed out everywhere else.",
          name: "Your screen name has been changed. Sign in with it from now on.",
          texts: "Saved.",
        }[ctx.url.searchParams.get("done")] ?? null,
    })
  )
);

/** a member's screen name is theirs to set: what they sign in with from then on, and are tagged by */
router.post("/account/name", member, form, (ctx) => {
  const user = users.byId(ctx.session.user.id);
  const username = field(ctx, "username");
  const error = screenNameProblem(username, user);
  if (error)
    return send(ctx.res, 422, accountPage({ session: ctx.session, nameError: error, username, texts: textsOf(user) }));
  if (username !== user.username) {
    users.setUsername(user.id, username);
    adminLog.record({ by: user.id, action: "screen-name", member: user.id, detail: user.username });
  }
  redirect(ctx.res, "/account?done=name");
});

router.post("/account/password", member, form, async (ctx) => {
  const current = ctx.form.get("current") || "";
  const password = ctx.form.get("password") || "";
  const user = users.byId(ctx.session.user.id);
  // guessing at the current password from a session left open is counted like guessing at the door
  const key = `changing ${user.id}`;
  const error = signInBlocked(key)
    ? "Too many attempts. Wait a quarter of an hour and try again."
    : current.length > 1000 || !(await verifyPassword(current, user.password_hash))
      ? (signInFailed(key), "That is not your current password.")
      : password === current
        ? "That is the password you have now. Choose a new one."
        : passwordProblem(password, user);
  if (error) return send(ctx.res, 422, accountPage({ session: ctx.session, error, texts: textsOf(user) }));
  signInSucceeded(key);
  users.setPassword(user.id, await hashPassword(password));
  destroySessionsFor(user.id, ctx.session.tokenHash);
  redirect(ctx.res, "/account?done=password");
});

/** how the pages look: the dark page or the light one */
router.post("/account/theme", member, form, (ctx) => {
  const theme = field(ctx, "theme");
  if (!THEMES.includes(theme)) throw new HttpError(400, "There is no such way for the pages to look.");
  users.setTheme(ctx.session.user.id, theme);
  redirect(ctx.res, "/account#lighting");
});

/* --------------------------- the corpus, and what is put away or brought back */

corpusRoutes(router);
pushRoutes(router);
numberRoutes(router);
relayRoutes(router);
houseRoutes(router);
outerRoutes(router);
middleRoutes(router);
releaseRoutes(router);
// the projects have a conversation each, which is there when the conversations are
if (config.messages) chatRoutes(router);
if (config.projects) projectRoutes(router);

/* ----------------------------------------------------------- static files */

const PUBLIC = join(SERVER_ROOT, "public");
const ASSETS = join(REPO_ROOT, "assets");

const KATEX = join(SERVER_ROOT, "node_modules", "katex", "dist");

router.get("/static/:file", (ctx) => sendFile(ctx.res, PUBLIC, ctx.params.file));
// the stylesheet and the fonts formulas are set in, from where npm put them
router.get("/katex/katex.min.css", (ctx) => sendFile(ctx.res, KATEX, "katex.min.css"));
router.get("/katex/fonts/:file", (ctx) => sendFile(ctx.res, join(KATEX, "fonts"), ctx.params.file));
// the ornament and the initials are the landing page's own, served from where they live
router.get("/assets/:file", (ctx) => sendFile(ctx.res, ASSETS, ctx.params.file));
// the typeface is here too, so that no page sends a reader's browser to a font service
router.get("/assets/fonts/:file", (ctx) =>
  sendFile(ctx.res, join(ASSETS, "fonts"), ctx.params.file, "public, max-age=2592000")
);
router.get("/robots.txt", (ctx) =>
  send(ctx.res, 200, "User-agent: *\nDisallow: /\n", { "Content-Type": "text/plain; charset=utf-8" })
);

/* ------------------------------------------------------------- the server */

async function handle(req, res) {
  const ctx = { req, res, url: null, params: {}, session: null, form: null };
  try {
    // an address that cannot be read is answered like any other that leads nowhere
    try {
      ctx.url = new URL(req.url.replace(/^\/{2,}/, "/"), "http://localhost");
    } catch {
      throw new HttpError(400, "That address cannot be read.");
    }
    const { url } = ctx;
    ctx.session = findSession(sessionToken(req));
    if (ctx.session) {
      // which layer of the inner site they are of, and whether they are the Mentat, as it stands now and not as it
      // stood when they signed in: whoever is not said to be of the core is not of it
      const kept = users.byId(ctx.session.user.id);
      ctx.session.user.shell = shellOf(kept);
      ctx.session.user.mentat = Boolean(kept?.mentat) && ctx.session.user.shell === "core";
    }

    const route = router.match(req.method, url.pathname);
    // A sister has the few pages of the middle shell (src/shells.mjs) and nothing else. Whatever else is asked
    // for is not there to her, and she is told so before any of it is run: it is the list of what is open
    // that is kept, so that nothing added to the forum is hers until it is put on that list.
    if (ctx.session && isSister(ctx.session.user) && !sisterMay(route)) throw new HttpError(404, NOT_FOUND);
    if (!route) throw new HttpError(404, NOT_FOUND);
    if (route.methodNotAllowed) throw new HttpError(405, "That action is not allowed here.");
    if (req.method === "POST" && !sameOrigin(req))
      throw new HttpError(403, "That request came from somewhere else.");

    ctx.params = route.params;
    for (const handler of route.handlers) {
      // a gatekeeper that has already answered returns true
      if ((await handler(ctx)) === true || res.writableEnded) break;
    }
  } catch (err) {
    const known = err instanceof HttpError;
    const busy = err instanceof Busy;
    const status = known ? err.status : busy ? 503 : err instanceof URIError ? 404 : 500;
    if (status === 500) console.error(err);
    if (res.headersSent) return res.destroy();
    const message = known || busy ? err.message : status === 404 ? NOT_FOUND : "Something went wrong.";
    const headers = busy ? { "Retry-After": "5" } : known ? err.headers : {};
    if (wantsJson(req)) return send(res, status, JSON.stringify({ error: message }), { "Content-Type": "application/json; charset=utf-8", ...headers });
    send(res, status, errorPage({ status, message, session: ctx.session }), headers);
  }
}

/** nothing a request can do may take the server down with it: what is not caught above is caught here */
function serve(req, res) {
  handle(req, res).catch((err) => {
    console.error(err);
    if (res.headersSent) return res.destroy();
    try {
      send(res, 500, "Something went wrong.", { "Content-Type": "text/plain; charset=utf-8" });
    } catch {
      res.destroy();
    }
  });
}

// links made before this server kept an index of them, or while it was not running
indexLinks();

sweepSessions();
setInterval(sweepSessions, 24 * 60 * 60 * 1000).unref();
lapseInvitations();
relay.start();
setInterval(lapseInvitations, 6 * 60 * 60 * 1000).unref();
setInterval(sweepPace, 60 * 60 * 1000).unref();

const server = createServer(serve);
// a visitor who opens a connection and then says nothing, or says it a byte at a time, is not waited on for long
server.headersTimeout = 20_000;
server.requestTimeout = 120_000;
server.keepAliveTimeout = 10_000;
server.maxHeadersCount = 100;
// a connection that breaks the rules of HTTP is closed with a plain refusal, and nothing more is made of it
server.on("clientError", (err, socket) => {
  if (socket.writable && !socket.destroyed) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
  else socket.destroy();
});

server.listen(config.port, config.host, () => {
  console.log(`Gesserit forum listening on http://${config.host}:${config.port}`);
  if (!config.secureCookies && !["127.0.0.1", "::1", "localhost"].includes(config.host))
    console.warn(
      "PUBLIC_URL is not an https address, so sessions are not marked Secure. Set it before members sign in over a network."
    );
  if (users.count() === 0)
    console.log(
      'No members yet. Make the first admin with:\n  npm run add-user -- --admin <screen name> "<Full Name>"'
    );
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    // the pages listening to conversations hold their connections open; let go of them
    hangUp();
    server.closeIdleConnections();
  });
}
