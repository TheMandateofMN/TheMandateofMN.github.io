/*
 * The pages. Everything goes through the `html` tag, which escapes whatever
 * is interpolated unless it is already markup made by `html` or `raw`.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { config, REPO_ROOT, SERVER_ROOT } from "./config.mjs";
import { wordCount } from "./diff.mjs";
import { markAddress } from "./mark.mjs";
import { paperFor } from "./papers.mjs";
import { can, held, isSister, isSubAdmin, PERMISSIONS, scribes } from "./permissions.mjs";
import { clip, escapeHtml, excerpt, firstSentence, renderNote, renderPost, timeTag, titledIn, typeset } from "./render.mjs";
import { isPublished, MOST_NOTE, MOST_REVIEWER, REVIEW, stageName, stageOf, STAGES } from "./status.mjs";
import { byline, moreLinksOf, outwardLink, typeOf } from "./works.mjs";

class Markup {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new Markup(String(value));

function interpolate(value) {
  if (value instanceof Markup) return value.value;
  if (Array.isArray(value)) return value.map(interpolate).join("");
  if (value === null || value === undefined || value === false) return "";
  return escapeHtml(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => (out += interpolate(value) + strings[i + 1]));
  return new Markup(out);
}

/* the stylesheet and scripts are cached hard, so their address changes with them */
const VERSION = ["forum.css", "forum.js", "markdown.js", "editor.js", "corpus.js", "scribe.js", "chat.js", "notify.js", "relay.js", "log.js", "remarks.js", "house.js", "work.js", "outer.js", "icon-192.png", "figure.webp", "gayumars.webp", "parchment.webp", "sigil.webp", "grain.png"]
  .reduce((hash, file) => hash.update(readFileSync(join(SERVER_ROOT, "public", file))), createHash("sha1"))
  .digest("hex")
  .slice(0, 10);

/* what the forum shares with the landing page is served from where it lives, at an address that changes with it */
const shared = (...path) =>
  `/assets/${path.join("/")}?v=${createHash("sha1")
    .update(readFileSync(join(REPO_ROOT, "assets", ...path)))
    .digest("hex")
    .slice(0, 10)}`;

/* one typeface throughout, as on the landing page, and like it served from here: no page asks another site for anything */
const FONTS = shared("fonts", "eb-garamond.css");

/* the colours everything but the text and the paper is drawn in; forum.css says what each is used for */
const PALETTE = shared("palette.css");

/* the leaves that stand either side of the landing page stand either side of a page here: a length of vine, and the flourish it ends in */
const VINE = shared("vine.svg");
const VINE_TIP = shared("vine-tip.svg");

/* how a page can look, and the colour a phone's browser frames each in */
const THEMES = { paper: "#efe3cc", night: "#0b0a08" };

export const csrfField = (session) => html`<input type="hidden" name="_csrf" value="${session.csrf}" />`;

/* the name as it stands on the page someone signs in at: its first letter a plain capital, with no ornament about it */
export const wordmark = html`<span class="mark__cap" aria-hidden="true">G</span
  ><span aria-hidden="true">esserit</span><span class="visually-hidden">Gesserit</span>`;

/* at the head of every page inside, the name is its first letter and nothing more: the illuminated initial, its ornament in gold beneath it */
const monogram = html`<span class="initial" data-letter="G" aria-hidden="true">G</span><span class="visually-hidden">Gesserit</span>`;

/** the address of something the forum serves of its own, which changes when any of it does */
export const asset = (file) => `/static/${file}?v=${VERSION}`;

export const isAdmin = (session) => session.user.role === "admin";

/** whether the member a page is for may do what a permission allows: an admin, or a sub-admin who holds it */
export const may = (session, permission) => can(session.user, permission);

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** a member's own page */
export const memberHref = (username) => `/m/${encodeURIComponent(username)}`;

/** what to call a post that may have no title: its title, or how it opens */
export const named = (title, opening, length = 60) => title || excerpt(opening, length);

/* ---------------------------------------------------------------- layout */

/**
 * `scripts` names what a page runs besides forum.js; `math` brings the
 * stylesheet and fonts that formulas are set in.
 */
export function shell({ title, body, bodyClass = "", bodyStyle = "", scripts = [], math = false, theme = "paper", session = null }) {
  const look = Object.hasOwn(THEMES, theme) ? theme : "paper";
  // what the scripts of a signed-in page go by: whose it is, which sign-in, and whether that has notifications on
  const whose = session && html` data-me="${session.user.id}" data-session="${session.id}" data-pushed="${session.pushed ? 1 : 0}"`;
  return typeset(html`<!DOCTYPE html>
<html lang="en" data-theme="${look}"${whose}>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="theme-color" content="${THEMES[look]}" />
    <meta name="color-scheme" content="${look === "night" ? "dark" : "light"}" />
    <title>${title ? `${title} · Gesserit` : "Gesserit"}</title>
    <link rel="preload" href="/assets/fonts/EBGaramond-Roman-latin.woff2" as="font" type="font/woff2" crossorigin />
    <link href="${FONTS}" rel="stylesheet" />
    ${math && html`<link rel="stylesheet" href="/katex/katex.min.css?v=${VERSION}" />`}
    <link rel="stylesheet" href="${PALETTE}" />
    <link rel="stylesheet" href="/static/forum.css?v=${VERSION}" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" type="image/png" sizes="192x192" href="/static/icon-192.png?v=${VERSION}" />
    <link rel="apple-touch-icon" href="/static/icon-180.png?v=${VERSION}" />
    <meta name="apple-mobile-web-app-title" content="Gesserit" />
    ${["forum", ...scripts].map((name) => html`<script src="/static/${name}.js?v=${VERSION}" defer></script>`)}
  </head>
  <body class="${bodyClass}"${bodyStyle && raw(` style="${bodyStyle}"`)}>
    ${body}
  </body>
</html>
`.value);
}

/* the two things at the end of the menu that are done rather than gone to, each drawn small */
const glyph = (paths) =>
  html`<svg class="masthead__glyph" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${raw(paths)}</svg>`;
const GLYPHS = {
  messages: glyph('<path d="M4.5 5.5h15v10.5h-8.2L7 19.6V16H4.5z" /><path d="M8.2 9.4h7.6M8.2 12.2h5" />'),
  signOut: glyph('<path d="M13.5 4.5h-8v15h8" /><path d="M10 12h10.5M17 8.2l3.8 3.8-3.8 3.8" />'),
  // a pin, for what is pinned to the head of its list: a piece in Editorial, the main admin in the Member Log
  // (it is drawn about the middle of its square, as much of it over the middle as under, so that it stands level with the words beside it)
  pin: glyph('<path d="M8.6 3.6h6.8l-1.1 5.3 2.9 3.4H6.8l2.9-3.4z" /><path d="M12 12.3v8.1" />'),
  // a toothed wheel, for what a member sets for themselves
  gear: glyph(
    '<path d="M10.3 5.5 10.5 3.4h3l.2 2.1 1.7.7L17 4.9 19.1 7l-1.3 1.6.7 1.7 2.1.2v3l-2.1.2-.7 1.7 1.3 1.6-2.1 2.1-1.6-1.3-1.7.7-.2 2.1h-3l-.2-2.1-1.7-.7L7 19.1 4.9 17l1.3-1.6-.7-1.7-2.1-.2v-3l2.1-.2.7-1.7L4.9 7 7 4.9l1.6 1.3z" /><circle cx="12" cy="12" r="2.9" />'
  ),
};

/** the mark of what is pinned to the head of its list, where the others have a handle; `says` is what that means there */
export const pinMark = (says) =>
  html`<span class="ledger__pin" title="${says}">${GLYPHS.pin}<span class="visually-hidden">Pinned</span></span>`;

/** the handle a row of a list is moved by, dragged or with the arrow keys; it is shown by the script that moves it */
export const grip = (name) =>
  html`<button class="ledger__grip" type="button" data-grip aria-label="Move ${name}: drag it, or use the arrow keys" hidden>
    <span aria-hidden="true">⠿</span>
  </button>`;

/* which of the places in the menu each page belongs to */
const PLACE = {
  editorial: "editorial",
  write: "editorial",
  search: "editorial",
  projects: "editorial",
  corpus: "corpus",
  post: "corpus",
  canon: "corpus",
  work: "corpus",
  submit: "corpus",
  stream: "stream",
  chats: "stream",
  invitations: "invitations",
  house: "house",
  "house-map": "house",
  "house-event": "house",
  "house-tasks": "house",
  invite: "invitations",
  members: "invitations",
  outer: "outer",
  "outer-versions": "outer",
  releases: "releases",
  release: "releases",
  middle: "releases",
  account: "preferences",
};

/* one side of a page's leaves: the vine between its two flourishes, drawn by the stylesheet */
const vine = (side) =>
  html`<div class="vines__side vines__side--${side}">
    <span class="vines__tip"></span><span class="vines__stem"></span><span class="vines__tip vines__tip--foot"></span>
  </div>`;

/**
 * A signed-in page. `current` names the page this is, which says which entry
 * of the menu it stands under: Editorial, for those who keep the corpus;
 * Corpus; the Member Log, for those who keep the members; House
 * Management, for the admins; Stream, which
 * the main admin writes and everyone reads; the Outer Site, where the landing
 * page is drafted; and, as a wheel at the end of it, Preferences. `width` is "wide" for tables, "full" for the widest of those,
 * "log" for the member log, "house" for the house, "ledger" for the list of every piece, "piece" for a
 * piece's own page, "desk" for the page a piece is written on, and "sheet"
 * for the corpus. The formula stylesheet comes with any page that has a formula
 * on it, or with `math`. Every page stands between the leaves of the landing
 * page, where the window has room for them.
 */
export function page({ title, session, main, width = "", current = "", scripts = [], math = false }) {
  const { user } = session;
  // a sister has the pages of the middle shell and no other: whatever page this is, it is set for her as one of those,
  // with nothing of the core's menu about it
  if (isSister(user)) return veiled({ title, session, main, width, current, scripts, math });
  // the entry a page stands under is marked; if the page is that entry's own, as the page it is
  const item = (place, own, href, label) =>
    html`<a href="${href}" ${PLACE[current] === place && raw(`aria-current="${current === own ? "page" : "true"}"`)}>${label}</a>`;
  // only those who keep the forum have the page it is kept from; everyone else has the corpus, and comes to it first
  const keeps = scribes(user);
  // where there are messages they are not a place of their own in the menu: they open beside whatever page this is
  const messages = config.messages && html`<a
    class="masthead__icon masthead__messages"
    href="/chat"
    data-messages
    title="Messages"
    ${current === "messages" && raw('aria-current="page"')}
    >${GLYPHS.messages}<span class="visually-hidden">Messages</span><span data-unread
      >${session.unread > 0 &&
      html` <span class="badge" aria-hidden="true">${session.unread > 99 ? "99+" : session.unread}</span
        ><span class="visually-hidden">, ${plural(session.unread, "unread message")}</span>`}</span
    ></a
  >`;
  return shell({
    title,
    scripts: config.messages ? [...scripts, "chat"] : scripts,
    session,
    theme: user.theme || "paper",
    math: math || main.value.includes('class="katex'),
    body: html`
      <a class="skip" href="#main">Skip to the page</a>
      <header class="masthead">
        <a class="masthead__mark" href="${keeps ? "/" : "/corpus"}">${monogram}</a>
        <nav class="masthead__nav" aria-label="Site">
          ${keeps && item("editorial", "editorial", "/", "Editorial")} ${item("corpus", "corpus", "/corpus", "Corpus")}
          ${may(session, "members") && item("invitations", "invitations", "/invitations", "Member Log")}
          ${/* the house is the admins' to keep, and to nobody else is it there */ ""}
          ${config.house && user.role === "admin" && item("house", "house", "/house", "House Management")}
          ${item("stream", "stream", "/stream", "Stream")}
          ${/* where the landing page is drafted: every member's, or theirs who keep the corpus, or put away (OUTER_DESIGN) */ ""}
          ${(config.outerDesign === "members" || (config.outerDesign === "keepers" && keeps)) && item("outer", "outer", "/outer", "Outer Site")}
          ${/* what passes from the core to the middle shell and from there to the outer site, and the inner circle's say in it */ ""}
          <a href="/releases" ${PLACE[current] === "releases" && raw(`aria-current="${current === "releases" ? "page" : "true"}"`)}
            >Releases${session.awaiting > 0 &&
            html` <span class="badge" aria-hidden="true">${session.awaiting}</span
              ><span class="visually-hidden">, ${plural(session.awaiting, "release")} waiting for your answer</span>`}</a
          >
        </nav>
        <div class="masthead__you">
          ${messages}
          ${/* a member's preferences are not a place among the others: a wheel at the end of the menu, beside the way out */ ""}
          <a class="masthead__icon masthead__settings" href="/account" title="Preferences" ${PLACE[current] === "preferences" && raw('aria-current="page"')}
            >${GLYPHS.gear}<span class="visually-hidden">Preferences</span></a
          >
          <form method="post" action="/logout">
            ${csrfField(session)}
            <button class="masthead__icon" type="submit" title="Sign out (${user.name})">
              ${GLYPHS.signOut}<span class="visually-hidden">Sign out</span>
            </button>
          </form>
        </div>
      </header>
      <div class="leaf${width && ` leaf--${width}`}" style="--vine:url(${VINE});--vine-tip:url(${VINE_TIP})">
        <div class="vines" aria-hidden="true">${vine("left")}${vine("right")}</div>
        <main class="column${width && ` column--${width}`}" id="main">${main}</main>
      </div>
      <footer class="footer">
        <span class="footer__rule" aria-hidden="true"></span>
        <a href="${config.landingUrl}">gesserit.org</a>
      </footer>
      ${/* who is reading, laid over the whole page too faintly to be seen: it takes no part in the page, and a screenshot carries it */ ""}
      <div class="mark" aria-hidden="true" style="background-image:url(${markAddress(session)})"></div>
    `,
  });
}

/* a small star of eight points, which stands where the middle shell is ruled off */
const STAR = html`<svg class="veil__star" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
  <path d="M12 1.5 13.6 8.1 18.4 3.9 15.9 10.4 22.5 12 15.9 13.6 18.4 20.1 13.6 15.9 12 22.5 10.4 15.9 5.6 20.1 8.1 13.6 1.5 12 8.1 10.4 5.6 3.9 10.4 8.1z" />
</svg>`;

/** the rule the middle shell's pages are divided with: a line, the star, a line */
export const veilRule = html`<div class="veil__rule" aria-hidden="true">${STAR}</div>`;

/**
 * A page of the middle shell, as a sister has it: the sign over it, the one place there is to
 * go, which is the Apocrypha, her preferences and the way out, and nothing that names anything
 * of the core. Every page a sister is sent is set this way, whatever page it is (see `page`).
 */
function veiled({ title, session, main, width = "", current = "", scripts = [], math = false }) {
  const { user } = session;
  return shell({
    title,
    scripts,
    session,
    theme: user.theme || "paper",
    math: math || main.value.includes('class="katex'),
    bodyClass: "veil",
    bodyStyle: `--sigil:url(${asset("sigil.webp")})`,
    body: html`
      <a class="skip" href="#main">Skip to the page</a>
      <header class="veil__head">
        <a class="veil__mark" href="/apocrypha">${monogram}</a>
        <nav class="veil__nav" aria-label="Site">
          <a href="/apocrypha" ${["middle", "middle-piece"].includes(current) && raw(`aria-current="${current === "middle" ? "page" : "true"}"`)}>Apocrypha</a>
          <a href="/account" ${current === "account" && raw('aria-current="page"')}>Preferences</a>
          <form method="post" action="/logout">
            ${csrfField(session)}
            <button class="veil__out" type="submit" title="Sign out (${user.name})">Depart</button>
          </form>
        </nav>
        ${veilRule}
      </header>
      <div class="veil__leaf">
        <main class="column${width === "piece" ? " column--piece" : ""}" id="main">${main}</main>
      </div>
      <footer class="footer veil__foot">
        <span class="footer__rule" aria-hidden="true"></span>
        <p class="veil__says">What is opened to you here is not spoken of outside.</p>
      </footer>
      <div class="mark" aria-hidden="true" style="background-image:url(${markAddress(session)})"></div>
    `,
  });
}

export const notice = (message, kind = "error") =>
  message && html`<p class="notice notice--${kind}" role="${kind === "error" ? "alert" : "status"}">${message}</p>`;

/* --------------------------------------------------------------- sign in */

export function signInPage({ error, next, username = "" }) {
  return shell({
    title: "Sign in",
    bodyClass: "gate",
    // the ground the leaf lies on is old parchment, cracked and scratched, with nothing written on it
    // (bin/parchment.py makes it); behind what is on the leaf is the sign
    bodyStyle: `--bone:url(${asset("parchment.webp")})`,
    body: html`
      <main class="gate__leaf">
        <img class="gate__sigil" src="${asset("sigil.webp")}" alt="" width="493" height="640" aria-hidden="true" />
        <p class="gate__mark"><a href="${config.landingUrl}">${wordmark}</a></p>
        <p class="gate__motto">For future humans</p>
        <h1 class="rubric gate__title">Sign in</h1>
        <form class="form gate__form" method="post" action="/login">
          <input type="hidden" name="next" value="${next}" />
          ${notice(error)}
          <label for="username">Screen name</label>
          <input
            id="username"
            name="username"
            value="${username}"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            required
            autofocus
          />
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required />
          <button class="button" type="submit">Enter</button>
        </form>
        <div class="gate__rule" aria-hidden="true"></div>
      </main>
      <a class="gate__back" href="${config.landingUrl}">gesserit.org</a>
    `,
  });
}

/* --------------------------------------------------------------- journal */

/** a title, as it is read wherever pieces are listed: the letter set after one in Editorial is for those who keep the corpus, and is not shown */
const titled = (post, length = 90) => named(post.title, post.body, length);

/** for a commentary, the post it answers; the link is there while that post can be read */
function answers(post) {
  if (!post.parent_id) return "";
  const name = named(post.parent_title, post.parent_opening);
  return html`<p class="answers">
    A commentary on
    ${post.parent_status === "published" ? html`<a href="/p/${post.parent_id}">${name}</a>` : name}
  </p>`;
}

/** how much has been said about a post, as the words of a link to it */
export function discussion(post) {
  if (post.note_count + post.reply_count + post.commentary_count === 0) return "Add a margin note";
  return [
    post.note_count > 0 && plural(post.note_count, "margin note"),
    post.reply_count > 0 && plural(post.reply_count, "reply", "replies"),
    post.commentary_count > 0 && plural(post.commentary_count, "commentary", "commentaries"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** the box a search is typed in; `wide` on the page of what was found, where it is the thing itself */
const searchBox = ({ q = "", wide = false } = {}) =>
  html`<form class="search${wide && " search--wide"}" action="/search" method="get" role="search">
    <label class="visually-hidden" for="q">Search what is written here</label>
    <input
      id="q"
      name="q"
      type="search"
      value="${q}"
      placeholder="Search"
      maxlength="${config.maxSearchLength}"
      autocomplete="off"
      spellcheck="false"
      ${wide && raw("autofocus")}
    />
    <button class="${wide ? "button button--small" : "link"}" type="submit">Find</button>
  </form>`;

/** a passage with the words that were searched for marked in it */
const marked = (pieces) => pieces.map(({ text, hit }) => (hit ? html`<mark class="hit">${text}</mark>` : text));

/** what a search found: `found` is what find() gave back, and is nothing before anything has been asked */
export function searchPage({ session, q, found }) {
  const total = found ? found.posts.length + found.notes.length + found.pages.length : 0;
  const cut = (rows) =>
    found && rows.length >= found.most && html`<p class="hint">The first ${found.most} are shown. More words will narrow it.</p>`;
  const post = (row) =>
    html`<li>
      <a class="index__title" href="/p/${row.id}">${named(row.title, row.passage.map((piece) => piece.text).join(""))}</a>
      <span class="index__quote">${marked(row.passage)}</span>
      <span class="index__meta">
        ${row.kind === "work"
          ? html`${row.creator && `${row.creator} · `}Foundations`
          : row.parent_id
            ? "A commentary"
            : row.title
              ? "An article"
              : "A short post"}
      </span>
    </li>`;
  const note = (row) =>
    html`<li>
      <a class="index__title" href="/p/${row.post_id}#note-${row.id}"
        >${row.author_name} ${row.parent_id ? "in a reply on" : "in a margin note on"}
        ${named(row.post_title, row.post_opening)}</a
      >
      <span class="index__quote">${marked(row.passage)}</span>
      <span class="index__meta">${raw(timeTag(row.created_at))}</span>
    </li>`;
  const projectPage = (row) =>
    html`<li>
      <a class="index__title" href="/pages/${row.id}">${row.title}</a>
      <span class="index__quote">${marked(row.passage)}</span>
      <span class="index__meta">
        In the project <a href="/projects/${row.project_id}">${row.project_title}</a> · last changed
        ${raw(timeTag(row.updated_at))}
      </span>
    </li>`;
  const part = (title, rows, each) =>
    rows.length > 0 &&
    html`<h2 class="section-title">${title} <span class="section-title__n">${rows.length}</span></h2>
      <ul class="index index--notes index--found">
        ${rows.map(each)}
      </ul>
      ${cut(rows)}`;
  return page({
    title: q ? `Search: ${q}` : "Search",
    session,
    current: "search",
    main: html`
      <h1 class="page-title page-title--search">Search</h1>
      ${searchBox({ q, wide: true })}
      ${found?.short && html`<p class="empty empty--notes">Give at least two letters to look for.</p>`}
      ${found &&
      !found.short &&
      total === 0 &&
      html`<p class="empty empty--notes">
        Nothing here has ${found.words.length > 1 ? "all of those words" : "that word"}. Try fewer words, or part of one.
      </p>`}
      ${/* what was found, and the way back, are set a size under the box that was asked from */ ""}
      <div class="found">
        ${found && part("Existing", found.posts, post)} ${found && part("In the margins", found.notes, note)}
        ${found && part("In projects", found.pages, projectPage)}
        ${/* the search is asked from Editorial, and the way back there stands at the foot of the page, before and after anything is found */ ""}
        ${scribes(session.user) && html`<p class="page-foot"><a class="button button--quiet button--small" href="/">Return to Editorial</a></p>`}
      </div>
    `,
  });
}

/* how many of a member's projects the first page names before it says how many more there are */
const SHELF = 4;

/**
 * The projects, on the first page: the ones the member is working on, the most
 * lately changed first, and the way to the rest. `open` is how many of other
 * members' projects anyone may read.
 */
function shelf({ mine, open }) {
  const more = mine.length - SHELF;
  return html`<nav class="shelf" aria-labelledby="shelf-title">
    <h2 class="shelf__title" id="shelf-title"><a href="/projects">Projects</a></h2>
    ${mine.length > 0
      ? html`<ul class="shelf__list">
          ${mine.slice(0, SHELF).map((each) => html`<li><a href="/projects/${each.id}">${each.title}</a></li>`)}
          ${more > 0 && html`<li class="shelf__rest"><a href="/projects">and ${more} more</a></li>`}
        </ul>`
      : html`<p class="shelf__none">
          ${open > 0 ? `${plural(open, "project")} ${open === 1 ? "is" : "are"} open to everyone.` : "You are not working on one yet."}
        </p>`}
    <p class="shelf__more">
      <a href="/projects">${mine.length > 0 ? "All projects" : "See the projects"}</a>
      <a href="/projects/new">Start one</a>
    </p>
  </nav>`;
}

/*
 * The two layers of the corpus, each of which has a table of its own in the list of every piece.
 * How far along a piece is, is said of the apocrypha: the foundations are works made elsewhere,
 * and the few pieces written here that have joined them, and where the apocrypha have their
 * status these have a note, which is whatever its keeper types.
 */
export const LAYERS = [
  { layer: "apocrypha", name: "Apocrypha", none: "Nothing has been written yet.", status: true, add: { href: "/write", label: "New Piece" } },
  {
    layer: "foundations",
    name: "Foundations",
    none: "Nothing has been added to the foundations yet.",
    status: false,
    add: { href: "/submit", label: "Add Foundation" },
  },
];

/* the two categories a piece can be said to be of, where it is written: named as one piece of each is */
const CATEGORIES = [
  ["foundations", "Foundation"],
  ["apocrypha", "Apocrypha"],
];

/** the name of the layer a piece is of */
export const layerName = (post) => LAYERS.find(({ layer }) => layer === post.layer)?.name ?? LAYERS[0].name;

/* what a piece with no title is called in the list of every piece */
const UNTITLED = "[Untitled]";

/* the small pictures of the list of every piece: the pen a title is highlighted with, the box of what is said of a piece, and what is done there */
const small = (paths, name) =>
  html`<svg class="${name}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${raw(paths)}</svg>`;
const PEN = small('<path d="m13.5 5 5.5 5.5-7 7-4.6.9-.9-.9.9-4.6z" /><path d="M4 21h16" />', "mark-tool__glyph");
const CHAT = small('<path class="flag__cloth" d="M4 5h16v11h-8.4L7 20.2V16H4z" />', "flag__glyph");
const CHECK = small('<path d="m5 12.6 4.6 4.6L19 7.4" />', "flag__glyph flag__glyph--check");
const DOTS = small('<circle cx="12" cy="5.5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="18.5" r="1.5" />', "flag__glyph flag__glyph--dots");

/* what a comment says, a paragraph to each run of its lines */
const said = (body) => body.split(/\n{2,}/).map((paragraph) => html`<p>${raw(escapeHtml(paragraph).replace(/\n/g, "<br>"))}</p>`);

/* where a comment made in the list of every piece is answered from: the box of its piece there */
const fromList = (session) => html`${csrfField(session)}<input type="hidden" name="back" value="editorial" />`;

/**
 * One comment, in the box of its piece: who made it, by the first of their names and its first
 * letter, with no word of when; and what it says. Pointed at, it shows three dots, under which
 * is what can be done with it: whoever made it can say it again in other words, and they or an
 * admin can delete it. A comment of a thread that is dealt with has nothing done to it (`acts`).
 */
const flagComment = (session, each, acts = true) => {
  const mine = session.user.id === each.user_id;
  const removes = mine || session.user.role === "admin";
  return html`<li class="flag__comment" id="flag-comment-${each.id}">
    <div class="flag__who">
      ${whoMark(each.author_name)} <strong>${firstName(each.author_name) || "A former member"}</strong>
      ${acts &&
      removes &&
      html`<details class="flag__menu" data-flag-menu>
        <summary class="flag__dots" title="Edit or delete" aria-label="Edit or delete this comment">${DOTS}</summary>
        <div class="flag__menu-list">
          ${mine &&
          html`<details class="flag__rework" data-flag-rework>
            <summary>Edit</summary>
            <form class="flag__edit" method="post" action="/comments/${each.id}/edit" data-flag-act="edit">
              ${fromList(session)}
              <label class="visually-hidden" for="flag-edit-${each.id}">Edit this comment</label>
              <textarea id="flag-edit-${each.id}" name="body" rows="2" maxlength="${MOST_REMARK}" required>${each.body}</textarea>
              <p class="flag__send">
                <button class="flag__text flag__text--quiet" type="button" data-flag-cancel hidden>Cancel</button>
                <button class="flag__text" type="submit">Save</button>
              </p>
            </form>
          </details>`}
          <form method="post" action="/comments/${each.id}/remove" data-flag-act="remove">
            ${fromList(session)}
            <button type="submit" data-confirm="Delete this comment?">Delete</button>
          </form>
        </div>
      </details>`}
    </div>
    ${each.quote && html`<blockquote class="note__quote remark__quote">${each.quote}</blockquote>`}
    <div class="flag__words">${said(each.body)}</div>
  </li>`;
};

/**
 * What those who edit have said of a piece, as the box that opens from its chatbox in the list
 * of every piece shows it. What is not yet dealt with is one thread: its comments one under
 * another in the order they were made, with a check at the top right-hand corner that marks the
 * whole of it as resolved. Over it, a row for each thread that was resolved: the first of its
 * comments, cut short, and who made that; pressed, the row opens to the whole thread, which can
 * be opened again from there. `remarks` are the comments of the piece, dealt with or not. The
 * page asks for this again whenever one of them changes.
 */
export const flagComments = ({ session, postId, remarks }) => {
  const open = remarks.filter((each) => !each.resolved_at);
  // what was resolved together is one thread: the comments dealt with at the same moment
  const done = new Map();
  for (const each of remarks) if (each.resolved_at) (done.get(each.resolved_at) || done.set(each.resolved_at, []).get(each.resolved_at)).push(each);
  return html`${done.size > 0 &&
  html`<ul class="flag__resolved" aria-label="Resolved">
    ${[...done.values()].map(
      (thread) =>
        html`<li>
          <details class="flag__done">
            <summary title="Resolved. Open the thread">
              ${CHECK}<strong>${firstName(thread[0].author_name) || "A former member"}</strong>
              <span class="flag__preview">${clip(thread[0].body.replace(/\s+/g, " "), 90)}</span>
            </summary>
            <ol class="flag__comments">
              ${thread.map((each) => flagComment(session, each, false))}
            </ol>
            <form class="flag__reopen" method="post" action="/comments/${thread[0].id}/resolve" data-flag-act="reopen">
              ${fromList(session)}
              <input type="hidden" name="thread" value="1" />
              <button class="flag__text flag__text--quiet" type="submit" name="to" value="open">Reopen</button>
            </form>
          </details>
        </li>`
    )}
  </ul>`}
  ${open.length > 0 &&
  html`<div class="flag__thread">
    <form class="flag__resolve" method="post" action="/p/${postId}/comments/resolve" data-flag-act="resolve">
      ${fromList(session)}
      <button type="submit" title="Mark as resolved" aria-label="Mark as resolved">${CHECK}</button>
    </form>
    <ol class="flag__comments">
      ${open.map((each) => flagComment(session, each))}
    </ol>
  </div>`}`;
};

/* how many comments of a piece are not yet dealt with, which is what its chatbox counts */
const openCount = (remarks) => remarks.filter((each) => !each.resolved_at).length;

/**
 * Editorial: where the corpus is kept from. Every piece there is, in three
 * tables. First the Claims, which is one piece and one row: the piece
 * that is pinned (`pinned` is its id), with a pin where the others have a
 * handle, since it is not moved, and everything else a piece of the
 * apocrypha has. While none is pinned there is no such table, and `centre`,
 * the piece the corpus is drawn around for want of one, has the way to be
 * pinned. Then the apocrypha, which is what is written here, and the
 * foundations. Each piece of the apocrypha has its status, which its keeper
 * says; every piece has a box that says whether it is published, which is
 * what puts it on the corpus; a box that says whether it is for the wider
 * public; and the way to change it. Each of the two is in the order its
 * keeper has put it in, which those who edit change by dragging a row, and
 * has in the line of its headings the way to add to it. A piece with no
 * title is listed as untitled.
 *
 * A piece of the apocrypha can be moved to the foundations, which is not
 * undone: it is then a work as any added there is, at the foot of their
 * table. One of the foundations that has no author or no type said of it
 * says so, softly, after its title; it is on the corpus all the same.
 *
 * Those who edit can mark a title here, for themselves and one another: it
 * can be struck through, as something that may be cut or is put off for
 * now, and it can be highlighted. And third after those two, each piece has
 * a small chatbox: it carries a number where something has been said of the
 * piece that is not yet dealt with (`remarks`, the comments those who edit
 * make to one another, dealt with or not), and it opens a box that shows
 * what was said and takes another comment.
 */
export function scribePage({ session, pieces, pinned = null, centre = null, projects = null, remarks = [] }) {
  const edits = may(session, "edit");
  const writes = may(session, "write");
  // what has been said of each piece
  const about = new Map();
  for (const each of remarks) (about.get(each.post_id) || about.set(each.post_id, []).get(each.post_id)).push(each);
  /* a box that is saved as it is ticked: the form sends "0" with it, so that the box left empty is an answer too */
  const box = ({ post, name, on, label, action }) =>
    html`<form method="post" action="${action}" data-tick>
      ${csrfField(session)}
      <input type="hidden" name="${name}" value="0" />
      <label class="visually-hidden" for="${name}-${post.id}">${label}</label>
      <input type="checkbox" id="${name}-${post.id}" name="${name}" value="1" ${on && raw("checked")} />
      <button class="link" type="submit">Set</button>
    </form>`;
  const tick = (on, label) => (on ? html`<span class="ledger__yes" title="${label}">✓<span class="visually-hidden">${label}</span></span>` : "");
  /* the chatbox of a piece, and the box that opens from it: what has been said of the piece, and where more is said */
  const flag = (post, name) => {
    const all = about.get(post.id) ?? [];
    const open = openCount(all);
    return html`<details class="flag${open > 0 && " is-raised"}" data-flag>
      <summary class="flag__mark" title="${open > 0 ? plural(open, "comment") : "Comment"}" aria-label="Comments on ${name}${open > 0 && `: ${open}`}">
        ${CHAT}<span class="flag__count" data-flag-count aria-hidden="true">${open > 0 && open}</span>
      </summary>
      <div class="flag__box">
        <div class="flag__list" data-flag-list>${raw(String(flagComments({ session, postId: post.id, remarks: all })).trim())}</div>
        ${/* one line, which grows when it is come to; what sends it is said in words, and only while it is being written in */ ""}
        <form class="flag__form" method="post" action="/p/${post.id}/comments" data-flag-form>
          ${fromList(session)}
          <label class="visually-hidden" for="flag-${post.id}">Comment on ${name}</label>
          <textarea id="flag-${post.id}" name="body" rows="1" maxlength="${MOST_REMARK}" placeholder="${open > 0 ? "Reply" : "Comment"}" required></textarea>
          <p class="flag__send"><button class="flag__text" type="submit">Comment</button></p>
        </form>
      </div>
    </details>`;
  };
  /* what a title is marked with, after it: struck through, highlighted, and third and last the chatbox of what is said of the piece */
  const marks = (post, name) => {
    const one = (key, on, label, face) =>
      html`<form method="post" action="/p/${post.id}/mark" data-mark="${key}">
        ${csrfField(session)}
        <input type="hidden" name="${key}" value="${on ? 0 : 1}" />
        <button class="mark-tool mark-tool--${key}" type="submit" title="${label}" aria-label="${label}: ${name}" aria-pressed="${on ? "true" : "false"}">${face}</button>
      </form>`;
    return html`<span class="ledger__marks">
      ${one("struck", Boolean(post.struck), "Strike through", html`<span aria-hidden="true">S</span>`)}
      ${one("highlit", Boolean(post.highlit), "Highlight", PEN)} ${flag(post, name)}
    </span>`;
  };
  /* what one of the foundations has not had said of it yet, which is said softly after its title: it is on the corpus all the same */
  const wanting = (post) => {
    if (post.kind !== "work") return "";
    const missing = [!post.creator && "author", !typeOf(post.medium) && "type"].filter(Boolean);
    return (
      missing.length > 0 &&
      html`<span class="ledger__warn" title="It is on the corpus all the same. Say ${missing.length > 1 ? "them" : "it"} from Edit.">No ${missing.join(" or ")}</span>`
    );
  };
  /* what moving a piece to the foundations would leave behind, if anything: it is asked about first only where there is something */
  const leaves = (post) => [post.body?.trim() && "its text", post.hand && "its superscript"].filter(Boolean).join(" and ");
  /**
   * A row. `status` says the piece is of a table that says how far along each is; `moves`, that it is one of the
   * apocrypha and can be moved to the foundations.
   */
  const row = (post, { status, moves = false }) => {
    const work = post.kind === "work";
    // those who edit change any piece; those who publish, what is theirs
    const mine = edits || (writes && post.author_id === session.user.id);
    const name = post.title || UNTITLED;
    // (of a work with several authors, the first alone is named here)
    const by = work && byline(post, { short: true });
    const isPinned = post.id === pinned;
    // while no piece is pinned, the one the corpus is drawn around can be: no other piece has the choice
    const pins = edits && pinned === null && post.id === centre;
    const classes = [isPinned && "is-pinned", post.struck && "is-struck", post.highlit && "is-highlit"].filter(Boolean).join(" ");
    return html`<tr data-id="${post.id}"${classes && raw(` class="${classes}"`)}>
      ${edits &&
      html`<td class="ledger__move">
        ${isPinned ? pinMark("Pinned: the Claims, which stand at the head of the corpus") : grip(name)}
      </td>`}
      <td class="ledger__title">
        <div class="ledger__line">
          <strong
            ><a href="/p/${post.id}" title="${name}"
              >${post.title ? html`${post.title}${!work && post.hand && html`<sup class="hand">${post.hand}</sup>`}` : html`<span class="ledger__untitled">${UNTITLED}</span>`}</a
            ></strong
          >
          ${by && html`<span class="ledger__more">${by}</span>`} ${wanting(post)} ${edits && marks(post, name)}
        </div>
      </td>
      ${status
        ? html`<td class="ledger__status">
            ${mine
              ? html`<div class="ledger__said">
                  <form id="status-${post.id}-form" method="post" action="/p/${post.id}/status" data-status>
                    ${csrfField(session)}
                    <label class="visually-hidden" for="status-${post.id}">Status of ${name}</label>
                    <select id="status-${post.id}" name="status">
                      ${STAGES.map(({ key, name: label }) => html`<option value="${key}" ${key === stageOf(post) && raw("selected")}>${label}</option>`)}
                    </select>
                    <button class="link" type="submit">Set</button>
                  </form>
                  ${/* a piece that needs review says whom it waits for: a box that is there while it waits, with nothing written in it and
                       nothing round it until the row is pointed at. It stands after the status, and belongs to the form the status is said with */ ""}
                  <input
                    class="ledger__reviewer"
                    form="status-${post.id}-form"
                    name="reviewer"
                    value="${post.reviewer || ""}"
                    maxlength="${MOST_REVIEWER}"
                    aria-label="Who is to review ${name}"
                    autocomplete="off"
                    data-reviewer
                    ${stageOf(post) !== REVIEW && raw("hidden disabled")}
                  />
                </div>`
              : html`${stageName(post)}${stageOf(post) === REVIEW && post.reviewer && html` <span class="ledger__reviewer-name">${post.reviewer}</span>`}`}
          </td>`
        : /* the few words that were noted of each of the foundations are put away (see config.mjs): what is said of one is said in its comments */
          config.ledgerNotes &&
          html`<td class="ledger__status ledger__status--note">
            ${edits
              ? html`<div class="ledger__said">
                  <form method="post" action="/p/${post.id}/note" data-note>
                    ${csrfField(session)}
                    <input class="ledger__reviewer ledger__note" name="note" value="${post.note || ""}" maxlength="${MOST_NOTE}" aria-label="Note on ${name}" autocomplete="off" />
                    <button class="link" type="submit">Set</button>
                  </form>
                </div>`
              : post.note}
          </td>`}
      <td class="ledger__tick">
        ${mine
          ? box({ post, name: "published", on: isPublished(post), label: `${name} is published`, action: `/p/${post.id}/published` })
          : tick(isPublished(post), "Published")}
      </td>
      <td class="ledger__tick">
        ${edits
          ? box({ post, name: "missionaria", on: Boolean(post.missionaria), label: `${name} is Missionaria`, action: `/p/${post.id}/missionaria` })
          : tick(Boolean(post.missionaria), "Missionaria")}
      </td>
      <td class="members__actions">
        ${pins &&
        html`<form method="post" action="/p/${post.id}/pin">
          ${csrfField(session)}
          <button class="link" type="submit">Pin</button>
        </form>`}
        ${/* one way only: what it would leave behind is asked about first, by the script or failing that by a page */ ""}
        ${moves &&
        edits &&
        !post.parent_id &&
        html`<form class="ledger__moves" method="post" action="/p/${post.id}/move" data-move data-name="${name}" data-leaves="${leaves(post)}">
          ${csrfField(session)}
          <button class="link" type="submit" title="Make it one of the foundations. It cannot be moved back.">Move to Foundations</button>
        </form>`}
        ${mine && html`<a class="link" href="/p/${post.id}/edit">Edit</a>`}
      </td>
    </tr>`;
  };
  /**
   * A table: `rows` are its pieces; `fixed`, that they are not put in any order (the Claims); `status`, that each
   * says how far along it is; `moves`, that each can be moved to the foundations; `add`, how it is added to.
   */
  const table = ({ key, name, rows, none = "", status, moves = false, fixed = false, add = null }) => {
    const each = (post) => row(post, { status, moves });
    const adds = add && (writes || edits);
    return html`${/* (on a narrow page the headings of a table are put away, and the way to add to it stands over it instead) */ ""}
      ${adds && html`<p class="page-head__acts page-head__acts--end ledger__add ledger__add--narrow"><a class="button button--small" href="${add.href}">${add.label}</a></p>`}
      <table class="members ledger ledger--${key}">
        <thead>
          <tr>
            ${edits && html`<th class="ledger__move"><span class="visually-hidden">Order</span></th>`}
            <th scope="col">${name}</th>
            ${status ? html`<th scope="col" class="ledger__status">Status</th>` : config.ledgerNotes && html`<th scope="col" class="ledger__status">Note</th>`}
            <th scope="col" class="ledger__tick">Published</th>
            <th scope="col" class="ledger__tick">Missionaria</th>
            ${/* at the end of the line of headings, the way to add to the table: a piece to the apocrypha, a work to the foundations */ ""}
            <th scope="col" class="members__actions">
              ${adds ? html`<a class="button button--small ledger__add" href="${add.href}">${add.label}</a>` : html`<span class="visually-hidden">Actions</span>`}
            </th>
          </tr>
        </thead>
        ${fixed
          ? html`<tbody class="ledger__pinned">${rows.map(each)}</tbody>`
          : html`<tbody ${edits && raw("data-order")}>
              ${rows.map(each)}
            </tbody>`}
      </table>
      ${rows.length === 0 && html`<p class="empty empty--notes ledger__none">${none}</p>`}`;
  };
  // the Claims are the piece that is pinned, and stand in a table of their own over the rest, whichever layer that piece is of
  const claims = pieces.filter((post) => post.id === pinned);
  const rest = pieces.filter((post) => post.id !== pinned);
  return page({
    title: "Editorial",
    session,
    width: "ledger",
    current: "editorial",
    scripts: ["scribe"],
    main: html`
      ${/* the title and the search stand on one line, the foot of the title's letters on the rule the search is written on */ ""}
      <div class="page-head page-head--scribe">
        <h1 class="page-title">Editorial</h1>
        ${searchBox()}
      </div>
      ${projects && shelf(projects)}
      ${claims.length > 0 && table({ key: "claims", name: "Claims", rows: claims, status: true, fixed: true })}
      ${LAYERS.map(({ layer, name, none, status, add }) =>
        table({ key: layer, name, none, status, add, moves: layer === "apocrypha", rows: rest.filter((post) => post.layer === layer) })
      )}
      ${edits &&
      html`<form method="post" action="/order" data-order-form hidden>
        ${csrfField(session)}
        <input type="hidden" name="ids" value="" />
      </form>`}
    `,
  });
}

/**
 * What is asked before a piece of the apocrypha is moved to the foundations, where the page's
 * script has not asked already: it is asked only of a piece that has something the move leaves
 * behind (`leaves`, in words), and says what. `to` is where the move goes once it is done:
 * "edit", for one asked for from the form the piece is changed with.
 */
export function movePage({ session, post, leaves, to = "" }) {
  const name = post.title || UNTITLED;
  return page({
    title: "Move to Foundations",
    session,
    current: "editorial",
    main: html`
      <h1 class="page-title page-title--form">Move to Foundations</h1>
      <form class="form" method="post" action="/p/${post.id}/move">
        ${csrfField(session)}
        <input type="hidden" name="sure" value="1" />
        ${to && html`<input type="hidden" name="to" value="${to}" />`}
        <p>
          Moving <strong>${name}</strong> to the Foundations discards ${leaves}: Foundations hold a PDF or a link, not text. Its author, type, notes, links and
          PDF start blank. It cannot be moved back to Apocrypha.
        </p>
        <div class="compose__actions">
          <button class="button button--small" type="submit">Move to Foundations</button>
          <a class="compose__cancel" href="${to === "edit" ? `/p/${post.id}/edit` : "/"}">Cancel</a>
        </div>
      </form>
    `,
  });
}

/* ----------------------------------------------------------------- canon */

/**
 * The canon: everything the main admin (`keeper`) has published, in the
 * order it was written. `posts` are those, oldest first.
 */
export function canonPage({ session, keeper, posts }) {
  const mine = keeper?.id === session.user.id;
  const item = (post) => html`<li>
    <a class="index__title" href="/p/${post.id}">${named(post.title, post.body, 90)}</a>
    ${post.title && html`<span class="index__quote">${excerpt(post.body, 200)}</span>`}
    <span class="index__meta">
      ${post.parent_id && html`A commentary on ${named(post.parent_title, post.parent_opening)}`}
      ${config.margins && html`${post.parent_id && " · "}<a href="/p/${post.id}#notes">${discussion(post)}</a>`}
    </span>
  </li>`;
  const kinds = [
    ["Articles", posts.filter((post) => post.title && !post.parent_id)],
    ["Commentaries", posts.filter((post) => post.parent_id)],
    ["Short posts", posts.filter((post) => !post.title && !post.parent_id)],
  ].filter(([, list]) => list.length > 0);
  return page({
    title: "Canon",
    session,
    current: "canon",
    main: html`
      <p class="rubric"><a href="/corpus">Corpus</a></p>
      <h1 class="page-title">Canon</h1>
      ${keeper
        ? html`<p class="lede">
            The canon is everything published by the main admin,
            <a href="${memberHref(keeper.username)}">${keeper.name}</a>, listed here in the order it was written.
          </p>`
        : html`<p class="lede">The canon is what the main admin has published. There is no admin yet.</p>`}
      ${posts.length === 0 &&
      keeper &&
      html`<p class="empty">
        Nothing is in the canon yet.${mine && html` <a href="/write">Write its first text.</a>`}
      </p>`}
      ${kinds.map(
        ([name, list]) => html`<section class="related canon">
          <h2 class="section-title">${name}</h2>
          <ol class="index">
            ${list.map(item)}
          </ol>
        </section>`
      )}
      ${mine &&
      posts.length > 0 &&
      html`<p class="hint">
        You are the main admin: whatever you publish joins the canon. <a href="/write">Write something new</a>
      </p>`}
    `,
  });
}

/* -------------------------------------------- one post, notes and replies */

/** a post in a list of posts: what it is called */
const listed = (post) => html`<li>
  <a class="index__title" href="/p/${post.id}">${post.kind === "work" ? html`<cite>${post.title}</cite>` : titled(post)}</a>
</li>`;

const mayRemove = (note, session) => may(session, "moderate") || session.user.id === note.user_id;

const who = (note) =>
  html`<p class="note__who">
    <strong><a href="${memberHref(note.author_username)}">${note.author_name}</a></strong>
    ${raw(timeTag(note.created_at, "stamp"))}
    ${note.edited_at && html`<span class="note__edited">edited ${raw(timeTag(note.edited_at, "stamp"))}</span>`}
  </p>`;

const removeForm = (note, session, question) =>
  html`<form method="post" action="/notes/${note.id}/remove">
    ${csrfField(session)}
    <button class="link link--quiet" type="submit" data-confirm="${question}">Remove</button>
  </form>`;

/** what a note said before it was reworded, oldest first */
const earlierWordings = (note) =>
  note.earlier.length > 0 &&
  html`<details class="fold was">
    <summary>${note.earlier.length === 1 ? "Earlier wording" : `${note.earlier.length} earlier wordings`}</summary>
    <ol class="was__list">
      ${note.earlier.map(
        (wording) => html`<li>
          <p class="was__when">${raw(timeTag(wording.created_at, "stamp"))}</p>
          <div class="note__body">${raw(renderNote(wording.body))}</div>
        </li>`
      )}
    </ol>
  </details>`;

/** for a note's own author: closed until asked for; open again, with what was typed, if it could not be saved */
function editBox(note, { session, draftEdit, error }) {
  if (session.user.id !== note.user_id) return false;
  const draft = draftEdit?.noteId === note.id ? draftEdit : null;
  return html`<details class="fold reply-box" ${draft && raw("open")}>
    <summary>Edit</summary>
    <form class="form" method="post" action="/notes/${note.id}/edit">
      ${csrfField(session)} ${draft && notice(error)}
      <label class="visually-hidden" for="edit-${note.id}">Your ${note.parent_id ? "reply" : "note"}</label>
      <textarea
        id="edit-${note.id}"
        name="body"
        rows="4"
        maxlength="${config.maxNoteLength}"
        data-suggest="people"
        required
        ${draft && raw("autofocus")}
      >${draft ? draft.body : note.body}</textarea>
      <p class="hint">What it says now is kept, and shown under “Earlier wording”.</p>
      <button class="button" type="submit">Save</button>
    </form>
  </details>`;
}

function replyItem(reply, context) {
  const { session } = context;
  const actions = [
    editBox(reply, context),
    earlierWordings(reply),
    mayRemove(reply, session) && removeForm(reply, session, "Remove this reply?"),
  ].filter(Boolean);
  return html`<li class="reply" id="note-${reply.id}">
    ${who(reply)}
    <div class="note__body">${raw(renderNote(reply.body))}</div>
    ${actions.length > 0 && html`<div class="note__actions">${actions}</div>`}
  </li>`;
}

/** closed until asked for; open again, with what was typed, if it could not be saved */
function replyBox(note, { session, post, draftReply, error }) {
  const draft = draftReply?.parentId === note.id ? draftReply : null;
  return html`<details class="fold reply-box" ${draft && raw("open")}>
    <summary>Reply</summary>
    <form class="form" method="post" action="/p/${post.id}/notes">
      ${csrfField(session)}
      <input type="hidden" name="parent" value="${note.id}" />
      ${draft && notice(error)}
      <label class="visually-hidden" for="reply-${note.id}">Reply to ${note.author_name}</label>
      <textarea
        id="reply-${note.id}"
        name="body"
        rows="3"
        maxlength="${config.maxNoteLength}"
        data-suggest="people"
        required
        ${draft && raw("autofocus")}
      >${draft?.body || ""}</textarea>
      <button class="button" type="submit">Post reply</button>
    </form>
  </details>`;
}

/** a margin note with the replies made to it */
function thread(note, n, context) {
  const { session, post } = context;
  const replies =
    note.replies.length > 0 &&
    html`<ol class="replies">
      ${note.replies.map((reply) => replyItem(reply, context))}
    </ol>`;

  if (note.removed) {
    return html`<li class="note note--removed" id="note-${note.id}">
      <span class="note__n" aria-hidden="true">${n}</span>
      <div class="note__main">
        <p class="note__gone">This note was removed.</p>
        ${replies}
      </div>
    </li>`;
  }

  const question =
    note.replies.length > 0 ? "Remove this margin note? The replies to it stay." : "Remove this margin note?";
  // replies are made while a post is published; rewording and removing stay possible either way
  const actions = [
    post.status === "published" && replyBox(note, context),
    editBox(note, context),
    earlierWordings(note),
    mayRemove(note, session) && removeForm(note, session, question),
  ].filter(Boolean);
  return html`<li
    class="note"
    id="note-${note.id}"
    data-note="${note.id}"
    data-n="${n}"
    data-quote="${note.quote || ""}"
    data-pos="${note.quote_pos ?? ""}"
    data-version="${note.version ?? ""}"
  >
    <span class="note__n" aria-hidden="true">${n}</span>
    <div class="note__main">
      ${who(note)}
      ${note.quote && html`<blockquote class="note__quote">${note.quote}</blockquote>`}
      <div class="note__body">${raw(renderNote(note.body))}</div>
      ${actions.length > 0 && html`<div class="note__actions">${actions}</div>`}
      ${replies}
    </div>
  </li>`;
}

/**
 * What the corpus says of a piece, folded away under its title until it is
 * asked for: of a work, a few words on where it is strong and where it falls
 * short; of the essay at the centre, its claims set out.
 */
export const annotationOf = (text) => raw(renderPost(text));

/** what is said of a work, on the work's own page: straight in the body, where it is read without being asked for */
const annotation = (text) => text?.trim() && html`<div class="prose annotation__text annotation__text--open">${annotationOf(text)}</div>`;

/**
 * What can be done with a piece from its own page, set at the end of the line its title is on:
 * for those who may, the way to change it, and then the way to where it stands on the corpus.
 */
const pieceActs = ({ post, mayEdit, numbers }) =>
  [
    mayEdit && html`<a href="/p/${post.id}/edit">Edit</a>`,
    post.status === "published" && html`<a href="/corpus#p${post.id}">Find in Corpus</a>`,
    config.texts && post.status === "published" && numbers && html`<a href="/p/${post.id}/text">Text it</a>`,
  ].filter(Boolean);

/** words as they are compared, whatever marks, capitals and spaces they were written with */
const plainWords = (text) =>
  String(text || "")
    .replace(/[*_`#]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * Whether a piece's text already opens with its own title, on a line to itself (in bold, as a
 * heading, or plain). Where it does, the title is not set over the text a second time.
 */
/** what the page of a text brings besides the forum's own script: what makes its contents, what moves a picture made of squares, and what folds one that is a net */
export const scriptsFor = (text) =>
  [
    config.contents && Boolean(text?.trim()) && "contents",
    /\]\(<?\/media\/[^)\s]*[#,]grid=\d/.test(text || "") && "mosaic",
    /\]\(<?\/media\/[^)\s]*[#,]fold=[a-z]/i.test(text || "") && "fold",
  ].filter(Boolean);

export const opensWithTitle = (post) => {
  const title = plainWords(post.title);
  if (!title) return false;
  const first = String(post.body || "")
    .trimStart()
    .split(/\n/, 1)[0];
  return plainWords(first) === title;
};

/**
 * How a piece opens, as plain words: the first sentence of its text, and (…) after it where the text goes on.
 * Where the text opens with the piece's own title, it begins after that. It is what is read under the title in a list.
 */
export const openingOf = (post, length = 200) => {
  const body = String(post.body || "");
  return firstSentence(opensWithTitle(post) ? body.trimStart().split("\n").slice(1).join("\n") : body, length);
};

/**
 * The way back from a piece's page, at its bottom right: to Editorial for those who keep the
 * corpus from there, and to the corpus for everyone else, which is where they came from.
 */
const pieceFoot = (session) =>
  html`<p class="page-foot page-foot--piece">
    ${scribes(session.user)
      ? html`<a class="button button--quiet button--small" href="/">Return to Editorial</a>`
      : html`<a class="button button--quiet button--small" href="/corpus">Return to Corpus</a>`}
  </p>`;

/* a link as it is read in a list of them: where it leads, without the letters every address begins with */
const linkSaid = (href) =>
  clip(
    String(href)
      .replace(/^https?:\/\/(www\.)?/i, "")
      .replace(/\/$/, ""),
    70
  );

/**
 * The page of a work made elsewhere, which is all the corpus says of it and nothing more:
 * its title, set as the title of a piece written here is; across from it whose it is and what
 * type of thing, and under those the way to where it stands on the corpus and, for those who
 * may, the way to change it; and its annotation, which stands straight under the title. Where
 * the work is to be found in more places than one, they are listed under that. Under them is
 * the work itself, where it is kept here: its text, or where it has none a PDF of it. A work
 * that has both is read as its text, which is the PDF set again, and its title still leads to
 * the PDF. The pictures of a text stand with no captions under them. Where neither is, a faint
 * box of no great height holds the place a PDF would have.
 */
function workArticle({ post, mayEdit, numbers }) {
  const by = byline(post);
  // where the work itself is to be found, if that was said: its title leads there. A PDF of it that is
  // kept here is that place, and is set out besides where the text of a piece would be
  const paper = paperFor(post.link, { title: post.title });
  const found = paper?.href || (post.link && outwardLink(post.link));
  // and where else: with more places than one, every one of them is listed, the first among them
  const further = moreLinksOf(post).map(outwardLink).filter(Boolean);
  const places = further.length > 0 ? [!paper && post.link && outwardLink(post.link), ...further].filter(Boolean) : [];
  const acts = pieceActs({ post, mayEdit, numbers });
  const kept = Boolean(post.work_text?.trim());
  // a text that opens with its own title, set large ({.title}), is the one that is read: the page's is kept for what reads it aloud
  const titled = kept && titledIn(post.work_text);
  return html`<article class="post post--work">
    <header class="post__head post__head--work">
      <div class="work__top">
        <h1 class="post__title post__title--text post__title--work${titled && " visually-hidden"}">
          ${found ? html`<a href="${found}" rel="noopener noreferrer" title="Where it is to be found">${post.title}</a>` : post.title}
        </h1>
        ${(by || acts.length > 0) &&
        html`<div class="work__side">
          ${by && html`<p class="work__by">${by}</p>`} ${acts.length > 0 && html`<p class="work__acts">${acts}</p>`}
        </div>`}
      </div>
      ${annotation(post.body)}
      ${places.length > 0 &&
      html`<ul class="work__links" aria-label="Where it is to be found">
        ${places.map((href) => html`<li><a href="${href}" rel="noopener noreferrer">${linkSaid(href)}</a></li>`)}
      </ul>`}
    </header>
    ${/* the work itself, where it is kept here whole: read as a piece is */ ""}
    ${kept && html`<div class="prose work__text" data-article>${raw(renderPost(post.work_text, { captions: false }))}</div>`}
    ${/* a PDF is set out only where the work has no text here: under a text it would be the same thing twice */ ""}
    ${paper &&
    !kept &&
    html`<div class="paper">
      ${/* (it opens at the width of its box, with the list of its pages put away: a browser's own reader is asked for that in the address) */ ""}
      <iframe class="paper__sheet" src="${paper.href}#navpanes=0&amp;pagemode=none&amp;view=FitH" title="${post.title} (PDF)" loading="lazy"></iframe>
      <p class="paper__open"><a href="${paper.href}" target="_blank" rel="noopener">Open the PDF</a></p>
    </div>`}
    ${/* nothing of the work is kept here yet: the place its PDF would have is held, faintly, and is the way to add one for those who may */ ""}
    ${!paper &&
    !kept &&
    (mayEdit
      ? html`<a class="paper-place" href="/p/${post.id}/edit"><span>Add a PDF</span></a>`
      : html`<p class="paper-place"><span>No PDF yet</span></p>`)}
  </article>`;
}

export function postPage({
  session,
  post,
  threads,
  commentaries = [],
  linkedFrom = [],
  numbers = false,
  error,
  draftNote,
  draftReply,
  draftEdit,
}) {
  const draft = post.status === "draft";
  // those who edit change anything; those who publish, what is theirs
  const mayEdit = may(session, "edit") || (session.user.id === post.author_id && may(session, "write"));
  const work = post.kind === "work";
  if (work)
    return page({
      title: post.title,
      session,
      width: "piece",
      current: "work",
      // a work that is kept here whole has its contents as a piece has, where its text has sections
      scripts: scriptsFor(post.work_text),
      main: html`${workArticle({ post, mayEdit, numbers })} ${pieceFoot(session)}`,
    });

  // the margins of a piece, and the commentaries that answer it, are put away with a switch
  const margins = config.margins;
  const writes = margins && may(session, "write");
  const context = { session, post, draftReply, draftEdit, error };
  // what stands under the title: how far along it is, until it is published, and what marks it.
  // When it was written is not said, of this or of any piece; nor that it is the Claims, whose page is as any piece's is.
  const meta = [
    draft && html`<span>${stageName(post)}</span>`,
    config.versions &&
      post.version > 1 &&
      html`<span
        ><a href="/p/${post.id}/history">Version ${post.version}</a>, revised
        ${raw(timeTag(post.revised_at))}</span
      >`,
    config.canon && Boolean(post.canon) && html`<a class="tag tag--canon" href="/canon">Canon</a>`,
    Boolean(post.missionaria) && may(session, "edit") && html`<span class="tag tag--quiet">Missionaria</span>`,
  ].filter(Boolean);
  const acts = pieceActs({ post, mayEdit, numbers });
  // a piece's title is set as its text is, in bold at the head of the column, as a title typed at the top of
  // the text itself would be; and where one was typed there, that is the one that is read
  const said = opensWithTitle(post) || titledIn(post.body);
  // the letter after a title is for those who edit, and nobody else is shown it
  const hand = post.hand && may(session, "edit") && html`<sup class="hand">${post.hand}</sup>`;
  return page({
    title: named(post.title, post.body),
    session,
    // a piece is read to the measure it was written at, which is wider than other pages are
    width: "piece",
    current: "post",
    // its contents, where it has sections, are made on the page from the headings in it
    scripts: scriptsFor(post.body),
    main: html`
      <article class="post post--text">
        <header class="post__head">
          ${answers(post)}
          <div class="work__top">
            ${post.title &&
            html`<h1 class="post__title post__title--text${said && " visually-hidden"}">${post.title}${hand}</h1>`}
            ${acts.length > 0 && html`<p class="work__acts">${acts}</p>`}
          </div>
          ${meta.length > 0 && html`<p class="post__meta">${meta}</p>`}
        </header>
        <div class="prose" data-article data-post="${post.id}" data-version="${post.version ?? ""}">
          ${raw(renderPost(post.body, { initial: config.dropcaps && Boolean(post.title) }))}
        </div>
      </article>

      ${margins && !draft && html`<div class="flourish" aria-hidden="true"></div>`}

      ${margins &&
      !draft &&
      (commentaries.length > 0 || writes) &&
      html`<section class="related" id="commentaries" aria-labelledby="commentaries-title">
        <h2 class="section-title" id="commentaries-title">Commentaries</h2>
        ${commentaries.length > 0
          ? html`<ul class="index">
                ${commentaries.map(listed)}
              </ul>
              ${writes && html`<p class="related__more"><a href="/write?on=${post.id}">Write a commentary</a></p>`}`
          : html`<p class="related__more">
              None yet. <a href="/write?on=${post.id}">Write a commentary</a>: a longer answer, set out as an
              article of its own.
            </p>`}
      </section>`}
      ${linkedFrom.length > 0 &&
      html`<section class="related" id="linked-from" aria-labelledby="linked-from-title">
        <h2 class="section-title" id="linked-from-title">Linked from</h2>
        <ul class="index">
          ${linkedFrom.map(listed)}
        </ul>
      </section>`}

      ${/* the margin opens once a piece is published. Before that there is nothing in it and it is not shown; what was written in the margin of a piece since taken back is still there to be seen to */ ""}
      ${margins &&
      (!draft || threads.length > 0) &&
      html`<section class="notes" id="notes" aria-labelledby="notes-title">
        <h2 class="section-title" id="notes-title">Margin notes</h2>
        ${threads.length > 0
          ? html`<ol class="notes__list">
              ${threads.map((note, i) => thread(note, i + 1, context))}
            </ol>`
          : html`<p class="empty empty--notes">No margin notes yet.</p>`}
        ${!draft &&
        html`<form class="form note-form" id="add-note" method="post" action="/p/${post.id}/notes">
          ${csrfField(session)}
          <input type="hidden" name="quote" value="${draftNote?.quote || ""}" />
          <input type="hidden" name="pos" value="${draftNote?.pos ?? ""}" />
          ${draftNote && notice(error)}
          <label for="note-body">Add a margin note</label>
          <p class="hint">
            <span data-quote-hint>To write about a particular passage, select it in the text above first.</span>
            Type <code>@</code> to tag another member.
          </p>
          <div class="note-form__quote" data-quote-preview hidden>
            <blockquote class="note__quote"></blockquote>
            <button class="link link--quiet" type="button" data-quote-clear>Detach passage</button>
          </div>
          <textarea
            id="note-body"
            name="body"
            rows="4"
            maxlength="${config.maxNoteLength}"
            data-suggest="people"
            required
          >${draftNote?.body || ""}</textarea>
          <button class="button" type="submit">Add note</button>
        </form>`}
      </section>`}
      ${pieceFoot(session)}
    `,
  });
}

/* ----------------------------------------------------------------- write */

/*
 * The editor's buttons. A button says what it does by showing it: the ways a
 * paragraph can be set are each drawn as they will look, and the lists and the
 * quotation have a small picture of themselves. The script gives each its work.
 */
const drawn = (paths, title) =>
  html`<svg class="tool__icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
    ${title && html`<title>${title}</title>`}${raw(paths)}
  </svg>`;

const ICONS = {
  undo: drawn('<path d="M7.5 4.5 3.5 8.5l4 4" /><path d="M4 8.5h7.5a4.5 4.5 0 0 1 0 9H9" />'),
  redo: drawn('<path d="m12.5 4.5 4 4-4 4" /><path d="M16 8.5H8.5a4.5 4.5 0 0 0 0 9H11" />'),
  list: drawn(
    '<circle class="tool__dot" cx="3.5" cy="5" r="1.4" /><circle class="tool__dot" cx="3.5" cy="10" r="1.4" /><circle class="tool__dot" cx="3.5" cy="15" r="1.4" /><path d="M8 5h9M8 10h9M8 15h9" />'
  ),
  numbered: drawn(
    '<text class="tool__figure" x="1" y="7">1</text><text class="tool__figure" x="1" y="12.5">2</text><text class="tool__figure" x="1" y="18">3</text><path d="M8 5h9M8 10h9M8 15h9" />'
  ),
  quote: drawn('<path class="tool__bar" d="M3.5 3.5v13" /><path d="M8 6h9M8 10h9M8 14h6" />'),
  remark: drawn('<path d="M3.5 4.5h13v9h-6.2l-3.8 3v-3h-3z" /><path d="M7 8h6M7 10.6h4" />'),
  link: drawn('<path d="M8.6 11.4a3.3 3.3 0 0 0 4.7 0l2.6-2.6a3.3 3.3 0 0 0-4.7-4.7l-1.2 1.2" /><path d="M11.4 8.6a3.3 3.3 0 0 0-4.7 0l-2.6 2.6a3.3 3.3 0 0 0 4.7 4.7l1.2-1.2" />'),
  // a picture in its frame, for adding one
  picture: drawn('<path d="M3.5 4.5h13v11h-13z" /><path d="m3.8 13.6 3.5-3.5 2.8 2.8 2-2 4.1 4.1" /><circle class="tool__dot" cx="7.3" cy="7.6" r="1.1" />'),
  // lines set to the left, to the middle and to the right, for which side of the column a picture is put to
  left: drawn('<path d="M3 4.5h14M3 8.2h8.5M3 11.9h14M3 15.6h8.5" />'),
  centre: drawn('<path d="M3 4.5h14M5.75 8.2h8.5M3 11.9h14M5.75 15.6h8.5" />'),
  right: drawn('<path d="M3 4.5h14M8.5 8.2H17M3 11.9h14M8.5 15.6H17" />'),
};

/* the three places across the column a picture can be put, as the buttons that put it there say them */
const SIDES = [
  ["left", "Left"],
  ["centre", "Centre"],
  ["right", "Right"],
];

/* how a paragraph can be set, each shown in the menu as it will look on the page */
const STYLES = [
  ["text", "Normal text", html`<span class="sample sample--text">Normal text</span>`],
  ["title", "Large heading", html`<span class="sample sample--title">Large heading</span>`],
  ["heading", "Heading", html`<span class="sample sample--heading">Heading</span>`],
  ["subheading", "Small heading", html`<span class="sample sample--subheading">Small heading</span>`],
  ["quote", "Quotation", html`<span class="sample sample--quote">A quotation, set apart from your own words</span>`],
  [
    "list",
    "List",
    html`<span class="sample sample--list"><span>A list</span><span>of things</span></span>`,
  ],
  [
    "numbered",
    "Numbered list",
    html`<span class="sample sample--list sample--numbered"><span>A numbered list</span><span>of things in order</span></span>`,
  ],
];

/* what the editor can show: the page as it will look, the marks that make it, or how it will be read */
const VIEWS = [
  ["page", "Page", "Write on the page as it will look"],
  ["write", "Plain text", "Write the same thing as plain text, with its marks"],
  ["preview", "Preview", "See it as it will be read"],
  ["both", "Side by side", "Plain text, with the preview beside it"],
];

const tool = ([name, label, title, key]) =>
  html`<button class="tool" type="button" data-do="${name}" title="${title}" aria-label="${title}" ${key && raw(`data-key="${key}"`)}>
    ${label}
  </button>`;

const pictured = (name, title) =>
  html`<button class="tool tool--pictured" type="button" data-do="${name}" title="${title}" aria-label="${title}" aria-pressed="false">
    ${ICONS[name]}
  </button>`;

/**
 * Where a long text is written. Without the script it is a plain box that
 * takes the text with its marks. With it, the box gives way to a page that
 * is written on as it will look, under a row of buttons; the box is still
 * there, kept in step with the page, and is what the form sends. The form it
 * stands in is marked data-editor="some name", under which unsaved writing is
 * kept in the browser, and has a field called "title" above it. Under the
 * page there is nothing but, when something goes wrong, the word of it.
 * `needed` says the text cannot be left empty; a piece that is so far only
 * its title can. `name` is what the form calls the text, where it is not
 * its body: the form a work is added with has an annotation for that.
 *
 * A link to a web page is made from the bar, beside bold and italic. The
 * other buttons that put something into the text (another article, a
 * picture, a formula, a diagram) and the list of what the editor can show
 * are put away (EDITOR_TOOLS): they are still part of the bar, which the
 * script counts on, and are not shown. What they made is still written by
 * its marks, and is drawn as it was.
 */
export function editorField({ body = "", rows = 18, needed = true, remarks = null, name = "body" }) {
  const away = !config.editorTools && raw("hidden");
  return html`<div class="editor" data-view="write">
      <div class="editor__bar" role="toolbar" aria-label="Formatting" hidden>
        <span class="editor__group">
          <button class="tool tool--pictured" type="button" data-do="undo" title="Undo" aria-label="Undo" data-key="Z">${ICONS.undo}</button>
          <button class="tool tool--pictured" type="button" data-do="redo" title="Redo" aria-label="Redo">${ICONS.redo}</button>
        </span>
        <span class="editor__group menu">
          <button class="tool tool--menu" type="button" data-opens="styles" aria-haspopup="true" aria-expanded="false" title="How this paragraph is set">
            <span data-style-name>Normal text</span>
          </button>
          <span class="menu__list menu__list--styles" id="styles" role="menu" aria-label="How this paragraph is set" hidden>
            ${STYLES.map(
              ([name, label, sample]) =>
                html`<button class="menu__item" type="button" role="menuitemradio" aria-checked="false" data-do="${name}" data-style="${name}" aria-label="${label}">${sample}</button>`
            )}
          </span>
        </span>
        <span class="editor__group">${tool(["bold", html`<b>B</b>`, "Bold", "B"])} ${tool(["italic", html`<i>I</i>`, "Italic", "I"])}</span>
        ${/* what is put into the text, as in a document written anywhere else: a link, a comment on what is selected, a picture */ ""}
        <span class="editor__group">
          <button class="tool tool--pictured" type="button" data-do="link" title="Insert link" aria-label="Insert link" data-key="K">${ICONS.link}</button>
          ${remarks !== null &&
          html`<button class="tool tool--pictured tool--count" type="button" data-remark title="Comment on what is selected" aria-label="Comments" aria-expanded="false">
            ${ICONS.remark}<span class="tool__count" data-remark-count>${remarks || ""}</span>
          </button>`}
          <button class="tool tool--pictured" type="button" data-do="picture" title="Add pictures from this device" aria-label="Add pictures">${ICONS.picture}</button>
        </span>
        ${/* which side of the column a picture stands at: for the picture that was pressed, and for nothing until one is */ ""}
        <span class="editor__group editor__sides" role="group" aria-label="Where the picture stands">
          ${SIDES.map(
            ([side, label]) =>
              html`<button class="tool tool--pictured" type="button" data-do="${side}" data-side="${side}" title="${label}: press a picture first" aria-label="Put the picture at the ${label.toLowerCase()}" aria-pressed="false" disabled>
                ${ICONS[side]}
              </button>`
          )}
        </span>
        <span class="editor__group">
          ${pictured("list", "List")} ${pictured("numbered", "Numbered list")} ${pictured("quote", "Quotation")}
        </span>
        <span class="editor__group editor__inserts" ${away}>
          ${tool(["article", "Article", "Link to another article here"])}
          ${tool(["formula", "Formula", "A formula"])}
          ${tool(["diagram", "Diagram", "A diagram, drawn from LaTeX (TikZ)"])}
        </span>
        <span class="editor__group editor__views menu" ${away}>
          <button class="tool tool--menu" type="button" data-opens="views" aria-haspopup="true" aria-expanded="false" title="What the editor shows">
            <span data-view-name>Page</span>
          </button>
          <span class="menu__list menu__list--views" id="views" role="menu" aria-label="What the editor shows" hidden>
            ${VIEWS.map(
              ([name, label, words]) =>
                html`<button class="menu__item${name === "both" && " editor__both"}" type="button" role="menuitemradio" aria-checked="false" data-show="${name}">
                  <span class="menu__name">${label}</span><span class="menu__words">${words}</span>
                </button>`
            )}
          </span>
        </span>
      </div>
      <div class="editor__panes">
        <div class="editor__page prose" data-page role="textbox" aria-multiline="true" aria-label="Text" data-placeholder="Write here…" spellcheck="true" hidden></div>
        <textarea id="${name}" name="${name}" rows="${rows}" data-suggest="people articles" ${needed && raw("required")}>${body}</textarea>
        <div class="editor__preview post" data-preview hidden>
          <p class="rubric editor__label">Preview</p>
          <h2 class="post__title" data-preview-title hidden></h2>
          <div class="prose" aria-label="Preview" aria-live="polite"></div>
        </div>
      </div>
      <p class="editor__foot" hidden><span data-status role="status"></span></p>
      <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml" multiple hidden data-pictures data-most="${config.maxUploadBytes}" />
    </div>`;
}

/**
 * The things that are simply so or not so of a piece, each a box to tick with its name and nothing more. The last two
 * are asked of a work alone: that it is one of the founding texts, which the drawing of the foundations then sets in a
 * lit frame under a star, about the middle; and where it stands in the order those are read in, a number, which is
 * written before its title there as a Roman numeral.
 */
export const curationChecks = (v, { work = false } = {}) =>
  html`<div class="checks">
    <label class="check"><input type="checkbox" name="show_tell" value="1" ${v.showTell && raw("checked")} /> <span>Show and Tell</span></label>
    <label class="check"><input type="checkbox" name="missionaria" value="1" ${v.missionaria && raw("checked")} /> <span>Missionaria</span></label>
    ${work &&
    html`<input type="hidden" name="foundational_asked" value="1" />
      <label class="check" title="One of the founding texts: on the Foundations its title stands in a lit frame, under a star"
        ><input type="checkbox" name="foundational" value="1" ${v.foundational && raw("checked")} /> <span>Foundational</span></label
      >
      <label class="check check--number" title="Where a founding text stands in the order they are read in: 1 for the first. On the Foundations it is written before the title, as I, II, III"
        ><span>Reading order</span> <input type="text" name="reading" value="${v.reading ?? ""}" inputmode="numeric" maxlength="2" size="2" autocomplete="off" aria-describedby="reading-said" />
        <span class="check__said" id="reading-said">of a founding text: 1 is read first</span></label
      >`}
  </div>`;

/** what a piece has had said of it on the corpus, as a form begins with it */
export const curationOf = (post) => ({
  hand: post?.hand || "",
  layer: post?.layer || "apocrypha",
  showTell: Boolean(post?.show_tell),
  missionaria: Boolean(post?.missionaria),
  foundational: Boolean(post?.foundational),
  reading: post?.reading ?? null,
});

/* who made a comment, said as simply as can be: the first of their names, and its first letter in a round mark before it */
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";
const whoMark = (name) => html`<span class="remark__mark" aria-hidden="true">${[...firstName(name)][0]?.toUpperCase() || "·"}</span>`;

/** one comment: who made it, what can be done with it, the words it is about and what it says; when it was made is not said */
const remark = (session, each) =>
  html`<li class="remark${each.resolved_at && " is-resolved"}" id="comment-${each.id}">
    <div class="remark__head">
      <p class="remark__who">
        ${whoMark(each.author_name)}
        <strong>${firstName(each.author_name) || "A former member"}</strong>
        ${each.resolved_at && html`<span class="remark__state">Resolved</span>`}
      </p>
      <div class="remark__acts">
        <form method="post" action="/comments/${each.id}/resolve">
          ${csrfField(session)}
          <button class="link link--quiet" type="submit" name="to" value="${each.resolved_at ? "open" : "resolved"}">
            ${each.resolved_at ? "Reopen" : "Resolve"}
          </button>
        </form>
        ${(session.user.role === "admin" || session.user.id === each.user_id) &&
        html`<form method="post" action="/comments/${each.id}/remove">
          ${csrfField(session)}
          <button class="link link--quiet" type="submit" data-confirm="Delete this comment?">Delete</button>
        </form>`}
      </div>
    </div>
    ${each.quote && html`<blockquote class="note__quote remark__quote">${each.quote}</blockquote>`}
    <div class="remark__body">
      ${each.body.split(/\n{2,}/).map((paragraph) => html`<p>${raw(escapeHtml(paragraph).replace(/\n/g, "<br>"))}</p>`)}
    </div>
  </li>`;

/** the comments of a piece, as a list; the page asks for it again whenever one of them changes */
export const remarkList = ({ session, remarks }) =>
  remarks.length > 0
    ? html`<ol class="remarks__list" data-count="${remarks.filter((each) => !each.resolved_at).length}">
        ${remarks.map((each) => remark(session, each))}
      </ol>`
    : html`<p class="empty empty--remarks" data-count="0">No comments yet.</p>`;

/**
 * What those who edit say to one another about a piece, under the page it is edited on: with the
 * script, a panel at the side of the page that the button in the bar opens. No member reads it.
 */
const remarksSection = ({ session, post, remarks }) =>
  html`<section class="remarks" id="comments" data-remarks aria-labelledby="remarks-title">
    <div class="remarks__head">
      <h2 class="section-title" id="remarks-title">Comments</h2>
      <button class="link link--quiet remarks__close" type="button" data-remarks-close hidden>Close</button>
    </div>
    <p class="hint remarks__hint">Internal only</p>
    <div data-remarks-list>${remarkList({ session, remarks })}</div>
    ${/* the comment that is being written: a card as the others are, with whose it will be at its head */ ""}
    <form class="form remark-form" method="post" action="/p/${post.id}/comments">
      ${csrfField(session)}
      <input type="hidden" name="quote" value="" />
      <p class="remark__who">${whoMark(session.user.name)} <strong>${firstName(session.user.name)}</strong></p>
      <div class="remark-form__quote" data-remark-quote hidden>
        <blockquote class="note__quote"></blockquote>
        <button class="link link--quiet" type="button" data-remark-clear>Detach passage</button>
      </div>
      <label class="visually-hidden" for="remark-body">Add a comment</label>
      <textarea id="remark-body" name="body" rows="1" maxlength="${MOST_REMARK}" placeholder="Comment or mention others with @" data-suggest="people" required></textarea>
      <p class="remark-form__foot">
        <span class="remark-form__status" data-remark-status role="status"></span>
        <button class="remark-form__cancel" type="reset" data-remark-cancel>Cancel</button>
        <button class="remark-form__send" type="submit">Comment</button>
      </p>
    </form>
  </section>`;

/** as long as an internal comment may be */
export const MOST_REMARK = 4000;

/**
 * Writing something new, or with `post` changing what was written. With `on`,
 * the new post is a commentary on that one. It is written on a page of the
 * size and proportions of a sheet of paper. The Claims piece is written as
 * every piece is: its claims are the bullets of its text, and there is
 * nothing more to say of it here.
 *
 * Those who edit say which category a piece is of. One written here is of
 * the apocrypha. Saying it is a Foundation moves it to the foundations,
 * where it is a work and holds no text: of a new piece, the form for a work
 * is gone to; of one that is there, saving asks first, if the move would
 * leave anything behind. A piece is not moved back.
 */
export function writePage({ session, post, on, values, error, remarks = null }) {
  const editing = Boolean(post);
  const v = { title: post?.title || "", body: post?.body || "", summary: "", ...curationOf(post), ...values };
  const published = post?.status === "published";
  const edits = may(session, "edit");
  const heading = editing ? "Edit" : on ? "Write a commentary" : "New Piece";
  const back = editing ? `/p/${post.id}` : on ? `/p/${on.id}` : "/";
  // a commentary goes with the piece it answers, and is not asked which layer it is of
  const commentary = Boolean(on || post?.parent_id);
  return page({
    title: heading,
    session,
    width: "desk",
    current: "write",
    scripts: remarks ? ["markdown", "editor", "remarks"] : ["markdown", "editor"],
    math: true,
    main: html`
      <h1 class="page-title page-title--form">${heading}</h1>
      ${on &&
      html`<p class="answers answers--lead">
        On <a href="/p/${on.id}">${named(on.title, on.body)}</a>
      </p>`}
      ${editing && answers(post)}
      <form
        class="form compose compose--piece"
        method="post"
        action="${editing ? `/p/${post.id}/edit` : "/write"}"
        data-editor="${editing ? `p${post.id}` : on ? `on${on.id}` : "new"}"
      >
        ${csrfField(session)} ${on && html`<input type="hidden" name="on" value="${on.id}" />`}
        ${editing && html`<input type="hidden" name="base" value="${post.updated_at}" />`} ${notice(error)}
        <div class="compose__titles">
          <div class="compose__title">
            <label for="title">Title</label>
            <input id="title" name="title" value="${v.title}" maxlength="200" autocomplete="off" />
          </div>
          ${edits &&
          html`<div class="compose__hand">
            <label for="hand">Superscript</label>
            <input id="hand" name="hand" value="${v.hand}" maxlength="2" autocomplete="off" autocapitalize="characters" spellcheck="false" />
          </div>`}
          ${/* which category it is of: what is written here is of the apocrypha, until its keeper moves it to the foundations */ ""}
          ${edits &&
          !commentary &&
          html`<div class="compose__layer">
            <label for="layer">Category</label>
            ${/* a new piece said to be a Foundation is a work to be added to them: the script goes to the form for that */ ""}
            <select id="layer" name="layer" ${!editing && raw('data-leads="/submit"')}>
              ${CATEGORIES.map(([layer, name]) => html`<option value="${layer}" ${layer === v.layer && raw("selected")}>${name}</option>`)}
            </select>
          </div>`}
        </div>

        <label for="body">Text</label>
        ${editorField({ body: v.body, needed: false, remarks: remarks ? remarks.filter((each) => !each.resolved_at).length : null })}

        ${config.versions &&
        published &&
        html`<label for="summary">What changed</label>
          <input id="summary" name="summary" value="${v.summary}" maxlength="200" autocomplete="off" />`}

        <div class="compose__actions">
          ${published
            ? html`<button class="button button--small" type="submit" name="status" value="published">Save</button>`
            : html`<button class="button button--small" type="submit" name="status" value="published">Publish</button>
                <button class="button button--quiet button--small" type="submit" name="status" value="draft">Save</button>`}
          <a class="compose__cancel" href="${back}">Cancel</a>
        </div>
      </form>
      ${remarks && remarksSection({ session, post, remarks })}
      ${/* deleting is a form of its own, and stands at the bottom right, under what the piece is saved with */ ""}
      ${editing &&
      html`<form class="compose__delete" method="post" action="/p/${post.id}/delete">
        ${csrfField(session)}
        <button class="link link--danger" type="submit" data-confirm="Delete this post for good?">Delete this post</button>
      </form>`}
    `,
  });
}

/* -------------------------------------------------------------- versions */

export const number = (n) => n.toLocaleString("en-GB");

/** how much a version changed, in words that came in and went out */
export function wordsChanged({ added, removed }) {
  if (added === null || removed === null) return "";
  if (added === 0 && removed === 0) return "no words changed";
  return [added > 0 && `${number(added)} ${added === 1 ? "word" : "words"} added`, removed > 0 && `${number(removed)} removed`]
    .filter(Boolean)
    .join(", ");
}

const editor = (version) => html`<a href="${memberHref(version.editor_username)}">${version.editor_name}</a>`;

/** choosing any two versions to set side by side */
export const compareForm = (action, versions, from, to) => {
  const options = (chosen) =>
    versions.map((each) => html`<option value="${each.n}" ${each.n === chosen && raw("selected")}>Version ${each.n}</option>`);
  return html`<form class="compare" method="get" action="${action}">
    <label for="from">Compare</label>
    <select id="from" name="from">${options(from)}</select>
    <label for="to">with</label>
    <select id="to" name="to">${options(to)}</select>
    <button class="button button--quiet" type="submit">Compare</button>
  </form>`;
};

const restoreForm = (session, post, version) =>
  html`<form method="post" action="/p/${post.id}/restore">
    ${csrfField(session)}
    <input type="hidden" name="n" value="${version.n}" />
    <button
      class="link"
      type="submit"
      data-confirm="Put version ${version.n} back as the current text? It is saved as a new version, so nothing is lost."
    >
      Restore this version
    </button>
  </form>`;

/** every version a post has been through, newest first */
export function historyPage({ session, post, versions }) {
  const mayEdit = may(session, "edit") || session.user.id === post.author_id;
  const name = named(post.title, post.body);
  const current = (version) => version.title === post.title && version.body === post.body;
  const item = (version) => {
    const first = version.n === 1;
    const facts = [
      raw(timeTag(version.created_at, "stamp")),
      editor(version),
      first ? `${number(wordCount(version.body))} words` : wordsChanged(version),
    ].filter(Boolean);
    return html`<li class="version" id="v${version.n}">
      <p class="version__head">
        <a class="version__n" href="/p/${post.id}/v/${version.n}">Version ${version.n}</a>
        ${version.n === post.version && post.status === "published" && html`<span class="tag">Current</span>`}
      </p>
      <p class="version__meta">${facts.map((fact, i) => html`${i > 0 && " · "}${fact}`)}</p>
      ${version.summary && html`<p class="version__summary">${version.summary}</p>`}
      ${version.title !== (versions.find((each) => each.n === version.n - 1) ?? version).title &&
      html`<p class="version__summary">Title changed to “${version.title || "(none)"}”</p>`}
      <div class="version__actions">
        <a href="/p/${post.id}/v/${version.n}">Read</a>
        ${!first && html`<a href="/p/${post.id}/changes?from=${version.n - 1}&amp;to=${version.n}">What changed</a>`}
        ${mayEdit && !current(version) && restoreForm(session, post, version)}
      </div>
    </li>`;
  };
  return page({
    title: `History · ${name}`,
    session,
    main: html`
      <h1 class="page-title">History</h1>
      <p class="answers answers--lead">of <a href="/p/${post.id}">${name}</a></p>
      ${post.status === "draft" &&
      versions.length > 0 &&
      notice("This is unpublished at present. These are the versions it was published with before.", "ok")}
      ${versions.length === 0
        ? html`<p class="empty empty--notes">
            This has not been published yet. Versions are kept from the moment it is.
          </p>`
        : html`
            <p class="lede">
              Every wording this has been published with. Each can be read as it stood and compared with any
              other${mayEdit && ", and an earlier one can be put back"}.
            </p>
            <ol class="versions">
              ${versions.map(item)}
            </ol>
            ${versions.length > 2 && compareForm(`/p/${post.id}/changes`, versions, versions[0].n - 1, versions[0].n)}
          `}
    `,
  });
}

/** a post as it stood at one of its versions */
export function versionPage({ session, post, version }) {
  const latest = post.version;
  const isCurrent = version.n === latest && post.status === "published";
  return page({
    title: `Version ${version.n} · ${named(version.title, version.body)}`,
    session,
    main: html`
      <div class="notice notice--ok version-bar">
        <p>
          ${isCurrent
            ? html`This is <strong>version ${version.n}</strong>, the current one,`
            : html`This is <strong>version ${version.n}</strong> of ${latest},`}
          as saved ${raw(timeTag(version.created_at, "stamp"))} by ${editor(version)}.
          ${version.summary && html`<span class="version-bar__summary">“${version.summary}”</span>`}
        </p>
        <p class="version-bar__links">
          ${!isCurrent && html`<a href="/p/${post.id}">Read the current text</a>`}
          ${version.n > 1 &&
          html`<a href="/p/${post.id}/changes?from=${version.n - 1}&amp;to=${version.n}">What this version changed</a>`}
          ${version.n < latest &&
          html`<a href="/p/${post.id}/changes?from=${version.n}&amp;to=${latest}">What has changed since</a>`}
          <a href="/p/${post.id}/history">History</a>
        </p>
      </div>
      <article class="post">
        <header class="post__head">
          ${answers(post)}
          ${version.title && html`<h1 class="post__title">${version.title}</h1>`}
        </header>
        <div class="prose">${raw(renderPost(version.body, { initial: config.dropcaps && Boolean(version.title) }))}</div>
      </article>
      <nav class="pager" aria-label="Versions">
        ${version.n > 1
          ? html`<a href="/p/${post.id}/v/${version.n - 1}" rel="prev">Version ${version.n - 1}</a>`
          : html`<span></span>`}
        <span class="pager__where">Version ${version.n} of ${latest}</span>
        ${version.n < latest
          ? html`<a href="/p/${post.id}/v/${version.n + 1}" rel="next">Version ${version.n + 1}</a>`
          : html`<span></span>`}
      </nav>
    `,
  });
}

/* how many unchanged lines are shown either side of a change, to place it */
const CONTEXT = 2;

/** what changed between two versions of a post, set out as the text with its changes marked */
export function changesPage({ session, post, before, after, versions, diff }) {
  const name = named(post.title, post.body);
  const side = (word, version) =>
    html`<li>
      ${word} <a href="/p/${post.id}/v/${version.n}">version ${version.n}</a>,
      ${raw(timeTag(version.created_at, "stamp"))}, ${version.editor_name}
    </li>`;

  return page({
    title: `What changed · ${name}`,
    session,
    main: html`
      <h1 class="page-title">What changed</h1>
      <p class="answers answers--lead">in <a href="/p/${post.id}">${name}</a></p>
      <ul class="changes__sides">
        ${side("From", before)} ${side("to", after)}
      </ul>
      ${compareForm(`/p/${post.id}/changes`, versions, before.n, after.n)}
      ${changesShown({ before, after, diff })}
      <p class="related__more"><a href="/p/${post.id}/history">History</a></p>
    `,
  });
}

/**
 * What changed from one wording to another, as the text with what came in
 * and what went out marked in it. `before` and `after` have the titles;
 * `diff` is what changes() made of the two texts.
 */
export function changesShown({ before, after, diff }) {
  const part = ({ op, text }) =>
    op === "same" ? text : op === "del" ? html`<del>${text}</del>` : html`<ins>${text}</ins>`;
  const line = (text) => html`<p class="diff__line">${text}</p>`;
  const skipped = (n) => html`<p class="diff__skip">${n === 1 ? "1 line" : `${number(n)} lines`} unchanged</p>`;

  const blocks = diff.blocks.map((block, i) => {
    if (block.kind === "changed") return html`<div class="diff__change">${block.parts.map(part)}</div>`;
    // unchanged text is there to place the changes: keep what is beside them and fold the rest
    const lines = block.lines.filter((text) => text.trim());
    const lead = i === 0 ? 0 : CONTEXT;
    const trail = i === diff.blocks.length - 1 ? 0 : CONTEXT;
    if (lines.length <= lead + trail + 1) return lines.map(line);
    return [
      lines.slice(0, lead).map(line),
      skipped(lines.length - lead - trail),
      lines.slice(lines.length - trail).map(line),
    ];
  });
  const textChanged = diff.blocks.some((block) => block.kind === "changed");
  const titleChanged = before.title !== after.title;

  return html`<p class="changes__key">
      ${textChanged || titleChanged
        ? html`<ins>Added</ins> <del>Removed</del>
            <span>${wordsChanged(diff)}</span>`
        : "These two read the same."}
    </p>
    ${titleChanged &&
    html`<p class="diff__title">
      <span class="rubric">Title</span>
      ${before.title && html`<del>${before.title}</del>`} ${after.title && html`<ins>${after.title}</ins>`}
    </p>`}
    ${textChanged && html`<div class="diff" data-typed>${blocks}</div>`}`;
}

/* ----------------------------------------------------- one member's page */

export function memberPage({ session, person, posts, notes }) {
  const self = person.id === session.user.id;
  const written = (post) => html`<li>
    <a class="index__title" href="/p/${post.id}"
      >${post.kind === "work" ? html`<cite>${post.title}</cite>` : named(post.title, post.body, 90)}</a
    >
    ${(post.kind === "work" || post.parent_id) &&
    html`<span class="index__meta">
      ${post.kind === "work" ? byline(post) || "Foundations" : html`A commentary on ${named(post.parent_title, post.parent_opening)}`}
    </span>`}
  </li>`;
  const noted = (note) => html`<li>
    <a class="index__title" href="/p/${note.post_id}#note-${note.id}">${clip(note.body, 140)}</a>
    <span class="index__meta">
      ${note.parent_id ? "A reply on" : "A note on"} ${named(note.post_title, note.post_opening)} ·
      ${raw(timeTag(note.created_at))}
    </span>
  </li>`;
  return page({
    title: person.name,
    session,
    current: "",
    main: html`
      <h1 class="page-title page-title--member">${person.name}</h1>
      <p class="hint">
        ${!person.active && "No longer a member · "}${self ? "Others tag you" : `Tag ${person.name}`} by writing
        <code>@${person.username}</code>
        ${self && html` · <a href="/account">Preferences</a>`}
        ${/* the corpus as it is, with what this member wrote lit up in it */ ""}
        ${posts.length > 0 && html` · <a href="/corpus?by=${person.username}#apocrypha">In the corpus</a>`}
      </p>
      ${config.messages &&
      !self &&
      person.active &&
      html`<form class="member__write" method="post" action="/chat" data-start>
        ${csrfField(session)}
        <input type="hidden" name="who" value="${person.id}" />
        <button class="button button--quiet" type="submit">Send ${person.name} a message</button>
      </form>`}

      <h2 class="section-title">Writing</h2>
      ${posts.length > 0
        ? html`<ul class="index index--own">
            ${posts.map(written)}
          </ul>`
        : html`<p class="empty empty--notes">Nothing published yet.</p>`}

      ${config.margins &&
      html`<h2 class="section-title">Margin notes and replies</h2>
        ${notes.length > 0
          ? html`<ul class="index index--notes">
              ${notes.map(noted)}
            </ul>`
          : html`<p class="empty empty--notes">None yet.</p>`}`}
    `,
  });
}

/* --------------------------------------------------------------- members */

/* the members are listed where they are invited from: see views-numbers.mjs */

/** where an admin chooses what a member may do besides what every member may: with anything ticked, a sub-admin */
export function permissionsPage({ session, member }) {
  const has = held(member).map((permission) => permission.key);
  return page({
    title: `What ${member.name} may do`,
    session,
    current: "members",
    main: html`
      <h1 class="page-title">What ${member.name} may do</h1>
      <p class="hint">
        ${isSubAdmin(member) ? html`${member.name} is a sub-admin.` : html`${member.name} is a member.`} Tick
        what they are to be able to do besides what every member can. With anything ticked they are a
        sub-admin; with nothing ticked, a member like any other.
      </p>
      <form class="form" method="post" action="/members/${member.id}/permissions">
        ${csrfField(session)}
        <fieldset class="options grants">
          <legend>Permissions</legend>
          ${PERMISSIONS.map(
            ({ key, name, says }) =>
              html`<label class="grant"
                ><input type="checkbox" name="can" value="${key}" ${has.includes(key) && raw("checked")} />
                <span class="grant__name">${name}</span> <span class="grant__says">${says}</span></label
              >`
          )}
        </fieldset>
        <div class="compose__actions">
          <button class="button" type="submit">Save</button>
          <a class="compose__cancel" href="/invitations">Cancel</a>
        </div>
      </form>
      <p class="hint grants__note">
        Some things stay with the admins whatever is ticked: making and unmaking sub-admins, anything done to
        an admin or to another sub-admin, and the place of the main admin. What is saved here holds from
        ${member.name}’s next page; they need not sign in again.
      </p>
    `,
  });
}

/* --------------------------------------------------------------- account */

/* the lighting the pages can be read by, each shown as a leaf of itself: the light one is kept as "paper", which is what it was called */
const LOOKS = [
  { theme: "paper", name: "Light" },
  { theme: "night", name: "Night" },
];

/* what a member can ask to be told of: every new piece, which they are until they say otherwise, and everything added to the corpus */
const TEXTS = [
  { key: "pieces", name: "New Pieces" },
  { key: "corpus", name: "All additions, including Foundations" },
];

/**
 * A member's preferences: the lighting of the pages, their screen name,
 * their password, and what they are told of. `texts` is what they have
 * asked to be told of, as { wants, reached }: `reached` says there is a
 * number here to tell them by. How they are to be told is not settled yet,
 * and the heading says so; what they choose is kept for when it is.
 * `nameError` is what was the matter with a screen name they asked for, and
 * `username` what they typed.
 */
export function accountPage({ session, error, nameError, username, said, texts = { wants: [], reached: false } }) {
  const look = session.user.theme || "paper";
  return page({
    title: "Preferences",
    session,
    current: "account",
    main: html`
      ${/* the page is its title and one narrow run of things under it, the two together at the middle of the page */ ""}
      <div class="sheet-form sheet-form--preferences">
      <h1 class="page-title page-title--preferences">Preferences</h1>
      ${said && notice(said, "ok")}

      ${/* each part is its heading and, the same distance under it whatever the part, what is chosen or typed there */ ""}
      <div class="preferences">
      <h2 class="section-title" id="lighting">Lighting</h2>
      <form class="looks" method="post" action="/account/theme">
        ${csrfField(session)}
        ${LOOKS.map(
          ({ theme, name }) =>
            html`<button
              class="look look--${theme}"
              type="submit"
              name="theme"
              value="${theme}"
              aria-pressed="${theme === look ? "true" : "false"}"
            >
              <span class="look__leaf" aria-hidden="true"><span class="look__word">Aa</span></span>
              <span class="look__name">${name}</span>
            </button>`
        )}
      </form>

      <h2 class="section-title" id="screen-name">Screen name</h2>
      <form class="form form--small password" method="post" action="/account/name#screen-name">
        ${csrfField(session)} ${notice(nameError)}
        <label class="visually-hidden" for="username">Screen name</label>
        <input
          id="username"
          name="username"
          value="${username ?? session.user.username}"
          maxlength="32"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          required
        />
        <button class="button button--small" type="submit">Change</button>
      </form>

      <h2 class="section-title" id="password">Change password</h2>
      <form class="form form--small password" method="post" action="/account/password#password">
        ${csrfField(session)} ${notice(error)}
        <label for="current">Current</label>
        <input id="current" name="current" type="password" autocomplete="current-password" required />
        <label for="new-password">New</label>
        <input
          id="new-password"
          name="password"
          type="password"
          autocomplete="new-password"
          minlength="${config.minPasswordLength}"
          maxlength="200"
          required
        />
        <button class="button button--small" type="submit">Change</button>
      </form>

      ${/* a sister is told of nothing: what is published in the core is not hers to hear of */ ""}
      ${!isSister(session.user) &&
      html`<h2 class="section-title" id="notifications">Notifications (TBD)</h2>
      <form class="form form--small" method="post" action="/account/texts">
        ${csrfField(session)}
        ${/* set as the boxes that say what is so of a piece are, on the form it is changed with */ ""}
        <div class="checks">
          ${TEXTS.map(
            ({ key, name }) =>
              html`<label class="check"
                ><input type="checkbox" name="texts" value="${key}" ${texts.wants.includes(key) && raw("checked")} /> <span>${name}</span></label
              >`
          )}
        </div>
        ${config.texts &&
        texts.reached &&
        html`<p class="hint">Sent as a text to the number you were invited by. With neither ticked you are sent nothing.</p>`}
        <p class="form__end"><button class="button button--small" type="submit">Save</button></p>
      </form>`}
      </div>
      </div>
    `,
  });
}

/* -------------------------------------------------- a picture by itself */

/** a picture opened by itself: on a page like any other, and so under its reader's mark */
export function picturePage({ session, src }) {
  return page({
    title: "Picture",
    session,
    width: "wide",
    main: html`
      <figure class="alone">
        <img src="${src}" alt="" />
      </figure>
      <p class="alone__back"><a href="/">Back to the first page</a></p>
    `,
  });
}

/* ---------------------------------------------------------------- errors */

export function errorPage({ status, message, session }) {
  const main = html`
    <div class="lost">
      <p class="rubric">${status}</p>
      <h1 class="page-title">${message}</h1>
      <p><a href="/">Back to the first page</a></p>
    </div>
  `;
  if (session) return page({ title: String(status), session, main });
  return shell({ title: String(status), bodyClass: "bare", body: html`<main class="column">${main}</main>` });
}
