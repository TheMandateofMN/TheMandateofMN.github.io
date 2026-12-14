/*
 * The corpus: the essay everything here answers, standing by itself at the
 * head of the page; under it the foundations, drawn on a sheet set out as
 * an old survey map is (see map.mjs); and under those the apocrypha, listed
 * as Editorial lists them. And the form a work made elsewhere is added to
 * the foundations or changed with.
 */

import { CAPS_SIZE } from "./graph.mjs";
import { contours, region } from "./map.mjs";
import { config } from "./config.mjs";
import { MOST_PAPER_NAME, paperFor } from "./papers.mjs";
import { annotationOf, asset, csrfField, curationChecks, curationOf, editorField, html, may, notice, page, raw } from "./views.mjs";
import { authorsOf, MEDIA, moreLinksOf } from "./works.mjs";

/* drawn from the back forward, so the lines that say most lie on top */
const EDGE_ORDER = ["descent", "address", "note", "wrote", "link", "commentary"];

/** the address of a view of the corpus: which layers, around a node or not, with the members or without, marked or not */
function corpusHref({ around = null, reach = "1", people = false, layer = "all", marked = false }) {
  const query = new URLSearchParams();
  if (around) query.set("around", around);
  if (around && reach !== "1") query.set("reach", reach);
  if (!around && layer !== "all") query.set("layer", layer);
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

/* the two layers of the corpus: the foundations, which it descends from, and the apocrypha, which is what is written here */
const LAYERS = [
  ["all", "All"],
  ["foundations", "Foundations"],
  ["apocrypha", "Apocrypha"],
];

const round1 = (value) => Math.round(value * 10) / 10;

/**
 * The words a piece is drawn as: its title, on as many lines as it was
 * broken into, and about it whatever else is said there. Before the title of
 * a piece that shows and tells, when that is being marked, a small raised ✧;
 * after the title of a piece that is another's, the raised letter that says
 * whose; under a work's, on a line of its own, the type of thing it is; and
 * last, where something opens under the title, the sign of that. All are
 * parts of the one text, each line of it centred on the piece's place.
 */
function words(each, marked) {
  const raise = round1(each.size * 0.34);
  const small = round1(each.size * 0.7);
  // a book's title is set in spaced capitals, a little smaller than the letters would be
  const caps = each.caps && round1(each.size * CAPS_SIZE);
  const parts = [
    marked && each.showTell && { text: "✧", name: "star", raised: true, size: small },
    ...each.lines.map((text, i) => ({ text, name: caps ? "title node__title--caps" : "title", under: i > 0, size: caps })),
    each.hand && { text: each.hand, name: "hand", raised: true, size: small },
    // the type of thing a work is, kept under its title, small and faint
    each.extent && { text: each.extent, name: "extent", size: round1(each.size * 0.74), under: true },
    each.annotation && { text: "▾", name: "fold", size: round1(each.size * (each.motto ? 0.55 : 0.8)), gap: 3 },
    // under the essay at the centre, small and in italics, whom it is for
    each.motto && { text: each.motto, name: "motto", size: each.mottoSize, under: true, lead: each.mottoLead },
  ].filter(Boolean);
  let lifted = false;
  return parts.map((part) => {
    // a part is raised or let down by as much as the one before it was not; one that is under begins a line
    const up = Boolean(part.raised);
    const dy = round1((up === lifted ? 0 : up ? -raise : raise) + (part.under ? (part.lead ?? each.lead) : 0));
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

/**
 * What a piece is drawn as, inside the link that it is: its title. Behind it is a plate, which is
 * what is pointed at and pressed: in a part of the corpus it is of the page's own paper, and the
 * lines end at it; in the whole of it, it is not seen. `marked` says the pieces that show and
 * tell are being marked out. The page that arranges the corpus asks for this again, of one title
 * at a time, while that title is being shaped.
 */
export const drawnAs = (each, marked = false) =>
  html`<rect class="node__plate" x="${-each.hw}" y="${-each.up}" width="${2 * each.hw}" height="${round1(each.up + each.down)}" rx="${round1(Math.min(11, (each.up + each.down) / 2))}" />
      ${/* a whole book is a territory: a soft, uneven border about its title, faintly filled */ ""}
      ${each.territory && html`<path class="node__region" d="${region(each)}" />`}
      ${/* the essay at the centre, while it waits for its title, is marked out with a dashed line as a place yet to be surveyed */ ""}
      ${each.placeholder &&
      html`<rect class="node__cartouche" x="${round1(-each.hw - 10)}" y="${round1(-each.up - 5)}" width="${round1(2 * each.hw + 20)}" height="${round1(each.up + each.down + 10)}" rx="${round1((each.up + each.down + 10) / 2)}" />`}
      <text y="${round1(each.first + each.size * 0.32)}" text-anchor="middle" font-size="${each.size}" ${lit(each)}>${words(each, marked)}</text>`;

/* the land the whole corpus lies on: as much of it as any window shows, with the centre in its middle */
const LAND = { width: 2800, height: 1900 };

/*
 * The two sections of the whole corpus, the foundations over the apocrypha: what each is
 * called, what is said where it has nothing in it yet, and how it is added to.
 */
const SECTIONS = {
  foundations: { name: "Foundations", none: "Nothing has been added to the foundations yet.", add: { href: "/submit", label: "Add Foundation" } },
  apocrypha: { name: "Apocrypha", none: "Nothing has been written yet.", add: { href: "/write", label: "New Piece" } },
};

/**
 * The corpus. The whole of it is three things, one under the other. First
 * the essay it is all for, `centre` ({ id, title, hand, motto, claims }),
 * which stands by itself at the middle of the head of the page: it is its
 * title, and its claims fold out from under that. Then the foundations,
 * drawn on a sheet of their own with their name over it and the way to add
 * to them: `sheets` are what is drawn, each { key, graph }. Then the
 * apocrypha, `feed`, which are not drawn but listed, as Editorial lists
 * them and in the same order, with nothing to change them by: each is its
 * title, which leads to it. With `layer` one of the two, that one alone is
 * under the essay. Behind them all, and still while they pass over her, is
 * the figure the essay is kept by: she is part of the page and of none of
 * them, so she stands where she stands and is the size she is whatever is
 * shown, however the drawing is zoomed, and while it is arranged.
 *
 * With `focus` ({ id, reach, of }) it is the part of the corpus around one
 * node instead, on one sheet with no name over it. `marked` says that the
 * pieces which both show and tell are marked out, and the rest let fall
 * back; `missing` that a node was asked for which the corpus does not have;
 * `arranging` that its keeper is dragging the titles of the foundations to
 * where they belong and giving each its shape; and `lit` ({ name, ids })
 * that the pieces one member wrote are lit up, the corpus otherwise as it is.
 *
 * The drawing is given the whole width of the page and the height of the
 * window: the page's title and the essay lie over the top of it, the name of
 * its section under those, and over its bottom corner what is done to it,
 * with whatever has been chosen opening above that.
 */
export function corpusPage({
  session,
  sheets,
  centre: keystone = null,
  feed = null,
  counts,
  people,
  layer = "all",
  marked = false,
  focus = null,
  missing = false,
  arranging = false,
  lit: glowing = null,
}) {
  const edits = may(session, "edit");
  // those who publish add to the corpus from here; nobody else adds to it at all
  const publishes = edits || may(session, "write");
  // a line is thin and a little bowed, with a blot of ink where it ends at each title
  const line = (edge) =>
    html`<g class="edge edge--${edge.kind}" data-from="${edge.from}" data-to="${edge.to}">
      <path d="M${edge.x1} ${edge.y1}Q${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}" />
      <circle cx="${edge.x1}" cy="${edge.y1}" r="1.9" /><circle cx="${edge.x2}" cy="${edge.y2}" r="1.9" />
    </g>`;
  const node = (each) => {
    const person = each.kind === "person";
    const open = html`<a
      class="node node--${each.kind}${coloured(each)}${focus?.id === each.id && " is-centre"}${marked && each.showTell && " is-marked"}${glowing?.ids.has(each.id) && " is-lit"}"
      href="${each.href}"
      data-id="${each.id}"
      data-name="${each.name}"
      ${each.kind === "work" && html`data-by="${each.by}"`}
      ${each.main && raw("data-main")}
      ${arranging && each.wrap && raw(`data-wrap="${each.wrap}"`)}
      ${arranging && each.home && raw(`data-home="${each.home.x} ${each.home.y}"`)}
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
  // what opens when a title is chosen, kept out of sight with the drawing until then: folded under its
  // name, which for the essay at the centre is its claims and for every other piece its annotation
  const opens = (each) =>
    each.annotation &&
    html`<template data-graph-note="${each.id}">
      <details class="fold annotation">
        <summary>${each.main ? "Claims" : "Annotation"}</summary>
        <div class="prose annotation__text">${annotationOf(each.annotation)}</div>
      </details>
    </template>`;
  const view = (shown, href, label) =>
    shown ? html`<strong>${label}</strong>` : html`<a href="${href}">${label}</a>`;
  const centre = focus && sheets[0].graph.nodes.find((each) => each.id === focus.id);
  const around = focus?.id ?? null;
  // the whole corpus is what is set out in sections, about the figure
  const whole = !around;
  // with nothing published there is nothing to set out, whichever layer was asked for
  const empty = whole ? counts.posts + counts.commentaries + counts.works === 0 : sheets[0].graph.nodes.length === 0;
  // the pieces that both show and tell can be marked out; it is offered where there is one to mark
  const marking =
    counts.showTell > 0 &&
    !arranging &&
    (marked
      ? html`<strong>✧ Show and Tell</strong> ·
          <a href="${corpusHref({ around, reach: focus?.reach, layer, people })}">Show all alike</a>`
      : html`<a href="${corpusHref({ around, reach: focus?.reach, layer, people, marked: true })}">✧ Show and Tell</a>`);

  /** what is done to a drawing, at its bottom right: the arranging of it and the zooming, and over them what has been chosen */
  const corner = html`<div class="graph__corner">
    <div class="graph__card" data-graph-card aria-live="polite" hidden></div>
    <div class="graph__foot">
      ${arranging
        ? html`<div class="graph__arrange">
            <form method="post" action="/corpus/arrange" data-arrange-form>
              ${csrfField(session)}
              <input type="hidden" name="places" value="" />
              <input type="hidden" name="shapes" value="" />
              <button class="button button--small" type="submit">Save</button>
            </form>
            <a class="compose__cancel" href="/corpus">Cancel</a>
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
          </div>`
        : whole && edits && html`<a class="graph__arranges" href="/corpus?arrange=1">Arrange</a>`}
      <div class="graph__tools" role="group" aria-label="Zoom" data-graph-tools hidden>
        <button class="tool" type="button" data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>
        <button class="tool" type="button" data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button>
        <button class="tool" type="button" data-zoom="fit" title="Show all of it">Fit</button>
      </div>
    </div>
  </div>`;

  const ring = (d, i) => html`<path ${i % 4 === 3 && raw('class="is-index"')} d="${d}" />`;

  /** one drawing: a sheet, with what is done to it over its corner */
  const drawing = ({ key, graph }) => {
    // while the titles are being dragged the lines between them would be left behind, and are not drawn
    const edges = arranging ? [] : [...graph.edges].sort((a, b) => EDGE_ORDER.indexOf(a.kind) - EDGE_ORDER.indexOf(b.kind));
    // what the contours close about: the essay in the middle, or the middle of the sheet where a part of the corpus is drawn
    const middle = graph.origin ?? { x: graph.width / 2, y: graph.height / 2 };
    return html`<div class="graph-frame">
      <div
        class="graph${marked && " graph--marked"}${whole && " graph--whole"}${glowing && " graph--lit"}"
        data-graph
        ${key && raw(`data-layer="${key}"`)}
        ${arranging && raw("data-arrange")}
        ${graph.origin && raw(`data-origin="${graph.origin.x} ${graph.origin.y}"`)}
        style="--grain:url(${asset("grain.png")})"
      >
        <svg
          class="graph__sheet"
          viewBox="0 0 ${graph.width} ${graph.height}"
          role="group"
          aria-label="A drawing of ${centre ? `what surrounds ${centre.label}` : key ? `the ${key}` : "the corpus"}"
        >
          ${/* the lie of the land: contour lines, faint, closing about the middle; every fourth is drawn a little firmer, as on a survey.
               Behind the whole corpus they are drawn once, on the page itself, and stay where they are as the figure does */ ""}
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

  /** a section of the whole corpus: its name and the way to add to it, over its drawing */
  const section = (sheet) => {
    const { name, none, add } = SECTIONS[sheet.key];
    // a section with nothing in it says so under its name
    const bare = sheet.graph.nodes.length === 0;
    return html`<section class="corpus__section corpus__section--${sheet.key}" id="${sheet.key}" aria-labelledby="${sheet.key}-title">
      <div class="corpus__section-head">
        <div class="corpus__layer">
          <h2 class="corpus__layer-name" id="${sheet.key}-title">${name}</h2>
          ${bare && html`<p class="corpus__none">${none}</p>`}
        </div>
        ${publishes && html`<p class="page-head__acts"><a class="button button--small" href="${add.href}">${add.label}</a></p>`}
      </div>
      ${drawing(sheet)}
    </section>`;
  };

  /**
   * The essay at the centre, by itself: its title, and under that, small, whom it is for. Where it has claims they
   * fold out from under the title, which is then what is pressed; it leads nowhere else from here.
   */
  const name = (each) =>
    html`<span class="keystone__title">${marked && each.showTell && html`<span class="keystone__star" aria-hidden="true">✧</span>`}${each.title}${each.hand &&
      html`<sup class="hand">${each.hand}</sup>`}${each.claims.trim() && html`<span class="keystone__sign" aria-hidden="true">▾</span>`}</span>
      <span class="keystone__motto">${each.motto}</span>`;
  const standing = (each) =>
    html`<div class="keystone${glowing?.ids.has(each.id) && " is-lit"}" id="${each.id}" data-keystone>
      ${each.claims.trim()
        ? html`<details class="keystone__fold">
            <summary class="keystone__name" title="Claims">${name(each)}</summary>
            <div class="keystone__claims">
              <h2 class="keystone__label">Claims</h2>
              <div class="prose annotation__text">${annotationOf(each.claims)}</div>
            </div>
          </details>`
        : html`<p class="keystone__name">${name(each)}</p>`}
    </div>`;

  /**
   * The apocrypha, listed: the table Editorial keeps them in, with only what is read of it. Each row is a
   * title, with the letter after it that says whose, and is where a link to that piece's place on the corpus leads.
   */
  const listing = (pieces) => {
    const { name: called, none, add } = SECTIONS.apocrypha;
    const row = (post) =>
      html`<tr id="p${post.id}" class="${[glowing?.ids.has(`p${post.id}`) && "is-lit", marked && post.show_tell && "is-marked"].filter(Boolean).join(" ")}">
        <td class="ledger__title">
          <strong
            ><a href="/p/${post.id}"
              >${marked && post.show_tell && html`<span class="ledger__star" aria-hidden="true">✧ </span>`}${post.title
                ? html`${post.title}${post.hand && html`<sup class="hand">${post.hand}</sup>`}`
                : html`<span class="ledger__untitled">[Untitled]</span>`}</a
            ></strong
          >
        </td>
      </tr>`;
    return html`<section class="corpus__section corpus__section--apocrypha corpus__section--feed" id="apocrypha" aria-labelledby="apocrypha-title">
      <div class="corpus__feed${marked && " corpus__feed--marked"}${glowing && " corpus__feed--lit"}">
        ${publishes && html`<p class="page-head__acts page-head__acts--end"><a class="button button--small" href="${add.href}">${add.label}</a></p>`}
        <table class="members ledger ledger--apocrypha ledger--read">
          <thead>
            <tr>
              <th scope="col" id="apocrypha-title">${called}</th>
            </tr>
          </thead>
          <tbody>
            ${pieces.map(row)}
          </tbody>
        </table>
        ${pieces.length === 0 && html`<p class="empty empty--notes ledger__none">${none}</p>`}
      </div>
    </section>`;
  };

  return page({
    title: centre ? `Corpus · ${centre.label}` : "Corpus",
    session,
    width: "sheet",
    current: "corpus",
    scripts: ["corpus"],
    main: html`
      <div class="corpus${whole && " corpus--whole"}" data-corpus>
        ${/* behind everything, the figure the essay at the centre is kept by, cut out of her white ground and let fall back: she stays where she is while the sections pass */ ""}
        ${/* and about where she stands, the contour lines of the whole corpus: one set of them, still, whichever section is passing */ ""}
        ${whole &&
        !empty &&
        html`<svg class="corpus__contours graph__contours" viewBox="0 0 ${LAND.width} ${LAND.height}" width="${LAND.width}" height="${LAND.height}" aria-hidden="true" focusable="false">
          ${contours({ ...LAND, cx: LAND.width / 2, cy: LAND.height / 2 }).map(ring)}
        </svg>`}
        ${whole && !empty && html`<img class="corpus__figure" src="${asset("figure.webp")}" alt="" width="560" height="1015" aria-hidden="true" data-corpus-figure />`}
        <div class="corpus__head${whole && " corpus__head--whole"}">
          ${/* of the whole corpus, the page's title and what is shown stand at the left, and the essay at the middle */ ""}
          ${whole && raw('<div class="corpus__lead">')}
          <h1 class="page-title page-title--corpus"><span>Corpus</span></h1>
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
          ${!empty &&
          !arranging &&
          (whole || marking) &&
          html`<p class="graph__views">
            ${whole &&
            html`Show:
              ${LAYERS.map(([key, name], i) => html`${i > 0 && " · "}${view(layer === key, corpusHref({ layer: key, marked }), name)}`)}`}
            ${marking && html`${whole && html`<span class="graph__sep" aria-hidden="true"> · </span>`}${marking}`}
          </p>`}
          ${/* whose writing is lit up, where a member's page led here */ ""}
          ${glowing &&
          html`<p class="graph__views graph__lit">
            What <strong>${glowing.name}</strong> wrote is lit · <a href="${corpusHref({ layer, marked })}">Show all alike</a>
          </p>`}
          ${whole && raw("</div>")}
          ${whole && !empty && keystone && standing(keystone)}
          ${/* around one piece there are no sections to add to, and both ways of adding stand with the title */ ""}
          ${!whole &&
          publishes &&
          html`<p class="page-head__acts">
            <a class="button button--small" href="/write">New Piece</a>
            <a class="button button--small" href="/submit">Add Foundation</a>
          </p>`}
        </div>
        ${missing && notice("That is not in the corpus: it has nothing published to its name yet. Here is all of it.", "ok")}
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
          ${whole ? html`${sheets.map(section)} ${feed && listing(feed)}` : drawing(sheets[0])}
        `}
        ${/* with the corpus empty there is still the way to begin it */ ""}
        ${empty &&
        whole &&
        publishes &&
        html`<p class="page-head__acts page-head__acts--end">
          <a class="button button--small" href="/write">New Piece</a>
          <a class="button button--small" href="/submit">Add Foundation</a>
        </p>`}
      </div>
    `,
  });
}

/* ------------------------------------------- a work of the foundations */

/**
 * The form a work made elsewhere is added to the foundations with, or with `post` changed with: its
 * title, whose it is and what type of thing side by side, where it is to be
 * found (a link, or a PDF of it sent up from this device, which is then kept here and stands in
 * the link's place; and under that any further links), its annotation, and its own text where the
 * work is kept here whole: an essay, typed in the box a piece is written in. A work may have
 * several authors, each in a box of its own: the page's script adds a box, and without it they
 * are typed in the one box with a semicolon between them. The annotation is written as it will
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
    medium: post?.medium || MEDIA[0],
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

        <label for="body" id="body-label">Annotation</label>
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

        ${curationChecks(v)}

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
