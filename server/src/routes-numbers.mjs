/*
 * Invitations: the page the members are kept from, and those who are to be
 * members. It lists the members, each with their role; under them those who
 * have been invited, with how each is reached; and it leads to the page
 * someone is invited from, where an admin gives their name, the screen name
 * proposed for them, their number or their address or both, and has a link
 * made for them. Here too are the sending of the announcement by text, the
 * page an invitation is taken up on, what a member asks to be told of, and
 * the sending of that.
 *
 * Those invited are the admins' to see. A sub-admin given the members to
 * manage has the page with the members on it and nothing of who is invited;
 * to anyone else it is not there. Texts about what is published are the
 * main admin's to send.
 */

import { createSession, hashPassword, passwordProblem } from "./auth.mjs";
import { adminLog, posts, users } from "./db.mjs";
import { admins, field, form, isAdmin, mainAdmin, may, member, NOT_FOUND, numericId, text } from "./gate.mjs";
import { HttpError, readForm, redirect, send, sendJson, sessionCookie, wantsJson } from "./http.mjs";
import {
  accept,
  addressed,
  canKeep,
  canLink,
  canTell,
  contacts,
  covered,
  coveredAddress,
  dialled,
  invitation,
  invite,
  linked,
  linkStands,
  open,
  SCREEN_NAME,
  SCREEN_NAME_SAYS,
  screenNameFor,
  sent,
  settle,
  setWants,
  TEXT_KEYS,
  wantsOf,
} from "./numbers.mjs";
import { readRole, roles } from "./roles.mjs";
import * as texts from "./texts.mjs";
import { invitationsPage, invitePage, numberPage, pieceTextPage, textsPage, welcomePage } from "./views-numbers.mjs";

const NO_KEY = "No number or address can be kept yet: NUMBERS_KEY is not set on the server, or is shorter than 32 characters.";

/** a gate: whoever keeps the members, an admin or a sub-admin given them to manage; to anyone else the page is not there */
function keepers(ctx) {
  if (member(ctx)) return true;
  if (!may(ctx, "members")) throw new HttpError(404, NOT_FOUND);
}

/** a gate: there is a key to seal numbers with */
function sealable() {
  if (!canKeep()) throw new HttpError(409, NO_KEY);
}

const SAID = {
  added: "They are put down.",
  saved: "Saved.",
  removed: "They are off the list, and what was kept to reach them by is deleted.",
  words: "The words are saved.",
  told: "The text is sent.",
  begun: "Sending has begun.",
  tried: "It is sent.",
};

/**
 * What was sealed for someone, as it was put down: "" if there is none, and
 * null if it is there but cannot be read, for want of the key or because it
 * was sealed with another.
 */
function unsealed(sealed) {
  if (!sealed) return "";
  if (!canKeep()) return null;
  try {
    return open(sealed);
  } catch {
    return null;
  }
}

const numberOf = (contact) => unsealed(contact.number);
const emailOf = (contact) => unsealed(contact.email);

/** the end of someone's number, for the list: no more of it than that is put on the page */
function endOf(contact) {
  const number = numberOf(contact);
  return number === "" ? null : number === null ? "sealed" : covered(number);
}

/** and of their address, its first letter and where it is kept */
function addressOf(contact) {
  const email = emailOf(contact);
  return email === "" ? null : email === null ? "sealed" : coveredAddress(email);
}

/**
 * The page the members are kept from. Whoever keeps the members has them;
 * those who are invited, and everything by which they are reached, are for
 * the admins alone. `extra` is what is to be said this once.
 */
export function invitationsView(ctx, extra = {}) {
  const admin = isAdmin(ctx);
  return invitationsPage({
    session: ctx.session,
    members: users.all(),
    roles: roles(),
    list: admin ? contacts.all().map((each) => ({ ...each, shown: endOf(each), address: addressOf(each) })) : null,
    last: admin ? sent.latest() : new Map(),
    run: admin ? texts.running() : null,
    blocked: canKeep() ? null : NO_KEY,
    unsendable: texts.cannotSend(),
    said: SAID[ctx.url.searchParams.get("done")] ?? null,
    ...extra,
  });
}

const textsView = (ctx, extra = {}) =>
  textsPage({
    session: ctx.session,
    list: contacts.all(),
    words: Object.fromEntries(Object.keys(texts.WORDS).map((kind) => [kind, texts.wordsFor(kind)])),
    run: texts.running(),
    blocked: canKeep() ? null : NO_KEY,
    unsendable: texts.cannotSend(),
    said: SAID[ctx.url.searchParams.get("done")] ?? null,
    ...extra,
  });

/**
 * What was typed for someone, and what is the matter with it if anything.
 * Neither a number nor an address is required: each is null where none was
 * given. The screen name is the one proposed for them, which they may
 * change as they come in; left empty, one is made from their name then.
 */
function readContact(ctx, except = 0) {
  const values = {
    name: field(ctx, "name").replace(/\s+/g, " "),
    screenName: field(ctx, "screen_name"),
    number: field(ctx, "number"),
    email: field(ctx, "email"),
  };
  const number = values.number ? dialled(values.number) : null;
  const email = values.email ? addressed(values.email) : null;
  const role = readRole((name) => ctx.form.get(name));
  const error =
    !values.name || values.name.length > 80
      ? "Give their name, up to 80 characters."
      : values.screenName && !SCREEN_NAME.test(values.screenName)
        ? SCREEN_NAME_SAYS
        : values.screenName && users.byUsername(values.screenName)
          ? "That screen name is a member’s already. Propose another."
          : (values.number || values.email) && !canKeep()
            ? NO_KEY
            : values.number && !number
              ? "That is not a telephone number. Write it with its country code: +1 415 555 0100."
              : number && contacts.taken(number, except)
                ? "That number is on the list already."
                : values.email && !email
                  ? "That is not an email address."
                  : role.error;
  return { values: { ...values, title: role.title }, number, email, title: role.title, error };
}

/**
 * A new link for someone to be handed, in place of any they had; it is shown
 * once and kept nowhere. With it go their number and their address, if they
 * are kept and can be read, for the admin who is about to write to them.
 */
function linkFor(ctx, contact) {
  const token = invite(contact);
  settle(contact.id, token);
  linked(contact.id);
  adminLog.record({ by: ctx.session.user.id, action: "invite-link", detail: contact.name });
  return {
    name: contact.name,
    link: `${texts.origin()}/welcome/${token}`,
    number: numberOf(contact) || null,
    email: emailOf(contact) || null,
  };
}

const BUSY = "Texts are being sent just now. Wait until they are done.";

/** whether texts are going out to many at this moment */
const sending = () => {
  const run = texts.running();
  return Boolean(run && !run.over);
};

function contactFor(ctx) {
  const contact = contacts.byId(numericId(ctx.params.id));
  if (!contact) throw new HttpError(404, "They are not on the list.");
  return contact;
}

const placeOf = (contact) => contacts.all().findIndex((each) => each.id === contact.id) + 1;

const editView = (ctx, contact, extra = {}) =>
  numberPage({
    session: ctx.session,
    contact,
    number: numberOf(contact),
    email: emailOf(contact),
    roles: roles(),
    keeps: canKeep(),
    place: placeOf(contact),
    total: contacts.count(),
    ...extra,
  });

/** where someone lands once they are in: the essay the corpus is drawn about, if there is one */
const firstPage = () => {
  const centre = posts.centre();
  return centre ? `/p/${centre.id}` : "/corpus";
};

export function numberRoutes(router) {
  /* ------------------------------------------------------------- the list */

  router.get("/invitations", keepers, (ctx) => {
    // said once, on coming back from choosing what someone may do
    const changed = isAdmin(ctx) && /^[1-9]\d{0,14}$/.test(ctx.url.searchParams.get("changed") || "")
      ? users.byId(Number(ctx.url.searchParams.get("changed")))
      : null;
    send(ctx.res, 200, invitationsView(ctx, { changed: changed && changed.role !== "admin" ? changed : null }));
  });

  const inviteView = (ctx, extra = {}) =>
    invitePage({ session: ctx.session, roles: roles(), blocked: canKeep() ? null : NO_KEY, ...extra });

  /** where someone is invited from */
  router.get("/invitations/new", admins, (ctx) => send(ctx.res, 200, inviteView(ctx)));

  /**
   * Puts someone down, with what they are to be reached by; and, unless it
   * is asked that they only be put down, makes the link they are to be
   * handed there and then.
   */
  router.post("/invitations", admins, form, (ctx) => {
    const { values, number, email, title, error } = readContact(ctx);
    if (error) return send(ctx.res, 422, inviteView(ctx, { error, values }));
    const id = contacts.add({ name: values.name, number, email, screenName: values.screenName, title });
    adminLog.record({ by: ctx.session.user.id, action: "invite-added", detail: values.name });
    if (field(ctx, "then") !== "link") return redirect(ctx.res, "/invitations?done=added");
    send(ctx.res, 201, invitationsView(ctx, { issued: linkFor(ctx, contacts.byId(id)) }));
  });

  /** what the texts say, the sending of them to everyone at once, and the trying of one */
  router.get("/invitations/texts", admins, (ctx) => send(ctx.res, 200, textsView(ctx)));

  router.post("/invitations/words", admins, form, (ctx) => {
    const words = Object.fromEntries(Object.keys(texts.WORDS).map((kind) => [kind, text(ctx, kind).replace(/\s+/g, " ").trim()]));
    for (const [kind, said] of Object.entries(words)) {
      const problem = texts.wordsProblem(kind, said);
      if (problem) throw new HttpError(422, `${texts.WORDS[kind].name}: ${problem}`);
    }
    for (const [kind, said] of Object.entries(words)) texts.setWords(kind, said);
    redirect(ctx.res, "/invitations/texts?done=words#words");
  });

  /** sends the announcement to a number of the main admin's own, to see how it reads; the number is not kept */
  router.post("/invitations/try", admins, form, async (ctx) => {
    if (texts.cannotSend()) throw new HttpError(409, texts.cannotSend());
    const number = dialled(field(ctx, "number"));
    if (!number) throw new HttpError(422, "That is not a telephone number. Write it with its country code: +1 415 555 0100.");
    const result = await texts.send(number, texts.wordsFor("invite").replaceAll("{link}", `${texts.origin()}/login`));
    if (!result.ok) return send(ctx.res, 422, textsView(ctx, { failed: `It was not sent. ${result.detail}` }));
    redirect(ctx.res, "/invitations/texts?done=tried#try");
  });

  /** texts everyone who has not been invited, in order; or once more everyone who was texted and has not come */
  router.post("/invitations/tell", admins, form, sealable, (ctx) => {
    if (texts.cannotSend()) throw new HttpError(409, texts.cannotSend());
    const again = field(ctx, "which") === "again";
    // the announcement is for those nobody has invited: someone holding a link made for them by hand is not sent another unasked
    const due = contacts.all().filter((each) => canTell(each) && (again ? each.told > 0 : each.told === 0 && !linkStands(each)));
    if (due.length === 0) throw new HttpError(409, "There is nobody to write to.");
    const what = again ? "The second message" : "The announcement";
    if (!texts.sendToMany(what, due, texts.tell)) throw new HttpError(409, BUSY);
    adminLog.record({
      by: ctx.session.user.id,
      action: "invite-texts",
      detail: `${what.toLowerCase()} to ${due.length === 1 ? "one person" : `${due.length} people`}`,
    });
    redirect(ctx.res, "/invitations?done=begun");
  });

  /* ------------------------------------------------------------ one of them */

  router.get("/invitations/:id", admins, (ctx) => send(ctx.res, 200, editView(ctx, contactFor(ctx))));

  router.post("/invitations/:id", admins, form, (ctx) => {
    const contact = contactFor(ctx);
    const { values, number, email, title, error } = readContact(ctx, contact.id);
    const place = field(ctx, "place");
    const problem = error ?? (/^[1-9]\d{0,4}$/.test(place) ? null : "Their place is a number, counting from 1.");
    if (problem) return send(ctx.res, 422, editView(ctx, contact, { error: problem, values: { ...values, place } }));
    contacts.change(contact.id, {
      name: values.name,
      // what cannot be read is not shown to be changed: left empty, it stays as it is
      number: !values.number && numberOf(contact) === null ? undefined : number,
      email: !values.email && emailOf(contact) === null ? undefined : email,
      // the screen name and the role are a member's own once they have come, and are changed where the members are
      screenName: contact.accepted_at ? undefined : values.screenName,
      title: contact.accepted_at ? undefined : title,
    });
    contacts.move(contact.id, Number(place));
    redirect(ctx.res, "/invitations?done=saved");
  });

  /** the role someone is to have when they come, chosen from the list as a piece's status is */
  router.post("/invitations/:id/role", admins, form, (ctx) => {
    const contact = contactFor(ctx);
    const { title, error } = readRole((name) => ctx.form.get(name));
    if (error) throw new HttpError(422, error);
    contacts.setTitle(contact.id, title);
    if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true });
    redirect(ctx.res, "/invitations");
  });

  router.post("/invitations/:id/remove", admins, form, (ctx) => {
    const contact = contactFor(ctx);
    contacts.remove(contact.id);
    adminLog.record({ by: ctx.session.user.id, action: "invite-removed", detail: contact.name });
    redirect(ctx.res, "/invitations?done=removed");
  });

  /**
   * Makes a link for someone to be handed, by whatever means the admin has
   * of reaching them. It takes the place of any link they had, and is shown
   * on the page that answers and nowhere after: only what it comes to is kept.
   */
  router.post("/invitations/:id/link", admins, form, (ctx) => {
    const contact = contactFor(ctx);
    if (!canLink(contact)) throw new HttpError(409, "They have taken up their account already.");
    // a text on its way carries a link, which a new one would end before it arrived
    if (sending()) throw new HttpError(409, BUSY);
    send(ctx.res, 200, invitationsView(ctx, { issued: linkFor(ctx, contact) }));
  });

  router.post("/invitations/:id/tell", admins, form, sealable, async (ctx) => {
    if (texts.cannotSend()) throw new HttpError(409, texts.cannotSend());
    const contact = contactFor(ctx);
    if (sending()) throw new HttpError(409, BUSY);
    if (!canTell(contact)) throw new HttpError(409, "They are not to be written to again.");
    const result = await texts.tell(contact);
    if (!result.ok) return send(ctx.res, 422, invitationsView(ctx, { failed: `${contact.name} was not written to. ${result.detail}` }));
    adminLog.record({ by: ctx.session.user.id, action: "invite-text", detail: contact.name });
    redirect(ctx.res, "/invitations?done=told");
  });

  /* ------------------------------------------------------- taking it up */

  // A link in a text is opened by whoever holds the telephone, who is not signed in. Looking at
  // the page uses nothing up, so a telephone that fetches the link to show a picture of it spends nothing.
  router.get("/welcome/:token", (ctx) => {
    const found = invitation(ctx.params.token);
    send(
      ctx.res,
      found ? 200 : 404,
      welcomePage({ found, token: ctx.params.token, values: found ? { username: screenNameFor(found) } : {} })
    );
  });

  router.post("/welcome/:token", async (ctx) => {
    const body = await readForm(ctx.req);
    const found = invitation(ctx.params.token);
    if (!found) return send(ctx.res, 404, welcomePage({ found: null }));
    const username = (body.get("username") || "").trim();
    const password = body.get("password") || "";
    const error = !SCREEN_NAME.test(username)
      ? SCREEN_NAME_SAYS
      : users.byUsername(username)
        ? "That screen name is taken. Choose another."
        : passwordProblem(password, { username, name: found.name });
    if (error) return send(ctx.res, 422, welcomePage({ found, token: ctx.params.token, error, values: { username } }));
    const passwordHash = await hashPassword(password);
    // while the password was being worked the link may have been spent or the name taken, by the same form sent twice
    const still = invitation(ctx.params.token);
    if (!still) return send(ctx.res, 404, welcomePage({ found: null }));
    if (users.byUsername(username))
      return send(ctx.res, 422, welcomePage({ found, token: ctx.params.token, error: "That screen name is taken. Choose another.", values: { username } }));
    const userId = accept(still, { username, passwordHash });
    redirect(ctx.res, firstPage(), { "Set-Cookie": sessionCookie(createSession(userId, ctx.req.headers["user-agent"])) });
  });

  /* ------------------------------------------ what a member asks to be told of */

  /** every member says what they are told of, whether or not there is yet a way to reach them */
  router.post("/account/texts", member, form, (ctx) => {
    const wanted = ctx.form.getAll("texts");
    setWants(ctx.session.user.id, TEXT_KEYS.filter((key) => wanted.includes(key)));
    redirect(ctx.res, "/account?done=texts#notifications");
  });

  /* ---------------------------------------------------- a text about a piece */

  function pieceFor(ctx) {
    const post = posts.byId(numericId(ctx.params.id));
    if (!post || post.status !== "published") throw new HttpError(404, NOT_FOUND);
    return post;
  }

  /**
   * Those who are to be told of this piece and have not been: of one written
   * here, everyone who is told of new pieces or of the corpus; of an
   * antecedent, which is a change to the corpus, those who asked for that.
   */
  function askers(post) {
    const had = sent.aboutPost(post.id);
    const due = contacts.wanting(post.kind === "work" ? "corpus" : "pieces").filter((each) => !had.has(each.id));
    return { due, already: had.size };
  }

  const pieceView = (ctx, post, extra = {}) => {
    const { due, already } = canKeep() ? askers(post) : { due: [], already: 0 };
    return pieceTextPage({
      session: ctx.session,
      post,
      words: texts.wordsFor("piece").replaceAll("{title}", post.title || "").replaceAll("{link}", `${texts.origin()}/p/${post.id}`),
      due: due.length,
      already,
      unsendable: canKeep() ? texts.cannotSend() : NO_KEY,
      run: texts.running(),
      ...extra,
    });
  };

  router.get("/p/:id/text", mainAdmin, (ctx) => send(ctx.res, 200, pieceView(ctx, pieceFor(ctx))));

  router.post("/p/:id/text", mainAdmin, form, sealable, (ctx) => {
    if (texts.cannotSend()) throw new HttpError(409, texts.cannotSend());
    const post = pieceFor(ctx);
    const { due } = askers(post);
    if (due.length === 0) return send(ctx.res, 422, pieceView(ctx, post, { error: "There is nobody it is to go to." }));
    if (!texts.sendToMany("The text about this piece", due, (contact) => texts.tellOfPiece(contact, post)))
      throw new HttpError(409, BUSY);
    redirect(ctx.res, `/p/${post.id}/text`);
  });
}

/** what a member has asked to be told of, and whether there is a number here to tell them by */
export const textsOf = (user) => ({ wants: wantsOf(user), reached: Boolean(canKeep() && contacts.byUser(user.id)?.number) });
