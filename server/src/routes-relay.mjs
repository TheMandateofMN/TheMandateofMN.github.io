/*
 * Stream: the main admin's stream of thought, and the sending of it to the
 * group chats kept elsewhere. The page it is written on, where everything
 * written there is kept under the box; the taking of the files that go with
 * it; and the page the accounts are linked and the chats chosen on. All of
 * it is the main admin's alone, since it is as the main admin that
 * everything here is sent.
 */

import { createHash } from "node:crypto";
import { csrfMatches } from "./auth.mjs";
import { config } from "./config.mjs";
import { field, form, mainAdmin, NOT_FOUND, numericId, text } from "./gate.mjs";
import { HttpError, redirect, send, sendJson } from "./http.mjs";
import { dialled } from "./numbers.mjs";
import { chats, deliveries, dispatch, dispatches, files, forgetGroups, groupsOn, PLATFORMS, retry, states } from "./relay.mjs";
import { thoughts } from "./stream.mjs";
import { chatsPage, sendPage } from "./views-relay.mjs";

function platformFor(ctx) {
  const key = ctx.params.platform;
  if (!Object.hasOwn(PLATFORMS, key)) throw new HttpError(404, NOT_FOUND);
  return key;
}

/* something short that changes whenever what a page shows of the accounts would */
const stamp = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

async function sendView(ctx, extra = {}) {
  const query = ctx.url.searchParams;
  // what has only now been sent, said again above the box while it is still remembered how it went
  const just = /^[1-9]\d{0,14}$/.test(query.get("sent") || "") ? dispatches.byId(Number(query.get("sent"))) : null;
  const before = /^[1-9]\d{0,14}$/.test(query.get("before") || "") ? Number(query.get("before")) : null;
  return sendPage({
    session: ctx.session,
    chats: chats.all(),
    states: await states(),
    stream: thoughts.page({ before }),
    just: just && { ...just, deliveries: deliveries.of(just.id) },
    ...extra,
  });
}

const SAID = {
  added: "The chat is on the list.",
  removed: "The chat is off the list.",
  unlinked: "The account is unlinked here. Remove “Gesserit” from its linked devices on the telephone too.",
  stopped: "Stopped. Nothing was linked.",
};

async function chatsView(ctx, extra = {}) {
  const all = await states();
  // the groups of each account that is linked and can be asked, less those on the list already
  const groups = {};
  const problems = {};
  for (const key of Object.keys(PLATFORMS)) {
    if (!all[key].linked) continue;
    try {
      groups[key] = (await groupsOn(key, { fresh: ctx.url.searchParams.get("look") === key })).filter(
        (group) => !chats.has(key, group.address)
      );
    } catch (error) {
      problems[key] = String(error?.message || "The groups could not be listed.");
    }
  }
  return chatsPage({
    session: ctx.session,
    chats: chats.all(),
    states: all,
    groups,
    problems,
    stamp: stamp(all),
    said: SAID[ctx.url.searchParams.get("done")] ?? null,
    ...extra,
  });
}

export function relayRoutes(router) {
  /* ---------------------------------------------------------- sending */

  router.get("/stream", mainAdmin, async (ctx) => send(ctx.res, 200, await sendView(ctx)));
  // where the page stood while it was called Send: an address kept from then still leads to it
  router.get("/send", mainAdmin, (ctx) => redirect(ctx.res, "/stream"));
  router.get("/send/chats", mainAdmin, (ctx) => redirect(ctx.res, "/stream/chats"));

  /** a file to go with what is sent: the file itself is the body of the request */
  router.post("/stream/files", mainAdmin, async (ctx) => {
    if (!csrfMatches(ctx.session, ctx.req.headers["x-csrf-token"]))
      throw new HttpError(403, "This page is out of date. Reload it and try again.");
    const megabytes = Math.round(config.maxSendBytes / 1024 / 1024);
    if (Number(ctx.req.headers["content-length"]) > config.maxSendBytes) throw new HttpError(413, `A file can be up to ${megabytes} MB.`);
    let name = "";
    try {
      name = decodeURIComponent(String(ctx.req.headers["x-file-name"] || ""));
    } catch {
      // an unreadable name is no reason to refuse the file
    }
    const file = await files.take(ctx.req, {
      userId: ctx.session.user.id,
      name,
      type: String(ctx.req.headers["content-type"] || "").split(";")[0].trim(),
    });
    sendJson(ctx.res, 201, { id: file.id, name: file.name, bytes: file.bytes });
  });

  /** what is written goes to the chats that are ticked, and is kept in the stream */
  router.post("/stream", mainAdmin, form, async (ctx) => {
    const body = text(ctx, "body").trim();
    const all = chats.all();
    const to = ctx.form.getAll("to").map(Number).filter((id) => all.some((chat) => chat.id === id));
    const attached = [...new Set(ctx.form.getAll("file"))]
      .map((id) => (/^[1-9]\d{0,14}$/.test(id) ? files.byId(Number(id)) : null))
      .filter((file) => file && file.dispatch_id === null && !file.removed_at);
    const error =
      !body && attached.length === 0
        ? "There is nothing to send: write something, or add a file."
        : body.length > config.maxSendLength
          ? `Keep it under ${config.maxSendLength} characters.`
          : attached.length > config.maxSendFiles
            ? `At most ${config.maxSendFiles} files go with one thing sent.`
            : to.length === 0
              ? all.length === 0
                ? "No chat is set up to send to yet."
                : "Choose at least one chat to send it to."
              : null;
    if (error) return send(ctx.res, 422, await sendView(ctx, { error, values: { body, to, files: attached } }));
    const userId = ctx.session.user.id;
    const id = dispatch({ userId, body, fileIds: attached.map((file) => file.id), chatIds: to });
    thoughts.keep({
      userId,
      body,
      files: attached.map((file) => file.name),
      chats: to.map((chatId) => all.find((chat) => chat.id === chatId)),
      dispatchId: id,
    });
    // back to the top of the page, where the next thing is written, with how this one is going said above it
    redirect(ctx.res, `/stream?sent=${id}`);
  });

  /** how what was lately sent stands, and the accounts, for the page that is watching */
  router.get("/stream/state", mainAdmin, async (ctx) =>
    sendJson(ctx.res, 200, { deliveries: deliveries.latest(), stamp: stamp(await states()) })
  );

  router.post("/stream/deliveries/:id/again", mainAdmin, form, (ctx) => {
    if (!retry(numericId(ctx.params.id))) throw new HttpError(409, "That is not waiting to be sent again.");
    redirect(ctx.res, "/stream#sent");
  });

  /**
   * Forgets one thought, here: it is taken out of the stream, with what is remembered of how
   * it went. It stays in the chats it was sent to. This is the only way a thought leaves.
   */
  router.post("/stream/thoughts/:id/forget", mainAdmin, form, (ctx) => {
    const thought = thoughts.byId(numericId(ctx.params.id));
    if (!thought) throw new HttpError(404, NOT_FOUND);
    if (thought.sending?.deliveries.some((each) => each.state === "waiting")) throw new HttpError(409, "It is still on its way.");
    if (thought.sending) dispatches.remove(thought.sending.id);
    thoughts.remove(thought.id);
    redirect(ctx.res, "/stream#sent");
  });

  /* ------------------------------------------------- the accounts and chats */

  router.get("/stream/chats", mainAdmin, async (ctx) => send(ctx.res, 200, await chatsView(ctx)));

  router.post("/stream/chats", mainAdmin, form, async (ctx) => {
    const platform = field(ctx, "platform");
    if (!Object.hasOwn(PLATFORMS, platform)) throw new HttpError(400, "There is no such service.");
    // a chat is taken from the account's own list of its groups, and is called what it is called there
    const group = (await groupsOn(platform)).find((each) => each.address === field(ctx, "address"));
    if (!group) throw new HttpError(422, "Choose one of the account’s groups.");
    if (!chats.has(platform, group.address)) chats.add({ platform, address: group.address, name: group.name.slice(0, 120) });
    redirect(ctx.res, "/stream/chats?done=added");
  });

  router.post("/stream/chats/:id/remove", mainAdmin, form, (ctx) => {
    chats.remove(numericId(ctx.params.id));
    redirect(ctx.res, "/stream/chats?done=removed");
  });

  router.post("/stream/accounts/:platform/link", mainAdmin, form, async (ctx) => {
    const key = platformFor(ctx);
    const typed = field(ctx, "phone");
    const number = typed ? dialled(typed) : null;
    if (typed && !number)
      return send(ctx.res, 422, await chatsView(ctx, { error: { [key]: "That is not a telephone number. Write it with its country code: +1 415 555 0100." } }));
    await PLATFORMS[key].link({ phone: number ? number.slice(1) : null });
    forgetGroups(key);
    redirect(ctx.res, `/stream/chats#${key}`);
  });

  router.post("/stream/accounts/:platform/unlink", mainAdmin, form, async (ctx) => {
    const key = platformFor(ctx);
    // the same lets go of a link that is being made and has not been taken up
    const { linked } = await PLATFORMS[key].state();
    await PLATFORMS[key].unlink();
    forgetGroups(key);
    redirect(ctx.res, `/stream/chats?done=${linked ? "unlinked" : "stopped"}`);
  });
}
