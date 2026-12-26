/*
 * The middle shell: the reading room of the sisters. It has what of the Apocrypha stands
 * released to it (src/shells.mjs says how a piece comes to), each piece as it was worded when
 * it was released, and under each what the sisters say of it. It has nothing else: a piece
 * that is not released is not there, whatever is asked for.
 *
 * Those of the hidden core come here too, since they see every layer, and read what a sister
 * reads, set as she reads it.
 */

import { config } from "./config.mjs";
import { form, may, member, NOT_FOUND, numericId, text } from "./gate.mjs";
import { HttpError, redirect, send } from "./http.mjs";
import { isSister } from "./permissions.mjs";
import { comments, MOST_COMMENT, openingReleased, releases, renderReleased } from "./shells.mjs";
import { middlePiecePage, middleRoomPage } from "./views-middle.mjs";
import { prepare } from "./weave.mjs";

/** the release a piece stands in the middle shell by: where there is none, there is no such page, to anyone */
function released(ctx, id = numericId(ctx.params.id)) {
  const release = releases.standingFor(id, "middle");
  if (!release) throw new HttpError(404, NOT_FOUND);
  return release;
}

async function show(ctx, release, extra = {}, status = 200) {
  // what the wording draws is drawn before it is shown, as a piece's is in the core
  await prepare(release.body);
  send(
    ctx.res,
    status,
    middlePiecePage({
      session: ctx.session,
      release,
      html: renderReleased(release.body, { initial: config.dropcaps && Boolean(release.title) }),
      comments: comments.on(release.post_id),
      ...extra,
    })
  );
}

export function middleRoutes(router) {
  router.get("/apocrypha", member, (ctx) => {
    const counts = comments.counts();
    send(
      ctx.res,
      200,
      middleRoomPage({
        session: ctx.session,
        pieces: releases.standing("middle").map((release) => ({
          id: release.post_id,
          title: release.title,
          opening: openingReleased(release),
          said: counts.get(release.post_id) ?? 0,
        })),
      })
    );
  });

  router.get("/apocrypha/:id", member, (ctx) => show(ctx, released(ctx)));

  /** something said of a piece there, by a sister or by one of the core who answers her */
  router.post("/apocrypha/:id/comments", member, form, (ctx) => {
    const release = released(ctx);
    const body = text(ctx, "body").trim();
    const error = !body ? "Say something first." : body.length > MOST_COMMENT ? `Keep it under ${MOST_COMMENT} characters.` : null;
    if (error) return show(ctx, release, { error, typed: body }, 422);
    const id = comments.add({ postId: release.post_id, userId: ctx.session.user.id, body });
    redirect(ctx.res, `/apocrypha/${release.post_id}#said-${id}`);
  });

  /** what was said is taken away by whoever said it, or by one of the core who moderates; it is kept, and not shown */
  router.post("/apocrypha/comments/:id/remove", member, form, (ctx) => {
    const comment = comments.byId(numericId(ctx.params.id));
    if (!comment || comment.removed_at) throw new HttpError(404, NOT_FOUND);
    // and only while the piece it is under is still there to be read
    const release = released(ctx, comment.post_id);
    const { user } = ctx.session;
    if (comment.user_id !== user.id && (isSister(user) || !may(ctx, "moderate")))
      throw new HttpError(403, "Only whoever said it can take it away.");
    comments.remove(comment.id, user.id);
    redirect(ctx.res, `/apocrypha/${release.post_id}#said`);
  });
}
