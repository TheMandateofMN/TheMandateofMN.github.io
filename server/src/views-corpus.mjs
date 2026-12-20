/*
 * The corpus: one page, read from the top down. First the claims, which are
 * the bullets of the Claims piece's own text; under them the foundations,
 * drawn on a sheet set out as an old survey map is (see map.mjs); and under
 * those the apocrypha, listed. Those who keep the forum can turn the page
 * into the place it is kept from (Editor Mode). And the form a work made
 * elsewhere is added to the foundations or changed with.
 */

import { BOOK, CAPS_SIZE, LIGHTBOX } from "./graph.mjs";
import { book, contours, region } from "./map.mjs";
import { config } from "./config.mjs";
import { MOST_PAPER_NAME, paperFor } from "./papers.mjs";
import { annotationOf, asset, csrfField, curationChecks, curationOf, editorField, html, isAdmin, notice, openingOf, page, raw } from "./views.mjs";
import { authorsOf, MEDIA, moreLinksOf } from "./works.mjs";

/* drawn from the back forward, so the lines that say most lie on top */
const EDGE_ORDER = ["descent", "address", "note", "wrote", "link", "commentary"];

/** the address of a view of the corpus: around a node or not, with the members or without, marked or not */
function corpusHref({ around = null, reach = "1", people = false, marked = false }) {
  const query = new URLSearchParams();
  if (around) query.set("around", around);
  if (around && reach !== "1") query.set("reach", reach);
  if (around && people) query.set("show", "people");
  if (marked) query.set("mark", "show-tell");
  const asked = query.toString();
  return asked ? `/corpus?${asked}` : "/corpus";
}

const REACH_WORDS = [
  ["1", "what it touches"],
  ["2", "two steps out"],
  ["3", "three steps"],
  ["all", "everything connected"],
];

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * The words a piece is drawn as: its title, on as many lines as it was
 * broken into, and about it whatever else is said there. Before the title of
 * a piece that shows and tells, when that is being marked, a small raised ✧;
 * before the title of a founding text that has a place in the order they are
 * read in, that place as a Roman numeral; under a work's, on a line of its own, the type of thing it is; and last,
 * on that line, where the work has notes, the word that says so with the
 * sign that they open. The letter set after a title in Editorial is not
 * drawn: it is for those who keep the corpus. All are parts of the one
 * text, each line of it centred on the piece's place.
 */
function words(each, marked) {
  const raise = round1(each.size * 0.34);
  const small = round1(each.size * 0.7);
  const under = round1(each.size * 0.74);
  // a book's title is set in spaced capitals, a little smaller than the letters would be
  const caps = each.caps && round1(each.size * CAPS_SIZE);
  const parts = [
    marked && each.showTell && { text: "✧", name: "star", raised: true, size: small },
    // where a founding text stands in the order they are read in: a numeral and a stop, with a space that is never broken at before the title
    each.numeral && { text: `${each.numeral}.\u00a0`, name: "numeral", size: caps },
    // (spaced capitals stand a little further from it, as they do from each other)
    ...each.lines.map((text, i) => ({ text, name: caps ? "title node__title--caps" : "title", under: i > 0, size: caps, ...(i === 0 && each.numeral && caps && { gap: 3 }) })),
    // the type of thing a work is, kept under its title, small and faint
    each.extent && { text: each.extent, name: "extent", size: under, under: true },
    // and that it has notes, which open when it is chosen: after its type, or where it has none, in that place
    each.annotation && { text: "Notes ▾", name: "fold", size: under, ...(each.extent ? { gap: 7 } : { under: true }) },
  ].filter(Boolean);
  let lifted = false;
  return parts.map((part) => {
    // a part is raised or let down by as much as the one before it was not; one that is under begins a line
    const up = Boolean(part.raised);
    const dy = round1((up === lifted ? 0 : up ? -raise : raise) + (part.under ? each.lead : 0));
    lifted = up;
    return html`<tspan class="node__${part.name}" ${part.under && raw('x="0"')} ${dy !== 0 && raw(`dy="${dy}"`)} ${part.gap && raw(`dx="${part.gap}"`)} ${part.size &&
      raw(`font-size="${part.size}"`)}>${part.text}</tspan>`;
  });
}

/* how a piece is coloured: one of the foundations in one of their teals, one of the apocrypha in green */
const coloured = (each) =>
  each.kind === "person"
    ? ""
    : each.layer === "foundations"
      ? ` node--found node--found-${each.shade}`
      : ` node--leaf${each.tone && ` node--${each.tone}`}`;

/*
 * What a title is lit or filled with that a stylesheet cannot give it by name: the glow behind
 * one of the foundations, and the run from teal into green of a piece grafted onto an earlier
 * author's work. Both are drawn once in the sheet and pointed at from here.
 */
const lit = (each) =>
  each.layer === "foundations" ? raw('filter="url(#glow)"') : each.tone === "graft" ? raw('fill="url(#graft)"') : "";

/* the star on the upper edge of the lit frame about a founding text (LIGHTBOX, which is measured where the titles are set out): eight points, the four that stand upright and level long, the four between them short */
const LODESTAR = (() => {
  const points = [];
  for (let k = 0; k < 16; k++) {
    const far = k % 2 ? 2.2 : k % 4 === 0 ? LIGHTBOX.star : 4.6;
    const turn = (k * Math.PI) / 8 - Math.PI / 2;
    points.push(`${round1(Math.cos(turn) * far)} ${round1(Math.sin(turn) * far)}`);
  }
  return `M${points.join("L")}Z`;
})();

/**
 * What a piece is drawn as, inside the link that it is: its title. Behind it is a plate, which is
 * what is pointed at and pressed: in a part of the corpus it is of the page's own paper, and the
 * lines end at it; in the whole of it, it is not seen. `marked` says the pieces that show and
 * tell are being marked out. The page the corpus is kept from asks for this again, of one title
 * at a time, while that title is being shaped and when what it says was changed.
 */
export const drawnAs = (each, marked = false) =>
  html`<rect class="node__plate" x="${-each.hw}" y="${-each.up}" width="${2 * each.hw}" height="${round1(each.up + each.down)}" rx="${round1(Math.min(11, (each.up + each.down) / 2))}" />
      ${/* a whole book has a small open book over its title, drawn in line in the title's own colour, in the room kept for it there */ ""}
      ${each.book && html`<path class="node__book" transform="translate(0 ${round1(-each.up + BOOK.room / 2 + 1.5)})" d="${book(BOOK.width)}" />`}
      ${/* (or, where whole books are drawn as they once were, it is a territory: a soft, uneven border about its title, faintly filled) */ ""}
      ${each.territory && html`<path class="node__region" d="${region(each)}" />`}
      ${/* one of the founding texts stands in a lit frame, a little larger than its title, with a star set on the middle of the frame's upper edge */ ""}
      ${each.foundational &&
      html`<rect class="node__lightbox" x="${round1(-each.hw - LIGHTBOX.beside)}" y="${round1(-each.up - LIGHTBOX.above)}" width="${round1(2 * each.hw + 2 * LIGHTBOX.beside)}" height="${round1(each.up + each.down + 2 * LIGHTBOX.above)}" rx="${LIGHTBOX.round}" />
        <path class="node__lodestar" transform="translate(0 ${round1(-each.up - LIGHTBOX.above)})" d="${LODESTAR}" />`}
      ${/* the essay at the centre, while it waits for its title, is marked out with a dashed line as a place yet to be surveyed */ ""}
      ${each.placeholder &&
      html`<rect class="node__cartouche" x="${round1(-each.hw - 10)}" y="${round1(-each.up - 5)}" width="${round1(2 * each.hw + 20)}" height="${round1(each.up + each.down + 10)}" rx="${round1((each.up + each.down + 10) / 2)}" />`}
      <text y="${round1(each.first + each.size * 0.32)}" text-anchor="middle" font-size="${each.size}" ${lit(each)}>${words(each, marked)}</text>`;

/* the land the foundations lie on: as much of it as any window shows, with the middle of it in the middle */
const LAND = { width: 2800, height: 1900 };

/* the two sections that are added to: what each is called, what is said where it has nothing in it yet, and how it is added to */
const SECTIONS = {
  foundations: { name: "Foundations", none: "Nothing has been added to the foundations yet.", add: { href: "/submit", label: "Add Foundation" } },
  apocrypha: { name: "Apocrypha", none: "Nothing has been written yet.", add: { href: "/write", label: "New Piece" } },
};

/**
 * What a node says of itself in Editor Mode, as the form its panel is: its
 * title, what type of thing it is, whether it is published, and its notes.
 * It is saved where it stands (public/corpus.js), and without the script by
 * the button, which comes back to the corpus. `each` is a work as it is
 * drawn: its `medium` is its type as it is kept, its `annotation` its notes
 * as they were typed.
 */
export const nodeForm = ({ session, each }) => {
  const id = each.id.slice(1);
  // a work that was called something there is no longer a word for keeps the word until it is given another
  const types = MEDIA.includes(each.medium) || !each.medium ? MEDIA : [...MEDIA, each.medium];
  return html`<form class="graph__edit" method="post" action="/corpus/node" data-node-form>
    ${csrfField(session)}
    <input type="hidden" name="id" value="${id}" />
    <label for="node-title-${id}">Title</label>
    <input id="node-title-${id}" name="title" value="${each.name}" maxlength="200" autocomplete="off" required />
    <label for="node-type-${id}">Type</label>
    <select id="node-type-${id}" name="medium">
      <option value="" ${!each.medium && raw("selected")}>None</option>
      ${types.map((medium) => html`<option value="${medium}" ${medium === each.medium && raw("selected")}>${medium}</option>`)}
    </select>
    <input type="hidden" name="published" value="0" />
    <label class="check graph__edit-check"><input type="checkbox" name="published" value="1" ${!each.draft && raw("checked")} /> <span>Published</span></label>
    <label for="node-notes-${id}">Notes</label>
    <textarea id="node-notes-${id}" name="body" rows="4" maxlength="20000">${each.annotation}</textarea>
    <p class="graph__edit-said" role="status" data-node-said></p>
    <p class="graph__card-links">
      <a href="/p/${id}/edit" title="Its author, links and PDF are on its own form">More</a>
      <button class="link link--quiet" type="button" data-node-close hidden>Close</button>
      <button class="button button--small" type="submit">Save</button>
    </p>
  </form>`;
};

/** the claims as a list, one set under another where the text sets it so: plain words, which lead nowhere and open nothing */
function claimList(items) {
  const top = [];
  const open = [{ depth: -1, under: top }];
  for (const item of items) {
    while (open.at(-1).depth >= item.depth) open.pop();
    const claim = { ...item, under: [] };
    open.at(-1).under.push(claim);
    open.push(claim);
  }
  const list = (claims, name) =>
    html`<ul class="${name}">
      ${claims.map((claim) => html`<li>${claim.text}${claim.under.length > 0 && list(claim.under, "claims__under")}</li>`)}
    </ul>`;
  return list(top, "claims");
}

/**
 * The corpus. The whole of it is one page of three sections, each under
 * its name. First the claims: `claims` is { id, published, items, sources,
 * base, borrowed }, the bullets of the Claims piece's text as plain words
 * (`items`, each { depth, text }), with the way to the whole of that text
 * under them. Then the foundations, drawn on a sheet: `sheets` are what is
 * drawn, each { key, graph }, and a title that is chosen says what it is in
 * a panel, with the way to read it. Then the apocrypha, `feed`, which are
 * not drawn but listed in the order their keeper has put them in: each is
 * its title, which leads to it, and under that the opening of its text, cut
 * short at the end of one line. Nothing that is not published is here, nor
 * the letter set after a title in Editorial. Behind the drawing is the
 * figure the corpus is kept by, who is part of the page and not of the
 * drawing: she is the size she is however the drawing is zoomed.
 *
 * With `editing`, the page is in Editor Mode, which is for the admins and
 * is turned on and off at the head of the page: nobody else is shown that
 * it can be. The claims are then typed over where they stand (`sources`,
 * each run of bullets as it is written in the text, and `borrowed`, that
 * they are what was once kept in a box of their own and are not in the
 * text yet); the titles of the foundations are dragged to where they belong
 * and each given its shape, which is kept when it is saved and not before;
 * a title that is chosen opens the panel as a form, with its title, its
 * type, whether it is published and its notes, and the works that are not
 * published are drawn among the rest, faintly; and each of the two sections
 * that are added to has the way to add to it. `saved` says the layout was
 * just kept.
 *
 * With `focus` ({ id, reach, of }) it is the part of the corpus around one
 * node instead, on one sheet under the same title. `marked` says that the
 * pieces which both show and tell are marked out, and the rest let fall
 * back; `missing` that a node was asked for which the corpus does not have;
 * and `lit` ({ name, ids }) that the pieces one member wrote are lit up,
 * the corpus otherwise as it is.
 */
export function corpusPage({
  session,
  sheets,
  claims = null,
  feed = null,
  counts,
  people,
  marked = false,
  focus = null,
  missing = false,
  editing = false,
  saved = false,
  lit: glowing = null,
}) {
  // Editor Mode is the admins', and nobody else is shown that there is such a thing
  const keeps = isAdmin(session);
  // a line is thin and a little bowed, with a blot of ink where it ends at each title
  const line = (edge) =>
    html`<g class="edge edge--${edge.kind}" data-from="${edge.from}" data-to="${edge.to}">
      <path d="M${edge.x1} ${edge.y1}Q${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}" />
      <circle cx="${edge.x1}" cy="${edge.y1}" r="1.9" /><circle cx="${edge.x2}" cy="${edge.y2}" r="1.9" />
    </g>`;
  const node = (each) => {
    const person = each.kind === "person";
    const open = html`<a
      class="node node--${each.kind}${coloured(each)}${focus?.id === each.id && " is-centre"}${marked && each.showTell && " is-marked"}${glowing?.ids.has(each.id) &&
      " is-lit"}${each.draft && " is-draft"}"
      href="${each.href}"
      data-id="${each.id}"
      data-name="${each.name}"
      ${each.kind === "work" && html`data-by="${each.by}"`}
      ${each.main && raw("data-main")}
      ${editing && each.wrap && raw(`data-wrap="${each.wrap}"`)}
      ${editing && each.home && raw(`data-home="${each.home.x} ${each.home.y}"`)}
      transform="translate(${each.x} ${each.y})"
      aria-label="${each.detail}"
    >
      <title>${each.detail}</title>`;
    if (person)
      return html`${open}
        <rect class="node__mark" x="-5" y="-5" width="10" height="10" transform="rotate(45)" />
        <text y="19" text-anchor="middle">${each.text}</text>
      </a>`;
    // a piece is its title, and the plate behind it
    return html`${open}
      ${drawnAs(each, marked)}
    </a>`;
  };
  // what the panel of a title holds besides its name, kept out of sight with the drawing until the title is chosen:
  // a work's notes, folded under their name; or in Editor Mode, the form the work is changed with where it stands
  const opens = (each) =>
    editing
      ? each.kind === "work" && html`<template data-graph-edit="${each.id}">${nodeForm({ session, each })}</template>`
      : each.annotation &&
        html`<template data-graph-note="${each.id}">
          <details class="fold annotation">
            <summary>Notes</summary>
            <div class="prose annotation__text">${annotationOf(each.annotation)}</div>
          </details>
        </template>`;
  const view = (shown, href, label) =>
    shown ? html`<strong>${label}</strong>` : html`<a href="${href}">${label}</a>`;
  const centre = focus && sheets[0].graph.nodes.find((each) => each.id === focus.id);
  const around = focus?.id ?? null;
  // the whole corpus is what is set out in sections
  const whole = !around;
  // with nothing published there is nothing to set out
  const empty = whole ? counts.posts + counts.commentaries + counts.works === 0 && !editing : sheets[0].graph.nodes.length === 0;
  // the pieces that both show and tell can still be marked out by the address that asks for it; nothing on the page offers it
  // any longer, and where it was asked for the page says so, with the way back
  const marking =
    marked &&
    !editing &&
    html`<strong>✧ Show and Tell</strong> ·
      <a href="${corpusHref({ around, reach: focus?.reach, people })}">Show all alike</a>`;

  /**
   * What lies over the bottom right of a drawing: the panel of whatever has been chosen, and in Editor Mode, under
   * that, the keeping of where the titles stand. The drawing is zoomed by pinching it, or by scrolling with Ctrl or ⌘
   * held, and moved by dragging: there are no buttons for either.
   */
  const corner = html`<div class="graph__corner">
    <div class="graph__card${editing && " graph__card--edit"}" data-graph-card aria-live="polite" hidden></div>
    ${editing &&
    html`<div class="graph__foot">
      <div class="graph__arrange">
        <form method="post" action="/corpus/arrange" data-arrange-form>
          ${csrfField(session)}
          <input type="hidden" name="places" value="" />
          <input type="hidden" name="shapes" value="" />
          <button class="button button--small" type="submit" title="Keep where the titles stand: the corpus everyone reads is as it was until then">Save</button>
        </form>
        ${/* not the same as saving: this forgets every place and shape that has ever been saved, and is asked about first */ ""}
        <form method="post" action="/corpus/arrange">
          ${csrfField(session)}
          <input type="hidden" name="reset" value="1" />
          <button
            class="link link--quiet"
            type="submit"
            title="Forget every saved place and shape, and let the titles stand where they would by themselves"
            data-confirm="Let every title go back to where it would stand by itself? Where you have set them, and the shapes you gave them, are forgotten."
          >
            Reset all
          </button>
        </form>
      </div>
    </div>`}
  </div>`;

  const ring = (d, i) => html`<path ${i % 4 === 3 && raw('class="is-index"')} d="${d}" />`;

  /** one drawing: a sheet, with what lies over its corner; of the whole corpus, with the figure and the lie of the land behind it */
  const drawing = ({ key, graph }) => {
    // while the titles are being dragged the lines between them would be left behind, and are not drawn
    const edges = editing ? [] : [...graph.edges].sort((a, b) => EDGE_ORDER.indexOf(a.kind) - EDGE_ORDER.indexOf(b.kind));
    // what the contours close about: the middle of the sheet
    const middle = graph.origin ?? { x: graph.width / 2, y: graph.height / 2 };
    return html`<div class="graph-frame">
      ${/* behind the foundations, the lie of the land, which closes about the middle; and there, cut out of her white ground and let fall back, the figure the corpus is kept by */ ""}
      ${whole &&
      html`<div class="corpus__land" aria-hidden="true">
          <svg class="corpus__contours graph__contours" viewBox="0 0 ${LAND.width} ${LAND.height}" width="${LAND.width}" height="${LAND.height}" focusable="false">
            ${contours({ ...LAND, cx: LAND.width / 2, cy: LAND.height / 2 }).map(ring)}
          </svg>
        </div>
        <img class="corpus__figure" src="${asset("figure.webp")}" alt="" width="560" height="1015" aria-hidden="true" data-corpus-figure />`}
      <div
        class="graph${marked && " graph--marked"}${whole && " graph--whole"}${glowing && " graph--lit"}"
        data-graph
        ${key && raw(`data-layer="${key}"`)}
        ${editing && raw("data-arrange")}
        ${graph.origin && raw(`data-origin="${graph.origin.x} ${graph.origin.y}"`)}
        style="--grain:url(${asset("grain.png")})"
      >
        <svg
          class="graph__sheet"
          viewBox="0 0 ${graph.width} ${graph.height}"
          role="group"
          aria-label="A drawing of ${centre ? `what surrounds ${centre.label}` : key ? `the ${key}` : "the corpus"}"
        >
          ${/* around one piece the lie of the land is part of the sheet: contour lines, faint, closing about the middle; every fourth is drawn a little firmer, as on a survey */ ""}
          ${!whole &&
          html`<g class="graph__contours" aria-hidden="true">
            ${contours({ width: graph.width, height: graph.height, cx: middle.x, cy: middle.y }).map(ring)}
          </g>`}
          <g>
            ${edges.map(line)}
          </g>
          <g>
            ${graph.nodes.map(node)}
          </g>
        </svg>
      </div>
      ${corner} ${graph.nodes.map(opens)}
    </div>`;
  };

  /** the name of a section, as every section's is set, with the way to add to it at the other end of its line in Editor Mode */
  const sectionHead = (key, name, { add = null, none = "" } = {}) =>
    html`<div class="corpus__section-head">
      <div class="corpus__layer">
        <h2 class="corpus__layer-name" id="${key}-title">${name}</h2>
        ${none && html`<p class="corpus__none">${none}</p>`}
      </div>
      ${editing && add && html`<p class="page-head__acts"><a class="button button--small" href="${add.href}">${add.label}</a></p>`}
    </div>`;

  /**
   * The claims: a list of plain words, and the way to the text they are the bullets of; in Editor Mode, the bullets themselves, typed
   * over where they stand. (They are where a link to the Claims piece's place on the corpus leads: it is neither drawn nor listed.)
   */
  const claimed = (said) => {
    const text = html`<a href="/p/${said.id}">Read the full text</a>`;
    return html`<section class="corpus__section corpus__section--claims" id="claims" aria-labelledby="claims-title">
      ${sectionHead("claims", "Claims")}
      ${editing
        ? html`<form class="claims__form" id="p${said.id}" method="post" action="/corpus/claims" data-claims-form>
            ${csrfField(session)}
            <input type="hidden" name="base" value="${said.base}" />
            ${!said.published && html`<p class="hint">The Claims piece is not published, so nobody else is shown these yet.</p>`}
            ${said.borrowed &&
            html`<p class="hint">These are the claims as they were kept in the box the Claims piece once had. Saving puts them into its text, as bullets at the end of it.</p>`}
            ${(said.sources.length > 0 ? said.sources : [""]).map(
              (source, i) =>
                html`<label class="visually-hidden" for="claims-${i}">Claims${said.sources.length > 1 && `, part ${i + 1}`}</label>
                  <textarea id="claims-${i}" name="claims" rows="${Math.max(3, source.split("\n").length + 1)}" spellcheck="true" data-claims>${source}</textarea>`
            )}
            <p class="hint">A line that begins with a dash is a claim; set two spaces before the dash and it stands under the one above. They are the bullets of the Claims piece's text.</p>
            <p class="claims__acts"><button class="button button--small" type="submit">Save claims</button> ${text}</p>
          </form>`
        : html`<div class="claims__read" id="p${said.id}">
            ${claimList(said.items)}
            <p class="claims__more">${text}</p>
          </div>`}
    </section>`;
  };

  /** the foundations: their name, and under it their drawing */
  const section = (sheet) => {
    const { name, none, add } = SECTIONS[sheet.key];
    // a section with nothing in it says so under its name
    const bare = sheet.graph.nodes.length === 0;
    return html`<section class="corpus__section corpus__section--${sheet.key}" id="${sheet.key}" aria-labelledby="${sheet.key}-title">
      ${sectionHead(sheet.key, name, { add, none: bare && none })} ${!bare && drawing(sheet)}
    </section>`;
  };

  /**
   * The apocrypha, listed: each row is a title, which leads to the piece, and under it in softer ink the first
   * sentence of its text, with (…) after it where the text goes on. A row is where a link to that piece's place
   * on the corpus leads.
   */
  const listing = (pieces) => {
    const { name, none, add } = SECTIONS.apocrypha;
    const row = (post) => {
      const opening = openingOf(post);
      return html`<tr id="p${post.id}" class="${[glowing?.ids.has(`p${post.id}`) && "is-lit", marked && post.show_tell && "is-marked"].filter(Boolean).join(" ")}">
        <td class="ledger__title">
          <strong
            ><a href="/p/${post.id}"
              >${marked && post.show_tell && html`<span class="ledger__star" aria-hidden="true">✧ </span>`}${post.title ||
              html`<span class="ledger__untitled">[Untitled]</span>`}</a
            ></strong
          >
          ${opening && html`<span class="feed__excerpt">${opening}</span>`}
        </td>
      </tr>`;
    };
    return html`<section class="corpus__section corpus__section--apocrypha corpus__section--feed" id="apocrypha" aria-labelledby="apocrypha-title">
      ${sectionHead("apocrypha", name, { add, none: pieces.length === 0 && none })}
      ${pieces.length > 0 &&
      html`<div class="corpus__feed${marked && " corpus__feed--marked"}${glowing && " corpus__feed--lit"}">
        <table class="members ledger ledger--apocrypha ledger--read" aria-labelledby="apocrypha-title">
          <tbody>
            ${pieces.map(row)}
          </tbody>
        </table>
      </div>`}
    </section>`;
  };

  return page({
    title: centre ? `Corpus · ${centre.label}` : "Corpus",
    session,
    width: "sheet",
    current: "corpus",
    scripts: ["corpus"],
    main: html`
      <div class="corpus${whole && " corpus--whole"}${editing && " corpus--editing"}" data-corpus ${editing && raw("data-editing")}>
        ${/* the head of the page is the same whatever of the corpus is under it: its title, at the left, with what is shown under that */ ""}
        <div class="corpus__head">
          <div class="corpus__lead">
            <h1 class="page-title page-title--corpus">Corpus</h1>
            ${!empty &&
            centre &&
            html`<p class="graph__views graph__focus">
              Around <a href="${centre.href}"><strong>${centre.label}</strong></a
              >:
              ${REACH_WORDS.map(
                ([reach, name], i) =>
                  html`${i > 0 && " · "}${view(focus.reach === reach, corpusHref({ around, reach, people, marked }), name)}`
              )}
              <span class="graph__all">
                ${sheets[0].graph.nodes.length} of ${focus.of} shown · <a href="${corpusHref({ marked })}">The whole corpus</a>
              </span>
            </p>`}
            ${!empty && marking && html`<p class="graph__views">${marking}</p>`}
            ${/* whose writing is lit up, where a member's page led here */ ""}
            ${glowing &&
            html`<p class="graph__views graph__lit">
              What <strong>${glowing.name}</strong> wrote is lit · <a href="${corpusHref({ marked })}">Show all alike</a>
            </p>`}
          </div>
          ${/* the way into Editor Mode and out of it: a switch, which only the admins have */ ""}
          ${keeps &&
          whole &&
          html`<a class="switch${editing && " is-on"}" role="switch" aria-checked="${editing ? "true" : "false"}" href="${editing ? "/corpus" : "/corpus?edit=1"}"
            ><span class="switch__track" aria-hidden="true"><span class="switch__knob"></span></span><span class="switch__name">Editor Mode</span></a
          >`}
        </div>
        ${missing && notice("That is not in the corpus: it has nothing published to its name yet. Here is all of it.", "ok")}
        ${saved && notice("Saved. The corpus is now as you have set it.", "ok")}
        ${empty && html`<p class="empty">Nothing has been published yet, so there is nothing to draw.</p>`}
        ${!empty &&
        html`
          ${/* what the titles are lit and filled with, drawn once for every sheet on the page to point at */ ""}
          <svg class="graph__defs" width="0" height="0" aria-hidden="true" focusable="false">
            <defs>
              ${/* a piece grafted onto an earlier author's work is lettered from the teal of the one into the green of the other */ ""}
              <linearGradient id="graft" x1="0" y1="0" x2="1" y2="0">
                <stop class="graft__from" offset="0.08" />
                <stop class="graft__to" offset="0.92" />
              </linearGradient>
              ${/* the glow behind a title of the foundations: its own letters, blurred and lit, laid under it */ ""}
              <filter id="glow" x="-12%" y="-50%" width="124%" height="200%">
                <feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="blur" />
                <feFlood class="glow__light" result="light" />
                <feComposite in="light" in2="blur" operator="in" result="halo" />
                <feMerge>
                  <feMergeNode in="halo" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
          </svg>
          ${whole
            ? html`${claims && claimed(claims)}
                ${editing && !claims && html`<section class="corpus__section corpus__section--claims" id="claims" aria-labelledby="claims-title">
                  ${sectionHead("claims", "Claims", { none: "No piece is pinned as the Claims yet. Pin one in Editorial, and its bullets stand here." })}
                </section>`}
                ${sheets.map(section)} ${feed && listing(feed)}`
            : drawing(sheets[0])}
        `}
      </div>
    `,
  });
}

/* ------------------------------------------- a work of the foundations */

/**
 * The form a work made elsewhere is added to the foundations with, or with `post` changed with: its
 * title, whose it is and what type of thing side by side, where it is to be
 * found (a link, or a PDF of it sent up from this device, which is then kept here and stands in
 * the link's place; and under that any further links), its notes, and its own text where the
 * work is kept here whole: an essay, typed in the box a piece is written in. A work may have
 * several authors, each in a box of its own: the page's script adds a box, and without it they
 * are typed in the one box with a semicolon between them. The notes are written as they will
 * look, with what makes words bold or italic over it (public/work.js); without the script it is
 * a plain box that takes the marks. When it was made is not asked. `creators` are
 * the authors there are already, to be chosen from or added to. What is added here is published as it is added: only those who keep
 * the corpus add to it, and there is no one to look it over.
 */
export function workPage({ session, post = null, creators = [], values, error }) {
  const editing = Boolean(post);
  const v = {
    title: post?.title || "",
    creator: post?.creator || "",
    // a work that is there and has no type said of it has none; one that is being added begins as the first of them
    medium: post ? post.medium || "" : MEDIA[0],
    link: post?.link || "",
    moreLinks: moreLinksOf(post).join("\n"),
    body: post?.body || "",
    text: post?.work_text || "",
    ...curationOf(post),
    ...values,
  };
  // a work that was called something there is no longer a word for keeps the word until it is given another
  const types = MEDIA.includes(v.medium) || !v.medium ? MEDIA : [...MEDIA, v.medium];
  const heading = editing ? "Edit" : "Add a Foundation";
  // a PDF that was sent up stands where the link would: what is seen there is what it is called, not its address
  const paper = paperFor(v.link, { title: v.title });
  const called = values?.paper_name ?? paper?.given ?? "";
  // every author in a box of its own, and one box where none has been said
  const authors = authorsOf(v.creator);
  if (authors.length === 0) authors.push("");
  const further = String(v.moreLinks || "").split("\n").filter(Boolean);
  const another = (link, extra = "") =>
    html`<input class="links__more" name="more_link" type="text" inputmode="url" value="${link}" maxlength="600" autocomplete="off" spellcheck="false" placeholder="https://" aria-label="Another link" ${raw(extra)} />`;
  return page({
    title: editing ? `Edit · ${post.title}` : heading,
    session,
    current: "submit",
    scripts: ["markdown", "editor", "work"],
    math: true,
    main: html`
      <h1 class="page-title page-title--form">${heading}</h1>
      <form
        class="form compose compose--work"
        method="post"
        action="${editing ? `/p/${post.id}/edit` : "/submit"}"
        data-editor="${editing ? `w${post.id}` : "work"}"
      >
        ${csrfField(session)} ${editing && html`<input type="hidden" name="base" value="${post.updated_at}" />`}
        ${notice(error)}
        <label for="title">Title</label>
        <input id="title" name="title" value="${v.title}" maxlength="200" autocomplete="off" required />

        <div class="form__pair">
          <div class="authors" data-authors>
            <label for="creator">Author</label>
            ${authors.map(
              (name, i) =>
                html`<input ${i === 0 ? raw('id="creator"') : raw('aria-label="Another author"')} name="creator" value="${name}" maxlength="160" autocomplete="off" list="creators" />`
            )}
            ${/* the way to another author's box, which is the script's: it is not there without it */ ""}
            <button class="link link--quiet form__more" type="button" data-author-add hidden>Add author</button>
            <datalist id="creators">
              ${creators.map((name) => html`<option value="${name}"></option>`)}
            </datalist>
          </div>
          <div>
            <label for="medium">Type</label>
            <select id="medium" name="medium">
              <option value="" ${!v.medium && raw("selected")}>None</option>
              ${types.map((medium) => html`<option value="${medium}" ${medium === v.medium && raw("selected")}>${medium}</option>`)}
            </select>
          </div>
        </div>

        <label for="link">Link</label>
        ${/* the link, and at the end of its line the way to send up a PDF in its place: by the button, or by dropping the file on the line. The button is the script's, and is not there without it */ ""}
        <div class="paper-line" data-paper data-most="${config.maxPaperBytes}">
          <input id="link" name="link" type="text" inputmode="url" value="${v.link}" maxlength="600" autocomplete="off" spellcheck="false" placeholder="https://" />
          ${/* a PDF that is kept stands here in the link's place, by what it is called for those who open it, which is typed over there */ ""}
          <div class="paper-kept" data-paper-kept ${!paper && raw("hidden")}>
            <input
              class="paper-kept__name"
              name="paper_name"
              value="${called}"
              maxlength="${MOST_PAPER_NAME}"
              autocomplete="off"
              placeholder="Name others see"
              aria-label="What the PDF is called for those who open it"
              title="What the PDF is called for those who open it. Left empty, it goes by the work's title."
              data-paper-name
            />
            ${/* that it is a PDF is said after its name */ ""}
            <span class="paper-kept__mark" aria-hidden="true">PDF</span>
            <a class="paper-kept__act" href="${paper?.href ?? "#"}" target="_blank" rel="noopener" data-paper-open>Open</a>
            <button class="link paper-kept__act" type="button" data-paper-remove hidden>Remove</button>
          </div>
          <button class="button button--small paper-line__pick" type="button" data-paper-pick hidden>Upload PDF</button>
          <input type="file" accept="application/pdf,.pdf" hidden data-paper-file />
        </div>
        <p class="hint paper-line__said" data-paper-said role="status" hidden></p>
        ${/* where else it is to be found: a line for each further link, and the way to another, which is the script's. One
             empty line is always there, so that a page with no script can add a link, and so that the form says what the
             further links are even when there are none; the script keeps it out of sight until it is asked for */ ""}
        <div class="links" data-links>
          ${further.map((link) => another(link))} ${another("", "data-link-spare")}
          <button class="link link--quiet form__more" type="button" data-link-add hidden>Add another link</button>
        </div>

        <label for="body" id="body-label">Notes</label>
        ${/* written as it will look, with bold and italic over it, where there is a script: the box is what the form sends */ ""}
        <div class="rich" data-rich>
          <div class="rich__bar" role="toolbar" aria-label="Formatting" hidden>
            <button class="tool" type="button" data-rich-do="bold" title="Bold" aria-label="Bold" aria-pressed="false"><b>B</b></button>
            <button class="tool" type="button" data-rich-do="italic" title="Italic" aria-label="Italic" aria-pressed="false"><i>I</i></button>
          </div>
          <div class="rich__page" data-rich-page role="textbox" aria-multiline="true" aria-labelledby="body-label" spellcheck="true" hidden></div>
          <textarea id="body" name="body" rows="3" maxlength="20000" data-suggest="people articles">${v.body}</textarea>
        </div>

        ${/* the work itself, where it is kept here whole: written in the box a piece is written in */ ""}
        <label for="text">Text</label>
        ${editorField({ body: v.text, name: "text", rows: 14, needed: false })}

        ${curationChecks(v, { work: true })}

        <div class="compose__actions">
          <button class="button button--small" type="submit">${post?.status === "published" ? "Save" : "Publish"}</button>
          <a class="compose__cancel" href="${editing ? `/p/${post.id}` : "/corpus"}">Cancel</a>
        </div>
      </form>
      ${editing &&
      html`<form class="compose__delete" method="post" action="/p/${post.id}/delete">
        ${csrfField(session)}
        <button class="link link--danger" type="submit" data-confirm="Delete this post for good?">Delete this post</button>
      </form>`}
    `,
  });
}
