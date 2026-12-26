/*
 * The pages of the middle shell: the reading room, which lists what of the Apocrypha has been
 * released to it, and a piece of that, as it was worded when it was released, with what is
 * said of it there. A sister has them under the middle shell's own head (views.mjs, `page`);
 * one of the hidden core has them under the core's, with a line that says what she is looking
 * at and where it was decided.
 */

import { isSister } from "./permissions.mjs";
import { timeTag, titledIn } from "./render.mjs";
import { MOST_COMMENT, said } from "./shells.mjs";
import { csrfField, html, may, named, notice, page, plural, raw, scriptsFor, veilRule } from "./views.mjs";

const NUMERALS = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

/** a count as the Romans wrote it, which is how the pieces of the reading room are numbered */
export function roman(n) {
  let left = n;
  let out = "";
  for (const [value, letters] of NUMERALS) {
    while (left >= value) {
      out += letters;
      left -= value;
    }
  }
  return out;
}

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

const UNTITLED = "Untitled";

/**
 * The reading room. `pieces` are what stands released, in the order the pieces are kept in:
 * each { id, title, opening, said }, `said` being how many things are said under it.
 */
export function middleRoomPage({ session, pieces }) {
  const sister = isSister(session.user);
  return page({
    title: "Apocrypha",
    session,
    current: "middle",
    main: html`
      <section class="room">
        <p class="rubric room__rubric">The Middle Shell</p>
        <h1 class="page-title room__title">Apocrypha</h1>
        ${sister
          ? html`<p class="room__lede">
              Sister ${firstName(session.user.name)}, these are the writings that have been opened to you. Read them slowly, and say
              beneath them what they stir.
            </p>`
          : html`<p class="room__lede">
              What the sisters of the middle shell are given to read, as they read it. A piece comes here by being
              <a href="/releases">released</a>, and in no other way.
            </p>`}
        ${veilRule}
        ${pieces.length > 0
          ? html`<ol class="room__list">
              ${pieces.map(
                (piece, i) =>
                  html`<li class="room__piece">
                    <span class="room__n" aria-hidden="true">${roman(i + 1)}</span>
                    <a class="room__name" href="/apocrypha/${piece.id}">${piece.title || UNTITLED}</a>
                    ${piece.opening && html`<p class="room__opening">${piece.opening}</p>`}
                    ${piece.said > 0 && html`<p class="room__said">${plural(piece.said, "voice")} beneath it</p>`}
                  </li>`
              )}
            </ol>`
          : html`<p class="empty room__none">
              ${sister ? "Nothing has been opened yet. What is written is still being weighed." : "Nothing stands released to the middle shell."}
            </p>`}
      </section>
    `,
  });
}

/** when a release was decided, and how, for those of the core */
const decided = (release) =>
  html`released ${raw(timeTag(release.decided_at))}
  ${release.decided_how === "mentat" ? html`by the Mentat’s leave` : html`by the consent of the whole inner circle`}`;

/**
 * A piece of the reading room. `release` is the release it stands there by, whose wording is
 * what is read; `html` is that wording set for the middle shell; `comments` are what is said
 * of it there. `error` is what was the matter with something just said, and `typed` what it was.
 */
export function middlePiecePage({ session, release, html: set, comments, error, typed = "" }) {
  const { user } = session;
  const sister = isSister(user);
  const title = release.title || "";
  // where the text opens with its own title, set large, that is the one that is read
  const titled = titledIn(release.body);
  // the core has since worded the piece another way: the sisters still read this
  const changed = !sister && (release.post_title !== release.title || release.post_body !== release.body);
  const mayRemove = (comment) => comment.user_id === user.id || (!sister && may(session, "moderate"));
  return page({
    title: named(title, release.body),
    session,
    width: "piece",
    current: "middle-piece",
    scripts: scriptsFor(release.body),
    main: html`
      <article class="post post--text room-piece">
        <header class="post__head room-piece__head">
          <p class="rubric room__rubric"><a href="/apocrypha">Apocrypha</a></p>
          ${title && html`<h1 class="post__title post__title--text room-piece__title${titled && " visually-hidden"}">${title}</h1>`}
          ${!sister &&
          html`<p class="room-piece__core">
            As the sisters read it: ${decided(release)}. <a href="/releases/${release.id}">The release</a> ·
            <a href="/p/${release.post_id}">The piece in the core</a>${changed &&
            html` · <strong>The core has since changed it</strong>; the new wording is not read here until it is released.`}
          </p>`}
        </header>
        <div class="prose" data-article>${raw(set)}</div>
      </article>

      ${veilRule}

      <section class="voices" id="said" aria-labelledby="said-title">
        <h2 class="section-title voices__title" id="said-title">Said beneath it</h2>
        ${comments.length > 0
          ? html`<ol class="voices__list">
              ${comments.map(
                (comment) =>
                  html`<li class="voice" id="said-${comment.id}">
                    <p class="voice__who"><strong>${comment.author_name}</strong> ${raw(timeTag(comment.created_at))}</p>
                    <div class="voice__body">${raw(said(comment.body))}</div>
                    ${mayRemove(comment) &&
                    html`<form class="voice__acts" method="post" action="/apocrypha/comments/${comment.id}/remove">
                      ${csrfField(session)}
                      <button class="link link--quiet" type="submit" data-confirm="Take this away? It is no longer shown to anyone.">Take away</button>
                    </form>`}
                  </li>`
              )}
            </ol>`
          : html`<p class="empty empty--notes voices__none">Nothing has been said yet.</p>`}
        <form class="form voices__form" method="post" action="/apocrypha/${release.post_id}/comments#said">
          ${csrfField(session)} ${notice(error)}
          <label for="voice">${sister ? "Speak" : "Answer the sisters"}</label>
          ${!sister && html`<p class="hint">What is said here is read by every sister, under your name.</p>`}
          <textarea id="voice" name="body" rows="4" maxlength="${MOST_COMMENT}" required>${typed}</textarea>
          <button class="button button--small" type="submit">${sister ? "Say it" : "Say it there"}</button>
        </form>
      </section>

      <p class="page-foot page-foot--piece">
        <a class="button button--quiet button--small" href="/apocrypha">Return to the Apocrypha</a>
      </p>
    `,
  });
}
