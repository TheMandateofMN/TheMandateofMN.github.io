/*
 * The pages of the outer site's draft (src/routes-outer.mjs): the draft
 * itself, block by block, with what is said of each; the list of its
 * versions; and one version, with what it changed.
 *
 * A block is shown as what it is, set much as the landing page sets it, and
 * in the characters it was typed in: nothing here curls a quotation mark
 * that the landing page would show straight. Everything that can be done to
 * the draft is a form, so that it works where no script runs; the page's
 * script (public/outer.js) adds dragging a block to where it belongs.
 */

import { blocksOf, BREAK, called, ESSAY, FOLD, HINTS, INTERLUDE, kindName, KINDS, MANNERS, MOST, OPENING, OPENING_KINDS, parts, shelves, silent } from "./outer-draft.mjs";
import { inlineHtml } from "./outer-page.mjs";
import { escapeHtml, timeTag } from "./render.mjs";
import { csrfField, html, may, notice, page, plural, raw } from "./views.mjs";

/* how long what is said of the draft can be */
export const MOST_SAID = 4000;

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "A former member";
const words = (text) => raw(inlineHtml(text));
const paragraphs = (body) => String(body).split(/\n{2,}/).map((each) => html`<p>${raw(escapeHtml(each).replace(/\n/g, "<br>"))}</p>`);
const rows = (list) => raw(list.map((row) => inlineHtml(row)).join("<br>"));

/** a block as it is read: set as the kind of thing it is */
export function shown(given, text) {
  // (a separation or a fold that an earlier forum kept as the page writes it is shown as what it is)
  const kind = silent({ kind: given, text }) || given;
  const taken = parts(kind, text);
  if (kind === "raw") return html`<pre class="outer-said outer-said--raw"><code>${taken}</code></pre>`;
  // a separation says nothing, nor does a fold: each is shown as a rule, with what it does
  if (kind === BREAK) return html`<p class="outer-said outer-said--break"><span>What follows is a scroll of its own</span></p>`;
  if (kind === FOLD) return html`<p class="outer-said outer-said--break outer-said--fold"><span>What follows on this scroll waits to be asked for</span></p>`;
  if (kind === "passage")
    return html`<div class="outer-said outer-said--passage">${taken.map((each) => html`<p ${each.turn && raw('class="outer-said__turn"')}>${words(each.text)}</p>`)}</div>`;
  if (kind === "lines") return html`<div class="outer-said outer-said--lines">${taken.map((group) => html`<p>${rows(group)}</p>`)}</div>`;
  if (kind === "refrain") return html`<p class="outer-said outer-said--refrain">${rows(taken)}</p>`;
  // a margin note is set aside, as the page sets it aside: small, or at the size of the text
  if (kind === "note")
    return html`<aside class="outer-said outer-said--note ${taken.full && "outer-said--full"}">${taken.groups.map((group) => html`<p>${rows(group)}</p>`)}</aside>`;
  if (kind === "quote")
    return html`<blockquote class="outer-said outer-said--quote">
      ${taken.paragraphs.map((each) => html`<p>${words(each)}</p>`)} ${taken.whose && html`<footer>— ${words(taken.whose)}</footer>`}
    </blockquote>`;
  if (kind === "tenet")
    return html`<div class="outer-said outer-said--tenet">
      <p class="outer-said__tenet">${taken.numeral && html`<span>${taken.numeral}</span> `}${words(taken.name)}</p>
      ${taken.charge.length > 0 && html`<p>${rows(taken.charge)}</p>`}
    </div>`;
  if (kind === "lexicon")
    return html`<dl class="outer-said outer-said--lexicon">
      ${taken.map((each) => html`<dt><dfn>${words(each.term)}</dfn> ${each.gloss && words(each.gloss)}</dt><dd>${words(each.meaning)}</dd>`)}
    </dl>`;
  return html`<p class="outer-said">${text}</p>`;
}

/* what a section is called at the head of it: its number and name, or that it is an interlude, which has no number */
const shelfHead = (shelf, unnamed = "") =>
  shelf.key === OPENING
    ? "Opening"
    : shelf.manner === INTERLUDE
      ? html`<span class="outer-shelf__manner">Interlude</span>${shelf.name && html` ${shelf.name}`}`
      : html`<span class="outer-shelf__numeral">${shelf.number}.</span> ${shelf.name || unnamed}${shelf.manner === ESSAY && html` <span class="outer-shelf__manner">Essay</span>`}`;

/* how a section is read, said under its name */
const MANNER_HINTS = {
  "": "Read a scroll at a time, after a scroll that is its title: each separation begins a new scroll, which stays until the reader scrolls on. Where a scroll has several blocks they are said one at a time: each fades in, stays and fades out before the next, and the last stays, when an arrow pops up to say it is time to scroll. Inside one block, a blank line is where the next thing appears beneath and both stay; under a term alone on its line, the lines pop up one at a time, and a block with two such terms is two sides, side by side. A margin note fades in beside the block it follows, and stays for as long as that block does; what comes after a fold waits until the reader presses for it.",
  [INTERLUDE]: "An interlude: it has no number and no heading, and is on a darker ground. Between two sections it is read a scroll at a time; next to an essay it is part of the page that scrolls as a page does; one that holds a refrain and nothing else is the closing screen, a scroll of its own. A name given to it is not shown; it is only how the interlude is told from another.",
  [ESSAY]: "An essay: it keeps its number and its heading, and is read as one page that scrolls as a page does, with no stops. It has no mark of its own in the page's contents. A separation ends one part of it: a lines block alone in its part has a window to itself, and several blocks in one part are said in one place, one at a time, the last staying, with the short paragraphs next to them close by.",
};

const kindSelect = (id, chosen, kinds = KINDS, name = "kind") => html`<select id="${id}" name="${name}">
  ${kinds.map(([key, label]) => html`<option value="${key}" ${key === chosen && raw("selected")}>${label}</option>`)}
</select>`;

const kindsFor = (shelfKey) => (shelfKey === OPENING ? KINDS.filter(([key]) => OPENING_KINDS.includes(key)) : KINDS);

/* how the words are typed: of the kind a box begins as, and folded under that of every kind it could be */
const everyHint = (kinds, chosen = kinds[0][0]) => html`<p class="hint">${HINTS[chosen]}</p>
  <details class="outer-hints">
    <summary>How the words of each kind are written</summary>
    <ul>
      ${kinds.map(([key, name]) => html`<li><strong>${name}.</strong> ${HINTS[key]}</li>`)}
      <li>In the words, *so* is emphasis, **so** is strong, and _so_ marks a term where it is first said what it means.</li>
    </ul>
  </details>`;

/* --------------------------------------------------- what is said of it */

const OUTCOME = { resolved: "Resolved", accepted: "Taken up", declined: "Turned down" };

/**
 * One thing said of the draft: who said it, by the first of their names; for a suggestion, the
 * words it proposes, set as they would be; and what can be done with it. Those who edit take a
 * suggestion up, which makes the change, or turn it down; whoever made a comment, or one who
 * edits, marks it resolved; whoever made it, or an admin, deletes it.
 */
function noteItem({ session, note, doc, edits }) {
  const mine = session.user.id === note.user_id;
  const about = note.block_key && blocksOf(doc).find((block) => block.key === note.block_key);
  const suggestion = note.kind === "suggestion";
  const adding = note.action === "add";
  // a suggestion to reword is of the kind the block is now; one to add says its own
  const kind = adding ? note.proposed_kind : (about?.kind ?? "passage");
  const stale = suggestion && !adding && about && about.text !== note.quoted;
  const settled = Boolean(note.settled_at);
  const act = (to, label, extra = "") => html`<form method="post" action="/outer/notes/${note.id}/settle">
    ${csrfField(session)}<input type="hidden" name="to" value="${to}" />${extra}
    <button class="link${to === "accepted" ? "" : " link--quiet"}" type="submit">${label}</button>
  </form>`;
  return html`<li class="outer-note${suggestion ? " outer-note--suggestion" : ""}${settled ? " outer-note--settled" : ""}" id="note-${note.id}">
    <p class="outer-note__who">
      <strong>${firstName(note.author_name)}</strong>
      ${suggestion ? (adding ? `suggests adding ${/^[aeiou]/i.test(kindName(kind)) ? "an" : "a"} ${kindName(kind).toLowerCase()} here` : "suggests other words") : ""}
      ${settled && html`<span class="outer-note__outcome">${OUTCOME[note.outcome] ?? "Dealt with"}${note.settled_version ? ` in version ${note.settled_version}` : ""}</span>`}
    </p>
    ${suggestion && html`<div class="outer-note__proposed" data-typed>${shown(kind, note.proposed)}</div>`}
    ${note.body && html`<div class="outer-note__words">${paragraphs(note.body)}</div>`}
    ${stale && !settled && html`<p class="hint">The block has been reworded since this was suggested. It then said: ${called({ kind: about.kind, text: note.quoted }, 120)}</p>`}
    ${note.block_key && !about && !doc.sections.some((each) => each.key === note.block_key) && note.block_key !== OPENING && note.quoted
      ? html`<p class="hint">Said of ${called({ kind: "passage", text: note.quoted }, 120)}, which is no longer in the draft.</p>`
      : ""}
    <div class="outer-note__acts">
      ${!settled && suggestion && edits && act("accepted", "Take up", about && !adding ? html`<input type="hidden" name="was" value="${about.text}" />` : "")}
      ${!settled && suggestion && edits && act("declined", "Turn down")}
      ${!settled && !suggestion && (mine || edits) && act("resolved", "Resolve")}
      ${settled && note.outcome !== "accepted" && (mine || edits) && act("open", "Reopen")}
      ${(mine || session.user.role === "admin") &&
      html`<form method="post" action="/outer/notes/${note.id}/remove">
        ${csrfField(session)}
        <button class="link link--quiet" type="submit" data-confirm="Delete this ${suggestion ? "suggestion" : "comment"}?">Delete</button>
      </form>`}
    </div>
  </li>`;
}

/** what is said of one thing: what is not yet dealt with, and folded under it what has been */
function notesOf({ session, notes, doc, edits }) {
  const open = notes.filter((note) => !note.settled_at);
  const done = notes.filter((note) => note.settled_at);
  return html`${open.length > 0 && html`<ol class="outer-notes">${open.map((note) => noteItem({ session, note, doc, edits }))}</ol>`}
  ${done.length > 0 &&
  html`<details class="outer-settled">
    <summary>${plural(done.length, "thing")} said here ${done.length === 1 ? "has" : "have"} been dealt with</summary>
    <ol class="outer-notes">${done.map((note) => noteItem({ session, note, doc, edits }))}</ol>
  </details>`}`;
}

const sayForm = (session, on, id) => html`<form class="outer-form" method="post" action="/outer/notes">
  ${csrfField(session)}<input type="hidden" name="on" value="${on}" /><input type="hidden" name="kind" value="comment" />
  <label class="visually-hidden" for="say-${id}">Comment</label>
  <textarea id="say-${id}" name="body" rows="2" maxlength="${MOST_SAID}" placeholder="Say something of this" required></textarea>
  <button class="button button--small" type="submit">Comment</button>
</form>`;

/* ------------------------------------------------------------- a block */

/**
 * One block of the draft: what it says, set as what it is; what is said of it; and under it what
 * can be done. Everyone can comment on it and suggest other words for it. Those who edit can
 * reword it or say it is another kind of thing, move it a place up or down (or drag it, by the
 * handle the page's script shows), take it out, and put a separation after it, so that what
 * follows it in its section is a scroll of its own, or a fold, so that what follows it on its
 * scroll waits to be pressed for. A separation is a block too, and so is a fold, which says
 * nothing: it is moved and taken out, and no words are suggested for it. `typed` is what was
 * typed for this block and could not be kept, to be shown again in the form it was typed in.
 */
function blockItem({ session, block, shelf, doc, notes, edits, typed }) {
  const name = called(block, 40);
  const mine = typed?.key === block.key ? typed : null;
  const apart = silent(block);
  const fixed = block.kind === "raw" || Boolean(apart);
  const tools = `tools-${block.key}`;
  // a separation goes after what says something, in a section, where what follows says something too; and so does a fold
  const next = shelf.blocks[shelf.blocks.indexOf(block) + 1];
  const separable = edits && !apart && shelf.key !== OPENING && next && !silent(next);
  return html`<li class="outer-block outer-block--${block.kind}" id="block-${block.key}" data-key="${block.key}" data-kind="${block.kind}">
    <div class="outer-block__row">
      ${edits && html`<button class="outer-block__grip" type="button" data-grip aria-label="Move ${name}: drag it, or use the arrow keys" hidden><span aria-hidden="true">⠿</span></button>`}
      <div class="outer-block__said" data-typed>${shown(block.kind, block.text)}</div>
      <span class="outer-block__kind">${kindName(apart || block.kind)}</span>
    </div>
    ${block.note && html`<p class="outer-block__source hint">In the page’s source: ${block.note}</p>`}
    ${notesOf({ session, notes, doc, edits })}
    <div class="outer-block__tools">
      <details class="outer-tool" name="${tools}" ${mine?.form === "say" && raw("open")}>
        <summary>Comment</summary>
        ${sayForm(session, block.key, block.key)}
      </details>
      ${!fixed &&
      html`<details class="outer-tool" name="${tools}" ${mine?.form === "suggest" && raw("open")}>
        <summary>Suggest words</summary>
        <form class="outer-form" method="post" action="/outer/notes">
          ${csrfField(session)}<input type="hidden" name="on" value="${block.key}" /><input type="hidden" name="kind" value="suggestion" />
          <input type="hidden" name="action" value="reword" />
          <label for="suggest-${block.key}">What it should say</label>
          <textarea id="suggest-${block.key}" name="proposed" rows="4" maxlength="${MOST.text}" data-typed required>${mine?.form === "suggest" ? mine.text : block.text}</textarea>
          <p class="hint">${HINTS[block.kind]}</p>
          <label for="suggest-why-${block.key}">Why (if you like)</label>
          <textarea class="outer-form__why" id="suggest-why-${block.key}" name="body" rows="1" maxlength="${MOST_SAID}">${mine?.form === "suggest" ? mine.why : ""}</textarea>
          <button class="button button--small" type="submit">Suggest</button>
        </form>
      </details>`}
      ${edits &&
      html`<details class="outer-tool" name="${tools}" ${mine?.form === "edit" && raw("open")}>
        <summary>Edit</summary>
        ${apart === BREAK
          ? html`<p class="hint">A separation: the landing page shows a section a scroll at a time, and what follows this, as far as the next separation, is a scroll of its own, which stays until the reader scrolls on. Move it to where one scroll should end, or take it out to join the two.</p>`
          : apart === FOLD
          ? html`<p class="hint">A fold: what follows this on its scroll is held back until the reader presses for it (a small arrow under what is shown), and stays open after. Scrolling does not open it. Move it to under what is to be seen first, or take it out.</p>`
          : fixed
          ? html`<p class="hint">This is kept as it is written on the landing page, which the draft has no kind for. It can be moved or taken out, and is reworded in the page itself.</p>`
          : html`<form class="outer-form" method="post" action="/outer/blocks/${block.key}/edit">
              ${csrfField(session)}<input type="hidden" name="was" value="${block.text}" />
              <label for="kind-${block.key}">Kind</label>
              ${kindSelect(`kind-${block.key}`, mine?.form === "edit" ? mine.kind : block.kind, kindsFor(shelf.key))}
              <label for="text-${block.key}">Words</label>
              <textarea id="text-${block.key}" name="text" rows="5" maxlength="${MOST.text}" data-typed required>${mine?.form === "edit" ? mine.text : block.text}</textarea>
              ${everyHint(kindsFor(shelf.key), block.kind)}
              <label for="why-${block.key}">Why (if you like; it is kept with the version)</label>
              <input id="why-${block.key}" name="why" maxlength="${MOST.summary}" value="${mine?.form === "edit" ? mine.why : ""}" autocomplete="off" />
              <button class="button button--small" type="submit">Save</button>
            </form>`}
        <div class="outer-tool__more">
          <form method="post" action="/outer/blocks/${block.key}/nudge">
            ${csrfField(session)}
            <button class="link link--quiet" type="submit" name="way" value="up">Move up</button>
            <button class="link link--quiet" type="submit" name="way" value="down">Move down</button>
          </form>
          ${separable &&
          html`<form method="post" action="/outer/blocks">
            ${csrfField(session)}<input type="hidden" name="section" value="${shelf.key}" /><input type="hidden" name="kind" value="${BREAK}" />
            <input type="hidden" name="after" value="${block.key}" />
            <button class="link link--quiet" type="submit" title="What follows this in its section becomes a scroll of its own">Separate after this</button>
          </form>`}
          ${separable &&
          html`<form method="post" action="/outer/blocks">
            ${csrfField(session)}<input type="hidden" name="section" value="${shelf.key}" /><input type="hidden" name="kind" value="${FOLD}" />
            <input type="hidden" name="after" value="${block.key}" />
            <button class="link link--quiet" type="submit" title="What follows this on its scroll is held back until the reader presses for it">Fold after this</button>
          </form>`}
          <form method="post" action="/outer/blocks/${block.key}/remove">
            ${csrfField(session)}
            <button class="link link--danger" type="submit" data-confirm="Take ${name} out of the draft? The versions before this one keep it.">Take out</button>
          </form>
        </div>
      </details>`}
    </div>
  </li>`;
}

/* ----------------------------------------------------------- a section */

/**
 * The opening or a section: its name, its blocks in order, what is said of it as a whole
 * (where a suggestion to add something to it is made), and for those who edit the way to add a
 * block to it, to name it, to move it and to take it out when it is empty.
 */
function shelfPart({ session, shelf, doc, about, edits, typed }) {
  const first = shelf.key === OPENING;
  const id = shelf.key;
  const mine = typed?.key === shelf.key ? typed : null;
  const kinds = kindsFor(shelf.key);
  // a block is added to the foot of it by those who edit, and suggested for it by anyone: the same form, sent to one place or the other
  const adding = ({ suggests, label, open }) => {
    const stem = suggests ? "propose" : "add";
    const names = suggests ? { kind: "proposed_kind", text: "proposed", why: "body" } : { kind: "kind", text: "text", why: "why" };
    return html`<details class="outer-tool" name="tools-${id}" ${open && raw("open")}>
      <summary>${label}</summary>
      <form class="outer-form" method="post" action="${suggests ? "/outer/notes" : "/outer/blocks"}">
        ${csrfField(session)}<input type="hidden" name="${suggests ? "on" : "section"}" value="${shelf.key}" />
        ${suggests && html`<input type="hidden" name="kind" value="suggestion" /><input type="hidden" name="action" value="add" />`}
        <label for="${stem}-kind-${id}">Kind</label>
        ${kindSelect(`${stem}-kind-${id}`, open ? mine.kind : kinds[0][0], kinds, names.kind)}
        <label for="${stem}-text-${id}">Words</label>
        <textarea id="${stem}-text-${id}" name="${names.text}" rows="4" maxlength="${MOST.text}" data-typed required>${open ? mine.text : ""}</textarea>
        ${everyHint(kinds)}
        <label for="${stem}-why-${id}">Why (if you like)</label>
        <input id="${stem}-why-${id}" name="${names.why}" maxlength="${MOST.summary}" value="${open ? mine.why : ""}" autocomplete="off" />
        <button class="button button--small" type="submit">${suggests ? "Suggest" : "Add"}</button>
      </form>
    </details>`;
  };
  return html`<section class="outer-shelf" id="shelf-${id}" data-shelf="${shelf.key}">
    <header class="outer-shelf__head">
      <h2 class="outer-shelf__name">${shelfHead(shelf, html`<span class="outer-shelf__unnamed">No name</span>`)}</h2>
      ${first
        ? html`<p class="hint">The scroll under the first page, alone in the window: a line, or a quotation and the line that answers it. A quotation of several paragraphs is set as voices answering one another.</p>`
        : html`<p class="hint">${MANNER_HINTS[shelf.manner] ?? MANNER_HINTS[""]}</p>`}
    </header>
    <ol class="outer-blocks" data-blocks>
      ${shelf.blocks.map((block) => blockItem({ session, block, shelf, doc, notes: about.get(block.key) ?? [], edits, typed }))}
    </ol>
    ${shelf.blocks.length === 0 && html`<p class="hint outer-shelf__empty">Nothing is in it yet.</p>`}
    ${notesOf({ session, notes: about.get(shelf.key) ?? [], doc, edits })}
    <div class="outer-block__tools outer-shelf__tools">
      ${edits && adding({ suggests: false, label: "Add a block", open: mine?.form === "add" })}
      ${adding({ suggests: true, label: edits ? "Suggest a block" : "Suggest something to add here", open: mine?.form === "propose" })}
      <details class="outer-tool" name="tools-${id}">
        <summary>Comment on ${first ? "the opening" : "this section"}</summary>
        ${sayForm(session, shelf.key, id)}
      </details>
      ${edits &&
      !first &&
      html`<details class="outer-tool" name="tools-${id}" ${mine?.form === "section" && raw("open")}>
        <summary>Section</summary>
        <form class="outer-form" method="post" action="/outer/sections/${shelf.key}/edit">
          ${csrfField(session)}
          <label for="name-${id}">Name (it may have none)</label>
          <input id="name-${id}" name="name" maxlength="${MOST.name}" value="${mine?.form === "section" ? mine.text : shelf.name}" autocomplete="off" />
          <label for="manner-${id}">Read as</label>
          <select id="manner-${id}" name="manner">
            ${MANNERS.map(([key, label]) => html`<option value="${key}" ${key === (mine?.form === "section" && mine.manner !== undefined ? mine.manner : shelf.manner) && raw("selected")}>${label}</option>`)}
          </select>
          <p class="hint">A section has a number and is read a scroll at a time. An interlude has neither number nor heading. An essay keeps both and is read as one page, outside the page's contents.</p>
          <button class="button button--small" type="submit">Save</button>
        </form>
        <div class="outer-tool__more">
          <form method="post" action="/outer/sections/${shelf.key}/nudge">
            ${csrfField(session)}
            <button class="link link--quiet" type="submit" name="way" value="up">Move section up</button>
            <button class="link link--quiet" type="submit" name="way" value="down">Move section down</button>
          </form>
          ${shelf.blocks.length === 0 &&
          html`<form method="post" action="/outer/sections/${shelf.key}/remove">
            ${csrfField(session)}
            <button class="link link--danger" type="submit">Take out this section</button>
          </form>`}
        </div>
      </details>`}
    </div>
  </section>`;
}

/* ------------------------------------------------------------ the page */

const stamp = (version) =>
  html`Version ${version.n}, saved ${raw(timeTag(version.created_at))} by ${version.made_by || firstName(version.author_name)}`;

const outerPageOf = ({ session, title = "Outer Site", current = "outer", main }) => page({ title, session, current, width: "wide", scripts: ["outer"], main });

/**
 * The draft as it stands. `latest` is its latest version (with the document as `doc`), or
 * nothing before the landing page has been brought in; `notes` everything said of it;
 * `published` the version said to be what the landing page shows. `said` is something to be told
 * that went well, `error` something that did not, and `typed` what was typed and could not be kept.
 */
export function outerPage({ session, latest, notes = [], published = null, error = "", said = "", typed = null }) {
  const edits = may(session, "edit");
  if (!latest)
    return outerPageOf({
      session,
      main: html`<h1 class="page-title">Outer Site</h1>
        ${notice(error)}
        <p class="lede">
          This is where the landing page is drafted: its words put in order and reworded, and what anyone has to say of them said beside them. Nothing has
          been drafted yet.
        </p>
        ${edits
          ? html`<form method="post" action="/outer/take">
              ${csrfField(session)}
              <p class="hint">Begin from the landing page as it stands. It is read, and kept here as the first version of the draft.</p>
              <button class="button" type="submit">Bring in the landing page</button>
            </form>`
          : html`<p class="hint">Those who edit begin it, from the landing page as it stands.</p>`}`,
    });
  const doc = latest.doc;
  const about = new Map();
  for (const note of notes) (about.get(note.block_key) ?? about.set(note.block_key, []).get(note.block_key)).push(note);
  const here = new Set([OPENING, ...doc.sections.map((each) => each.key), ...blocksOf(doc).map((each) => each.key)]);
  // what was said of something that has since gone from the draft is kept with what is said of the whole
  const whole = notes.filter((note) => note.block_key === null || !here.has(note.block_key));
  const open = notes.filter((note) => !note.settled_at).length;
  return outerPageOf({
    session,
    main: html`<h1 class="page-title">Outer Site</h1>
      <p class="lede">
        The landing page as it is drafted here. Anyone can comment on a part of it or suggest other words; those who edit put it in order and word it.
        Nothing here reaches gesserit.org by itself.
      </p>
      <p class="outer-state">
        ${stamp(latest)}.
        ${published
          ? published.n === latest.n
            ? "It is what the landing page shows."
            : html`The landing page shows <a href="/outer/v/${published.n}">version ${published.n}</a>.`
          : ""}
        ${open > 0 && html`${plural(open, "comment or suggestion", "comments and suggestions")} not yet dealt with.`}
        <a href="/outer/history">Versions</a> · <a href="/outer/brief.md">As a brief</a> · <a href="/outer/draft.json">As data</a>
      </p>
      ${notice(error)} ${notice(said, "ok")}
      <div class="outer" data-outer ${edits && raw("data-edits")}>
        ${shelves(doc).map((shelf) => shelfPart({ session, shelf, doc, about, edits, typed }))}
        ${edits &&
        html`<form class="outer-form outer-form--section" method="post" action="/outer/sections">
          ${csrfField(session)}
          <label for="new-section">A new section, after the last: its name (it may have none)</label>
          <input id="new-section" name="name" maxlength="${MOST.name}" autocomplete="off" />
          <button class="button button--small button--quiet" type="submit">Add a section</button>
        </form>`}
        <section class="outer-shelf outer-shelf--whole" id="shelf-whole">
          <header class="outer-shelf__head"><h2 class="outer-shelf__name">Of the whole</h2></header>
          ${notesOf({ session, notes: whole, doc, edits })}
          ${sayForm(session, "", "whole")}
        </section>
        ${edits &&
        html`<form class="outer-retake" method="post" action="/outer/take">
          ${csrfField(session)}
          <p class="hint">
            If the landing page has been changed by hand since, it can be brought in again: what it says becomes the next version, and every version before
            is kept.
          </p>
          <button class="link link--quiet" type="submit" data-confirm="Bring in the landing page as it stands now? What it says becomes the next version of the draft.">
            Bring in the landing page again
          </button>
        </form>
        <details class="outer-revise" id="revise"${typed?.form === "revise" ? raw(" open") : ""}>
          <summary class="link link--quiet">Bring in a revision written elsewhere</summary>
          <form class="outer-form" method="post" action="/outer/revise">
            ${csrfField(session)}
            <p class="hint">
              The draft can be revised outside the forum, by a person or a program: take it <a href="/outer/draft.json">as data</a> (with
              <a href="/outer/brief.md">the brief</a>, which says how it is written), change its <code>doc</code>, and paste the whole back here. It is kept
              as the next version. A block that keeps its key is the same block, with what was said of it; one with no key is new.
            </p>
            <label for="revise-doc">The revised data</label>
            <textarea id="revise-doc" name="doc" rows="8" spellcheck="false" data-typed required>${typed?.form === "revise" ? typed.text : ""}</textarea>
            <label for="revise-summary">What the revision did, in a sentence</label>
            <input id="revise-summary" name="summary" maxlength="${MOST.summary}" autocomplete="off" value="${typed?.form === "revise" ? typed.why : ""}" />
            <label class="outer-check"><input type="checkbox" name="over" value="1" /> Keep it even if the draft has changed since it was taken</label>
            <button class="button button--small" type="submit">Keep as the next version</button>
          </form>
        </details>`}
      </div>`,
  });
}

/** every version there has been, newest first: what each changed, who made it and when */
export function outerHistoryPage({ session, versions, published, suggested = new Map() }) {
  return outerPageOf({
    session,
    title: "Versions of the outer site",
    current: "outer-versions",
    main: html`<h1 class="page-title">Versions</h1>
      <p class="lede">Every change to the draft of the outer site is kept as a version, whole. <a href="/outer">Back to the draft</a></p>
      <ol class="outer-versions" reversed>
        ${versions.map(
          (each) =>
            html`<li class="outer-version" value="${each.n}">
              <a href="/outer/v/${each.n}">${each.summary}</a>
              <span class="hint"
                >${raw(timeTag(each.created_at))}, ${each.made_by || firstName(each.author_name)}${suggested.has(each.n) ? `, as ${suggested.get(each.n)} suggested` : ""}${published?.n ===
                each.n
                  ? ". The landing page shows this version"
                  : ""}</span
              >
            </li>`
        )}
      </ol>`,
  });
}

/**
 * One version: what it changed from the one before, and the draft as it then stood. Those who
 * edit can go back to it, which makes a new version that says what it said, and can say that it
 * is the one the landing page shows.
 */
export function outerVersionPage({ session, version, latest, published, changed, suggested = new Map(), error = "" }) {
  const edits = may(session, "edit");
  return outerPageOf({
    session,
    title: `Version ${version.n} of the outer site`,
    current: "outer-versions",
    main: html`<h1 class="page-title">Version ${version.n}</h1>
      <p class="lede">${version.summary}${suggested.has(version.n) ? ` It was ${suggested.get(version.n)}’s suggestion.` : ""}</p>
      <p class="outer-state">
        ${stamp(version)}.
        ${published?.n === version.n ? "It is what the landing page shows." : ""} ${version.n === latest.n ? "It is the draft as it stands." : ""}
        <a href="/outer/history">Versions</a> · <a href="/outer">The draft</a>
        ${version.n > 1 && html` · <a href="/outer/v/${version.n - 1}">Version ${version.n - 1}</a>`}
        ${version.n < latest.n && html` · <a href="/outer/v/${version.n + 1}">Version ${version.n + 1}</a>`}
      </p>
      ${notice(error)}
      ${edits &&
      html`<div class="outer-version__acts">
        ${version.n !== latest.n &&
        html`<form method="post" action="/outer/v/${version.n}/restore">
          ${csrfField(session)}
          <button class="button button--small button--quiet" type="submit" data-confirm="Go back to version ${version.n}? It becomes the next version; those after it are kept.">
            Go back to this version
          </button>
        </form>`}
        ${published?.n !== version.n &&
        html`<form method="post" action="/outer/v/${version.n}/publish">
          ${csrfField(session)}
          <button class="button button--small button--quiet" type="submit">The landing page shows this version</button>
        </form>`}
      </div>`}
      ${changed &&
      html`<section class="outer-changes">
        <h2 class="section-title">What it changed from version ${version.n - 1}</h2>
        ${changed.length === 0
          ? html`<p class="hint">Nothing in what it says.</p>`
          : html`<ul>
              ${changed.map(
                (each) =>
                  html`<li>
                    ${each.says}
                    ${each.type === "reworded" &&
                    html`<div class="outer-change" data-typed>
                      <div class="outer-change__was">${shown(kindAt(version.doc, each.key), each.was)}</div>
                      <div class="outer-change__now">${shown(kindAt(version.doc, each.key), each.now)}</div>
                    </div>`}
                  </li>`
              )}
            </ul>`}
      </section>`}
      <div class="outer outer--read">
        ${shelves(version.doc).map(
          (shelf) =>
            html`<section class="outer-shelf">
              <header class="outer-shelf__head">
                <h2 class="outer-shelf__name">
                  ${shelfHead(shelf)}
                </h2>
              </header>
              <ol class="outer-blocks">
                ${shelf.blocks.map(
                  (block) =>
                    html`<li class="outer-block outer-block--${block.kind}">
                      <div class="outer-block__row">
                        <div class="outer-block__said" data-typed>${shown(block.kind, block.text)}</div>
                        <span class="outer-block__kind">${kindName(silent(block) || block.kind)}</span>
                      </div>
                    </li>`
                )}
              </ol>
            </section>`
        )}
      </div>`,
  });
}

const kindAt = (doc, key) => blocksOf(doc).find((block) => block.key === key)?.kind ?? "passage";
