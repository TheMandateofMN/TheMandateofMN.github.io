/*
 * Releases: where the hidden core decides what passes to the middle shell, and from the middle
 * shell to the outer site (src/shells.mjs says what a release is and what it takes). Everyone
 * of the core has these pages, since everyone of the inner circle is asked. Those who edit
 * propose; each of the circle consents or objects; the Mentat may give leave alone; and what
 * stands released can be taken back. Nothing here is there to a sister.
 */

import { config } from "./config.mjs";
import { posts, users } from "./db.mjs";
import { allowed, field, form, may, member, NOT_FOUND, numericId } from "./gate.mjs";
import { HttpError, redirect, send } from "./http.mjs";
import { ReleaseError, releases, renderReleased, TARGETS, unfit } from "./shells.mjs";
import { releasePage, releasesPage } from "./views-releases.mjs";
import { prepare } from "./weave.mjs";

const SAID = {
  proposed: "It is proposed. It is released when everyone of the inner circle has consented, or by the Mentat’s leave.",
  released: "It is released.",
  consent: "Your consent is recorded.",
  object: "Your objection is recorded. It stands until you take it back.",
  over: "It is withdrawn.",
  back: "It is taken back, and is no longer read there.",
};

function asked(ctx) {
  const release = releases.byId(numericId(ctx.params.id));
  if (!release) throw new HttpError(404, NOT_FOUND);
  return release;
}

/** the page of every release, with whatever is to be told */
const listView = (ctx, extra = {}) =>
  releasesPage({
    session: ctx.session,
    open: releases.open().map((release) => ({ ...release, answers: releases.answers(release.id) })),
    middle: releases.standing("middle"),
    outer: releases.standing("outer"),
    dormant: releases.dormant(),
    past: releases.past(),
    candidates: may(ctx, "edit") ? Object.fromEntries(TARGETS.map((target) => [target, releases.candidates(target)])) : null,
    circle: users.circle(),
    said: SAID[ctx.url.searchParams.get("done")] ?? null,
    ...extra,
  });

async function oneView(ctx, release, extra = {}, status = 200) {
  await prepare(release.body);
  send(
    ctx.res,
    status,
    releasePage({
      session: ctx.session,
      release,
      html: renderReleased(release.body, { initial: config.dropcaps && Boolean(release.title) }),
      answers: releases.answers(release.id),
      // why it could not be released as things stand, whoever consented: said while it is open
      unfit: release.state === "open" ? unfit(posts.byId(release.post_id), release.target) : null,
      said: SAID[ctx.url.searchParams.get("done")] ?? null,
      ...extra,
    })
  );
}

/** does something to a release and goes back to it; what cannot be done is said on its page */
async function done(ctx, work, said) {
  const release = asked(ctx);
  let after;
  try {
    after = work(release);
  } catch (error) {
    if (!(error instanceof ReleaseError)) throw error;
    return oneView(ctx, releases.byId(release.id), { error: error.message }, 422);
  }
  redirect(ctx.res, `/releases/${release.id}?done=${typeof said === "function" ? said(after) : said}`);
}

export function releaseRoutes(router) {
  router.get("/releases", member, (ctx) => send(ctx.res, 200, listView(ctx)));

  router.get("/releases/:id", member, (ctx) => oneView(ctx, asked(ctx)));

  /** proposes a piece for a layer, as it is worded now */
  router.post("/releases", allowed("edit"), form, (ctx) => {
    const target = field(ctx, "target");
    const piece = field(ctx, "post");
    let release;
    try {
      if (!/^[1-9]\d{0,14}$/.test(piece)) throw new ReleaseError("Choose a piece.");
      release = releases.propose({ postId: Number(piece), target, by: ctx.session.user.id });
    } catch (error) {
      if (!(error instanceof ReleaseError)) throw error;
      return send(ctx.res, 422, listView(ctx, { error: error.message }));
    }
    redirect(ctx.res, `/releases/${release.id}?done=${release.state === "released" ? "released" : "proposed"}`);
  });

  /** one of the inner circle consents, or objects */
  router.post("/releases/:id/answer", member, form, (ctx) => {
    const answer = field(ctx, "answer");
    return done(
      ctx,
      (release) => releases.answer({ id: release.id, by: ctx.session.user.id, answer }),
      (after) => (after.state === "released" ? "released" : answer === "consent" ? "consent" : "object")
    );
  });

  /** the Mentat gives leave */
  router.post("/releases/:id/grant", member, form, (ctx) => done(ctx, (release) => releases.grant({ id: release.id, by: ctx.session.user.id }), "released"));

  /** a proposal is withdrawn or refused, and a release that stands is taken back */
  router.post("/releases/:id/end", member, form, (ctx) =>
    done(
      ctx,
      (release) => releases.end({ id: release.id, by: ctx.session.user.id }),
      (after) => (after.decided_at ? "back" : "over")
    )
  );
}
