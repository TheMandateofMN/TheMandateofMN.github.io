/*
 * The pages of the releases: the list of what is proposed, what stands released to each layer
 * and what is over; and the page of one release, with the wording that is in question, the
 * checks it has to pass, what each of the inner circle has answered, and what can be done.
 */

import { timeTag } from "./render.mjs";
import { targetName } from "./shells.mjs";
import { csrfField, html, notice, page, plural, raw } from "./views.mjs";

const UNTITLED = "[Untitled]";
const titleOf = (release) => release.title || release.post_title || UNTITLED;

const STATES = {
  open: "Proposed",
  released: "Released",
  refused: "Refused",
  withdrawn: "Taken back",
  superseded: "Replaced by a later release",
};

/** how a release was decided, in a few words */
const how = (release) => (release.decided_how === "mentat" ? "by the Mentat’s leave" : "by the consent of the whole inner circle");

/** where a release stands, in a line */
function standingOf(release) {
  if (release.state === "open") return html`Proposed ${raw(timeTag(release.proposed_at))}${release.proposed_by_name && html` by ${release.proposed_by_name}`}`;
  if (release.state === "released")
    return html`Released ${raw(timeTag(release.decided_at))} ${how(release)}${release.decided_how === "mentat" && release.decided_by_name && html` (${release.decided_by_name})`}`;
  // one that was never released was withdrawn by whoever proposed it; one that was, was taken back
  const word = release.state === "withdrawn" && !release.decided_at ? "Withdrawn" : STATES[release.state];
  return html`${word} ${raw(timeTag(release.ended_at))}${release.ended_by_name && release.state !== "superseded" && html` by ${release.ended_by_name}`}`;
}

/** how many of the inner circle have consented to a release that is open */
const tally = (answers) => {
  const yes = answers.filter((each) => each.answer === "consent").length;
  const no = answers.filter((each) => each.answer === "object").length;
  return `${yes} of ${answers.length} consent${no > 0 ? `, ${no} ${no === 1 ? "objects" : "object"}` : ""}`;
};

const row = (release, more = null) =>
  html`<tr>
    <td><a href="/releases/${release.id}">${titleOf(release)}</a></td>
    <td>${release.target === "outer" ? "Outer site" : "Middle shell"}</td>
    <td>${standingOf(release)}${more && html`<span class="releases__more">${more}</span>`}</td>
  </tr>`;

const table = (rows, label) =>
  html`<table class="members releases__table" aria-label="${label}">
    <thead>
      <tr>
        <th scope="col">Piece</th>
        <th scope="col">To</th>
        <th scope="col">Where it stands</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>`;

/** the form a piece is proposed with, for one layer: `list` is what could be proposed for it */
function proposeForm({ session, target, list }) {
  const open = list.filter((piece) => !piece.stands && !piece.proposed);
  return html`<form class="form form--small releases__propose" method="post" action="/releases">
    ${csrfField(session)}
    <input type="hidden" name="target" value="${target}" />
    <label for="propose-${target}">${target === "outer" ? "From the middle shell to the outer site" : "From the core to the middle shell"}</label>
    ${open.length > 0
      ? html`<select id="propose-${target}" name="post" required>
            <option value="">Choose a piece…</option>
            ${open.map((piece) => html`<option value="${piece.id}">${piece.title || UNTITLED}</option>`)}
          </select>
          <button class="button button--small" type="submit">Propose</button>`
      : html`<p class="hint">
          ${target === "outer"
            ? "Nothing can be proposed: a piece goes to the outer site only once it stands released to the middle shell and is marked Missionaria, and every such piece is released or proposed already."
            : "Nothing can be proposed: every published piece of the Apocrypha is released or proposed already, as it is now worded."}
        </p>`}
  </form>`;
}

/**
 * Every release. `open` are those proposed, each with `answers`; `middle` and `outer` what
 * stands released to each layer and is read there; `dormant` what was released and is read
 * nowhere now; `past` what is over. `candidates` is what could be proposed for each layer, for
 * those who edit, and null for everyone else. `circle` is the inner circle as it stands.
 */
export function releasesPage({ session, open, middle, outer, dormant, past, candidates, circle, said, error }) {
  const mentats = circle.filter((each) => each.mentat);
  return page({
    title: "Releases",
    session,
    width: "wide",
    current: "releases",
    main: html`
      <h1 class="page-title">Releases</h1>
      ${notice(error)} ${said && notice(said, "ok")}
      <p class="lede releases__lede">
        Nothing written in the core is read in the <a href="/apocrypha">middle shell</a>, and nothing in the middle shell goes to the
        outer site, until it is released: proposed by someone who edits, and then let through by the Mentat’s leave or by the
        consent of everyone in the inner circle. What is released is the wording that was proposed, and no later one.
      </p>
      <p class="hint releases__circle">
        The inner circle is ${plural(circle.length, "member")} of the core: ${circle.map((each) => each.name).join(", ")}.
        ${mentats.length > 0 ? `The Mentat is ${mentats.map((each) => each.name).join(" and ")}.` : "No Mentat is named, so only everyone’s consent releases."}
      </p>

      <h2 class="section-title" id="open">Proposed</h2>
      ${open.length > 0
        ? table(
            open.map((release) => row(release, tally(release.answers))),
            "What is proposed"
          )
        : html`<p class="empty empty--notes">Nothing is waiting to be decided.</p>`}

      ${candidates &&
      html`<h2 class="section-title" id="propose">Propose</h2>
        ${proposeForm({ session, target: "middle", list: candidates.middle })} ${proposeForm({ session, target: "outer", list: candidates.outer })}`}

      <h2 class="section-title" id="middle">In the middle shell</h2>
      ${middle.length > 0 ? table(middle.map((release) => row(release)), "What stands released to the middle shell") : html`<p class="empty empty--notes">Nothing stands released to the middle shell.</p>`}

      <h2 class="section-title" id="outer">For the outer site</h2>
      ${outer.length > 0 ? table(outer.map((release) => row(release)), "What stands released to the outer site") : html`<p class="empty empty--notes">Nothing stands released to the outer site.</p>`}

      ${dormant.length > 0 &&
      html`<h2 class="section-title" id="dormant">Released, and read nowhere</h2>
        <p class="hint">
          These were released, and are not read beyond the core as things stand: the piece is no longer published there, is no
          longer of the Apocrypha or marked Missionaria, or no longer stands in the middle shell. They are read again if that is
          put right, unless they are taken back.
        </p>
        ${table(dormant.map((release) => row(release)), "What was released and is read nowhere")}`}

      ${past.length > 0 &&
      html`<h2 class="section-title" id="past">Over</h2>
        ${table(past.map((release) => row(release)), "What is over")}`}
    `,
  });
}

const check = (ok, words) =>
  html`<li class="release-checks__item release-checks__item--${ok ? "ok" : "wanting"}"><span class="release-checks__mark" aria-hidden="true">${ok ? "✓" : "·"}</span> <span>${words}</span></li>`;

/**
 * One release. `html` is its wording, set as it is read beyond the core; `answers` is everyone
 * of the inner circle with what they answered; `unfit` is why it could not be released as
 * things stand, or null.
 */
export function releasePage({ session, release, html: set, answers, unfit, said, error }) {
  const { user } = session;
  const open = release.state === "open";
  const released = release.state === "released";
  const mine = answers.find((each) => each.id === user.id) ?? null;
  const mentats = answers.filter((each) => each.mentat);
  const iAmMentat = mentats.some((each) => each.id === user.id);
  const everyone = answers.length > 0 && answers.every((each) => each.answer === "consent");
  const changed = release.post_title !== release.title || release.post_body !== release.body;
  const act = (action, label, { name, value, confirm, kind = "button button--small" } = {}) =>
    html`<form method="post" action="/releases/${release.id}/${action}">
      ${csrfField(session)} ${name && html`<input type="hidden" name="${name}" value="${value}" />`}
      <button class="${kind}" type="submit" ${confirm && html`data-confirm="${confirm}"`}>${label}</button>
    </form>`;
  return page({
    title: `Release: ${titleOf(release)}`,
    session,
    width: "piece",
    current: "release",
    main: html`
      <p class="rubric"><a href="/releases">Releases</a></p>
      <h1 class="page-title">${titleOf(release)}</h1>
      ${notice(error)} ${said && notice(said, "ok")}
      <p class="releases__stands">
        <strong>To ${targetName(release.target)}.</strong> ${standingOf(release)}.
        ${released && html`<a href="${release.target === "middle" ? `/apocrypha/${release.post_id}` : "/releases#outer"}">${release.target === "middle" ? "Read it there" : "What stands for the outer site"}</a> ·`}
        <a href="/p/${release.post_id}">The piece in the core</a>
      </p>
      ${changed &&
      html`<p class="notice notice--ok" role="status">
        The core has worded this piece another way since. What is ${open ? "proposed" : "released"} here is the wording below, and no
        other: the new one is read beyond the core only if it is released in its turn.
      </p>`}

      ${open &&
      html`<section class="releases__checks" aria-labelledby="checks-title">
        <h2 class="section-title" id="checks-title">The checks</h2>
        <ol class="release-checks">
          ${check(!unfit, unfit || (release.target === "outer" ? "A piece of the Apocrypha, published in the core, marked Missionaria, and standing released to the middle shell." : "A piece of the Apocrypha, published in the core."))}
          ${check(true, html`Proposed ${raw(timeTag(release.proposed_at))}${release.proposed_by_name && html` by ${release.proposed_by_name}`}, as it is worded below.`)}
          ${check(
            everyone,
            html`The consent of everyone in the inner circle: ${tally(answers)}.
              <span class="releases__answers">
                ${answers.map(
                  (each) =>
                    html`<span class="releases__answer releases__answer--${each.answer || "none"}"
                      >${each.name}: ${each.answer === "consent" ? "consents" : each.answer === "object" ? "objects" : "has not answered"}</span
                    >`
                )}
              </span>`
          )}
          ${check(
            false,
            mentats.length > 0
              ? html`Or the leave of the Mentat (${mentats.map((each) => each.name).join(", ")}), which has not been given.`
              : html`Or the leave of the Mentat: none is named, so only everyone’s consent releases it.`
          )}
        </ol>
        <div class="releases__acts">
          ${mine && mine.answer !== "consent" && act("answer", "Consent", { name: "answer", value: "consent" })}
          ${mine && mine.answer !== "object" && act("answer", mine.answer === "consent" ? "Take back my consent, and object" : "Object", { name: "answer", value: "object", kind: "button button--small button--quiet" })}
          ${iAmMentat &&
          act("grant", "Release it, as the Mentat", {
            confirm: `Release this to ${targetName(release.target)} by your leave alone? It is read there at once.`,
          })}
          ${(release.proposed_by === user.id || iAmMentat) &&
          act("end", release.proposed_by === user.id ? "Withdraw the proposal" : "Refuse it", { kind: "link link--danger", confirm: "End this proposal? It is kept, as one that was not released." })}
        </div>
      </section>`}

      ${released &&
      mine &&
      html`<div class="releases__acts">
        ${act("end", "Take it back", {
          kind: "link link--danger",
          confirm: `Take this back from ${targetName(release.target)}? It is no longer read there${release.target === "middle" ? ", nor sent to the outer site" : ""}. To release it again it is proposed again.`,
        })}
      </div>`}

      <h2 class="section-title" id="wording">The wording</h2>
      <article class="post post--text releases__wording">
        ${release.title && html`<h3 class="post__title post__title--text">${release.title}</h3>`}
        <div class="prose" data-article>${raw(set)}</div>
      </article>
    `,
  });
}
