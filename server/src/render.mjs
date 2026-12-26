/*
 * Turning what was typed into what is shown.
 *
 * Posts are Markdown, with single line breaks kept, so a plain text pasted in
 * reads the way it was written. Raw HTML in a post is shown as text rather
 * than passed through, and links may only go to http, https or mailto, so
 * whatever is pasted, nothing in a post can run.
 *
 * Posts also take mathematics and drawings. `$x^2$` is a formula in the line
 * and `$$ … $$` one set out by itself, both typeset by KaTeX. A fenced block
 * marked `tikz` holds LaTeX that is drawn as a diagram; a picture standing
 * alone in a paragraph becomes a figure, with its title as the caption (which
 * a work of the foundations, kept here whole, does not show). A
 * heading that ends in `{.dropcap}` has the paragraph its section begins
 * with open on a drop capital.
 *
 * Margin notes are plain text: paragraphs, line breaks and bare links.
 *
 * Two things are understood in both. `@name`, with a member's screen name,
 * tags that member and becomes a link to their page. In posts, `[[Title]]`
 * (or `[[Title|other words]]`) becomes a link to the published article of
 * that name. Which members and articles exist, and what a diagram looks like
 * once drawn, is asked of a lookup that the server supplies; without one,
 * names are left as they were typed and diagrams as their source.
 */

import katex from "katex";
import { Marked, Renderer } from "marked";

let lookup = { post: () => null, member: () => null, drawing: () => null, origin: "" };

/**
 * Says how names are resolved from here on:
 *   post(title)     -> { id, title } of the published article of that name, or null
 *   member(name)    -> { id, username, name } of the member who signs in as that, or null
 *   drawing(source) -> { src, width, height } of a diagram that has been drawn, { error }
 *                      for one that could not be, or null for one not attempted yet
 *   origin          -> the forum's own address, so links written out in full are known as its own
 */
export function useLookup(next) {
  lookup = { ...lookup, ...next };
}

/**
 * Sets something with names resolved another way, and then puts back the way they were
 * resolved: `work` is what is set, and what it gives is given back. It is how a text is set for
 * the middle shell (src/shells.mjs), where a name leads only to what has been released there.
 * Besides the above, `next` may say:
 *   post(title)  -> the same, with `href`, where the article is to be read, if not at /p/<id>
 *   link(href)   -> where a link that leads into the forum is to lead instead, or null for one
 *                   that is to lead nowhere, and is then set as the words it was put on
 */
export function withLookup(next, work) {
  const was = lookup;
  lookup = { ...lookup, ...next };
  try {
    return work();
  } finally {
    lookup = was;
  }
}

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

const SAFE_LINK = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;
/* a picture is one from elsewhere on the web, or one uploaded here; one uploaded here may say after a # how it is to be set */
const SAFE_IMAGE =
  /^(https?:\/\/|\/media\/[A-Za-z0-9._-]+(#((w=\d{1,3}|left|right|w=\d{1,3},(left|right))(,(grid=\d{1,2}x\d{1,2}|fold=[a-z]{2,24}))?|grid=\d{1,2}x\d{1,2}|fold=[a-z]{2,24}))?$)/i;
/*
 * How a picture was left in the editor, said at the end of its address: how wide it was drawn out to, as so many
 * hundredths of the column ("#w=60"), and which side of the column it was put to, where it is not at the middle
 * ("#left", "#right"), or both ("#w=60,left"). And, last, that it is made of squares, so many across and so many
 * down ("#grid=8x7"), which the page may then move about (see public/mosaic.js); or that it is the net of a solid,
 * by the net's name ("#fold=dymaxion"), which the page may then fold up and lay flat again, or that space is to be
 * folded over it ("#fold=space") (see public/fold.js).
 */
const PLACED = /#(?:w=(\d{1,3}))?,?(left|right)?,?(?:grid=(\d{1,2})x(\d{1,2})|fold=([a-z]{2,24}))?$/i;
/* what a picture can be said to fold as: the nets public/fold.js knows how to fold up, and "space", a sheet of points
   and lines that it draws over the picture and bends until two far points of it meet */
const NETS = new Set(["dymaxion", "space"]);
/* the fewest squares a picture can be said to be made of either way, and the most */
const SQUARES = [2, 24];
const isExternal = (href) => /^https?:\/\//i.test(href);

/* a screen name as it may be typed after an @; what follows it may be the sentence's own full stop */
const HANDLE = /^[A-Za-z0-9._-]{2,}/;
const NAME_CHARACTER = /[A-Za-z0-9._@-]$/;

/** the member named at the start of `typed`, with how much of it is the name */
function memberAt(typed) {
  const run = HANDLE.exec(typed)?.[0];
  if (!run) return null;
  for (const name of new Set([run, run.replace(/[._-]+$/, "")])) {
    if (name.length < 2 || name.length > 32) continue;
    const member = lookup.member(name);
    if (member) return { member, length: name.length };
  }
  return null;
}

const mentionLink = (member) =>
  `<a class="mention" href="/m/${encodeURIComponent(member.username)}">@${escapeHtml(member.name)}</a>`;

/* ------------------------------------------- formulas, diagrams, figures */

/* while an excerpt is being made, formulas stay as typed and pictures and diagrams are left out */
let plain = false;

/* while a text is being set whose pictures stand with nothing under them: a caption stays in the text, where it was written, and is not set */
let uncaptioned = false;

/*
 * While a text is being set out for the editor's page, whatever is more than
 * words is held whole: a formula, a diagram, a picture, a table, a tag, a link
 * to an article. Each is wrapped in an element that cannot be typed in and
 * that carries, as data-md, exactly what was written to make it, so that the
 * page can be turned back into the text without any of it being guessed at.
 */
let editing = false;

function held(source, markup, kind, { block = false } = {}) {
  if (!editing) return markup;
  const tag = block ? "div" : "span";
  const md = block ? source.replace(/^\n+|\s+$/g, "") : source;
  return `<${tag} class="held held--${kind}" contenteditable="false" data-md="${escapeHtml(md)}">${markup}</${tag}>${block ? "\n" : ""}`;
}

/* a formula in the line: "$" hard against what it encloses, so that "$5 and $10" is left alone */
const FORMULA = /^\$\$([^\n$]+?)\$\$|^\$(?![\s$])((?:\\[^\n]|[^\\$\n])+?)(?<!\s)\$(?!\d)/;
const FORMULA_BLOCK = /^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/;

/** `tex` typeset by KaTeX; `display` sets it large and centred, `block` on lines of its own */
function formula(tex, { display = false, block = false } = {}) {
  if (plain) return escapeHtml(tex);
  const set = katex.renderToString(tex, {
    displayMode: display,
    throwOnError: false,
    errorColor: "#8b3048",
    strict: "ignore",
    trust: false,
    maxSize: 40,
    maxExpand: 1000,
  });
  return block ? `<div class="math">${set}</div>\n` : set;
}

/* the fenced blocks that are drawn rather than shown */
const DIAGRAM = new Set(["tikz", "tikzcd", "diagram"]);

/** what a fenced block is marked as, and anything written after that on its opening line */
function fence(lang = "") {
  const [kind = "", ...rest] = lang.trim().split(/\s+/);
  return { kind: kind.toLowerCase(), caption: rest.join(" ") };
}

const caption = (text) => (text ? `<figcaption>${escapeHtml(text)}</figcaption>` : "");

/*
 * What a heading may end in, to say something of its section: "## Of Gardens {.dropcap}", that it opens on a drop
 * capital; "## Of Gardens {.unseen}", that the heading itself is not shown, and is there for the contents of the
 * piece and for whoever has the page read aloud; or both, "{.unseen .dropcap}". And "# Of Gardens {.title}", at the
 * head of a text, that this is its title, to be set large over it (the page then does not show its own: see
 * titledIn). What is asked is not shown, other than on the editor's page, where everything is as it was typed.
 */
const ASKED = /\s*\{((?:\s*\.(?:dropcap|unseen|title))+)\s*\}\s*$/;

/** whether a text opens with a heading that says it is its title */
export const titledIn = (body) => /^\s*#{1,3}[ \t]+\S[^\n]*\{[^{}\n]*\.title\b[^{}\n]*\}[ \t]*(\n|$)/.test(String(body || ""));

/** a LaTeX diagram: the drawing if there is one, and otherwise its source with what is the matter */
function diagram(source, words) {
  if (plain) return "";
  const drawing = lookup.drawing(source);
  if (drawing?.src) {
    const attrs = [
      `src="${escapeHtml(drawing.src)}"`,
      `width="${drawing.width}"`,
      `height="${drawing.height}"`,
      `alt="${escapeHtml(words || `A diagram drawn from LaTeX: ${clip(source, 240)}`)}"`,
    ];
    return `<figure class="figure figure--diagram"><img ${attrs.join(" ")} loading="lazy">${caption(words)}</figure>\n`;
  }
  const matter = drawing?.error ? `This diagram could not be drawn. ${drawing.error}` : "This diagram has not been drawn yet.";
  return `<figure class="figure figure--undrawn"><pre><code>${escapeHtml(source)}</code></pre>${caption(matter)}</figure>\n`;
}

/** what a picture's address says of how it was left: its address without that, how wide, which side, and the squares it is made of or the net it is */
function placed(href) {
  const said = SAFE_IMAGE.test(href) && /^\/media\//i.test(href) ? PLACED.exec(href) : null;
  if (!said || said[0] === "") return { src: href, width: null, side: null, grid: null, fold: null };
  const squares = [said[3], said[4]].map(Number);
  return {
    src: href.slice(0, said.index),
    width: said[1] ? Math.min(100, Math.max(5, Number(said[1]))) : null,
    side: said[2] ? said[2].toLowerCase() : null,
    grid: said[3] && squares.every((n) => n >= SQUARES[0] && n <= SQUARES[1]) ? squares.join("x") : null,
    fold: said[5] && NETS.has(said[5].toLowerCase()) ? said[5].toLowerCase() : null,
  };
}

function picture({ href, text }) {
  // a picture that was sized is set that wide, whatever its own size: one that was not is as large as it is, and no wider than the column
  const { src, width } = placed(href);
  const attrs = [`src="${escapeHtml(src)}"`, `alt="${escapeHtml(text)}"`];
  if (width) attrs.push(`style="width:${width}%"`);
  return `<img ${attrs.join(" ")} loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
}

const marked = new Marked({ gfm: true, breaks: true });

marked.use({
  extensions: [
    {
      name: "formulaBlock",
      level: "block",
      start: (src) => src.match(/(?:^|\n) {0,3}\$\$/)?.index,
      tokenizer(src) {
        const match = FORMULA_BLOCK.exec(src);
        if (!match?.[1].trim()) return;
        return { type: "formulaBlock", raw: match[0], tex: match[1].trim() };
      },
      renderer: ({ tex, raw }) => held(raw, formula(tex, { display: true, block: true }), "formula", { block: true }),
    },
    {
      name: "formula",
      level: "inline",
      start: (src) => src.indexOf("$"),
      tokenizer(src) {
        const match = FORMULA.exec(src);
        if (!match) return;
        return { type: "formula", raw: match[0], tex: match[1] ?? match[2], display: match[1] !== undefined };
      },
      renderer: ({ tex, display, raw }) => held(raw, formula(tex, { display }), "formula"),
    },
  ],
  hooks: {
    // a formula's own stars and underscores are not emphasis
    emStrongMask: (src) =>
      src.replace(/\$\$[^\n$]+?\$\$|\$(?![\s$])(?:\\[^\n]|[^\\$\n])+?(?<!\s)\$(?!\d)/g, (found) => "a".repeat(found.length)),
  },
});

marked.use({
  extensions: [
    {
      name: "wikilink",
      level: "inline",
      start: (src) => src.indexOf("[["),
      tokenizer(src) {
        if (this.lexer.state.inLink) return;
        const match = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/.exec(src);
        const ref = match?.[1].replace(/\s+/g, " ").trim();
        if (!ref) return;
        return { type: "wikilink", raw: match[0], ref, label: match[2]?.trim() || "" };
      },
      renderer({ ref, label, raw }) {
        const target = lookup.post(ref);
        const shown = target
          ? `<a class="wikilink" href="${escapeHtml(target.href ?? `/p/${target.id}`)}">${escapeHtml(label || target.title)}</a>`
          : // (where it is not to be let on whether there is such a piece, the name is words and nothing more)
            lookup.plain
            ? escapeHtml(label || ref)
            : `<span class="wikilink wikilink--missing" title="There is no article by this name yet">${escapeHtml(label || ref)}</span>`;
        return held(raw, shown, "article");
      },
    },
    {
      name: "mention",
      level: "inline",
      start: (src) => src.indexOf("@"),
      tokenizer(src, tokens) {
        if (src[0] !== "@" || this.lexer.state.inLink) return;
        // an @ in the middle of a word is an address, not a tag
        const before = tokens.at(-1);
        if (before?.type === "text" && NAME_CHARACTER.test(before.raw)) return;
        const found = memberAt(src.slice(1));
        if (!found) return;
        return { type: "mention", raw: src.slice(0, found.length + 1), member: found.member };
      },
      renderer: ({ member, raw }) => held(raw, mentionLink(member), "member"),
    },
  ],
});

marked.use({
  renderer: {
    html({ text, block, raw }) {
      return block ? held(raw, `<p>${escapeHtml(text.trim())}</p>\n`, "source", { block: true }) : escapeHtml(text);
    },
    // the page's h1 is the post's title, so headings in the text start at h2
    heading({ tokens, depth }) {
      const level = Math.min(depth + 1, 4);
      const text = this.parser.parseInline(tokens);
      const asked = !editing && ASKED.exec(text);
      if (!asked) return `<h${level}>${text}</h${level}>\n`;
      const unseen = asked[1].includes(".unseen");
      const title = asked[1].includes(".title");
      // a heading that is not shown is no part of what the text says, where only its words are wanted; nor is its title
      if ((unseen || title) && plain) return "";
      // (a drop capital is marked here, and acted on once the whole text is set and what follows the heading is known)
      const opens = asked[1].includes(".dropcap") && !plain;
      const named = [unseen && "unseen", title && "title"].filter(Boolean).join(" ");
      return `<h${level}${named ? ` class="${named}"` : ""}${opens ? " data-opens" : ""}>${text.replace(ASKED, "")}</h${level}>\n`;
    },
    link({ href: written, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!SAFE_LINK.test(written || "")) return text;
      // a link into the forum may be made to lead elsewhere, or nowhere, for whoever this is set for (see withLookup)
      const href = lookup.link ? lookup.link(written) : written;
      if (!href) return text;
      const attrs = [`href="${escapeHtml(href)}"`];
      if (title) attrs.push(`title="${escapeHtml(title)}"`);
      if (isExternal(href)) attrs.push(`rel="noopener noreferrer"`);
      return `<a ${attrs.join(" ")}>${text}</a>`;
    },
    image(token) {
      if (!SAFE_IMAGE.test(token.href || "")) return escapeHtml(token.text);
      return plain ? "" : held(token.raw, picture(token), "picture");
    },
    // a picture in a paragraph of its own is a figure, and its title the caption
    paragraph({ tokens }) {
      const only = tokens.length === 1 && tokens[0].type === "image" ? tokens[0] : null;
      if (!only || !SAFE_IMAGE.test(only.href || "")) return false;
      if (plain) return "";
      // (it stands at the middle of the column unless it was put to one side of it)
      const { side, grid, fold } = placed(only.href);
      const said = `class="figure${side ? ` figure--${side}` : ""}${grid ? " figure--grid" : ""}${fold ? " figure--fold" : ""}"${grid ? ` data-grid="${grid}"` : ""}${fold ? ` data-fold="${fold}"` : ""}`;
      return held(only.raw, `<figure ${said}>${picture(only)}${uncaptioned ? "" : caption(only.title)}</figure>\n`, "picture", { block: true });
    },
    code({ text, lang, raw }) {
      const { kind, caption: words } = fence(lang);
      if (kind === "math") return held(raw, formula(text, { display: true, block: true }), "formula", { block: true });
      if (DIAGRAM.has(kind)) return held(raw, diagram(text, words), "diagram", { block: true });
      return false;
    },
    // a table is set out as it will be read, and changed where it was written
    table(token) {
      if (!editing) return false;
      return held(token.raw, Renderer.prototype.table.call(this, token), "table", { block: true });
    },
  },
});

const normalise = (body) => String(body).replace(/\r\n?/g, "\n");

/** the post a link leads to, if it leads to one here: "/p/12" or the same written out in full */
function linkedPost(href = "") {
  const path = lookup.origin && href.startsWith(lookup.origin) ? href.slice(lookup.origin.length) : href;
  const match = /^\/p\/([1-9]\d{0,14})(?=$|[/?#])/.exec(path);
  return match ? Number(match[1]) : null;
}

/** what a post's text points at: the ids of the posts it links to and of the members it tags */
export function references(body) {
  const posts = new Set();
  const members = new Set();
  marked.walkTokens(marked.lexer(normalise(body)), (token) => {
    if (token.type === "mention") members.add(token.member.id);
    const id =
      token.type === "wikilink" ? lookup.post(token.ref)?.id : token.type === "link" ? linkedPost(token.href) : null;
    if (id) posts.add(id);
  });
  return { posts: [...posts], members: [...members] };
}

/** the LaTeX of every diagram in a post, so that they can be drawn before it is shown */
export function diagrams(body) {
  const sources = new Set();
  if (!/^ {0,3}(`{3,}|~{3,}) *(tikz|tikzcd|diagram)\b/im.test(String(body))) return [];
  marked.walkTokens(marked.lexer(normalise(body)), (token) => {
    if (token.type === "code" && DIAGRAM.has(fence(token.lang).kind)) sources.add(token.text);
  });
  return [...sources];
}

/* a heading that asked for a drop capital, the figures that may stand under it, and the paragraph after them */
const OPENING = /(<h[2-4](?: class="[a-z ]+")?) data-opens(>[^\n]*<\/h[2-4]>\n)((?:<figure\b[\s\S]*?<\/figure>\n)*)(?:<p>([A-Z]))?/g;

/**
 * Where a heading asked for it, the paragraph its section begins with opens on a drop capital. A picture or a
 * diagram may stand between the two. A section that begins with anything else, or with a paragraph that does not
 * begin with a capital letter, opens as any other does.
 */
function sections(html) {
  if (!html.includes(" data-opens>")) return html;
  return html.replace(OPENING, (_, open, rest, figures, letter) =>
    open + rest + figures + (letter ? `<p class="opens opens--section"><span class="dropcap">${letter}</span>` : "")
  );
}

/* the letters the EB Garamond Initials fonts carry; the face was never finished */
const ILLUMINATED = "AFGLNOQTX";

/**
 * A post's body as HTML. With `initial`, an opening capital is marked up as a
 * drop capital: an illuminated letter where the initials fonts have one, and a
 * plain versal, to be drawn in red, where they do not. With `captions` false,
 * a picture has nothing set under it, whatever caption it was given (what
 * is said under a diagram is still said).
 */
export function renderPost(body, { initial = false, captions = true } = {}) {
  let set;
  uncaptioned = !captions;
  try {
    set = marked.parse(normalise(body));
  } finally {
    uncaptioned = false;
  }
  const html = sections(set);
  if (!initial) return html;
  return html.replace(/^<p>([A-Z])/, (_, letter) =>
    ILLUMINATED.includes(letter)
      ? `<p class="opens"><span class="initial" data-letter="${letter}">${letter}</span>`
      : `<p class="opens"><span class="versal">${letter}</span>`
  );
}

/**
 * A text set out for the editor's page: one piece of markup for each thing
 * that stands by itself in it (a paragraph, a heading, a list, a figure),
 * with the words that made it (`src`) and the blank lines that followed
 * (`gap`), so that what is not touched on the page goes back exactly as it
 * was written. `gap` is null where what followed cannot simply be put back.
 * The definitions that reference-style links point at are shown nowhere, and
 * are handed over apart (`defs`). Nothing here is typeset: the page shows the
 * marks as they were typed, since it is what was typed that it hands back.
 */
export function editable(body) {
  const blocks = [];
  const defs = [];
  editing = true;
  try {
    for (const token of marked.lexer(normalise(body))) {
      const last = blocks.at(-1);
      if (token.type === "space") {
        if (last && last.gap !== null) last.gap += token.raw;
      } else if (token.type === "def") {
        defs.push(token.raw.trim());
        if (last) last.gap = null;
      } else {
        blocks.push({ src: token.raw, gap: "", html: marked.parser([token]) });
      }
    }
  } finally {
    editing = false;
  }
  return { blocks, defs };
}

const UNESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** plain text on one line, cut at a word if it runs past `length` */
export function clip(value, length) {
  const text = String(value).replace(/\s+/g, " ").trim();
  if (text.length <= length) return text;
  const cut = text.slice(0, length);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), length * 0.6)).replace(/[\s,;:.!?–—-]+$/, "") + "…";
}

/** the opening of a post as plain text, cut at a word, for the journal page */
export function excerpt(body, length = 280) {
  plain = true;
  let html;
  try {
    html = renderPost(body);
  } finally {
    plain = false;
  }
  // what is set within a line closes up, so that a full stop after an emphasis stays against it;
  // everything else that was markup leaves a space where it was
  const text = html
    .replace(/<(pre|table)[\s\S]*?<\/\1>/g, " ")
    .replace(/<\/?(?:em|strong|del|a|span|code)\b[^>]*>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39);/g, (entity) => UNESCAPES[entity]);
  return clip(text, length);
}

/* what a full stop may follow without ending a sentence: a title before a name, and the short words of a citation */
const ABBREVIATED = /(?:^|[\s(“‘"'])(?:Mr|Mrs|Ms|Dr|St|Sr|Jr|Prof|Rev|Hon|Gen|Col|Capt|Lt|Sgt|vs|cf|etc|ca|No|Vol|Fig|Ch|pp?|ed|eds|trans|[A-Z])$/;
/* where a sentence may end: its stop, and whatever closes a quotation or a bracket after it, before a space or the end of the text */
const STOP = /[.!?…]+[”’"')\]]*(?=\s|$)/g;
/* what is set after a piece's first sentence to say that the piece goes on */
export const GOES_ON = "(…)";

/**
 * How a text opens, for a list of pieces: its first sentence as plain words, and after it (…) where the text
 * goes on. The sentence is looked for in the first thing that is read (a paragraph, the first point of a list,
 * a quotation: not a heading, a picture or a table), and ends at its first stop that a new sentence follows: a
 * capital, a figure or a quotation after it, or nothing. One longer than `length` is cut at a word.
 */
export function firstSentence(body, length = 200) {
  plain = true;
  let html;
  try {
    html = renderPost(body);
  } finally {
    plain = false;
  }
  const blocks = html
    .replace(/<(pre|table|figure|h[1-6])\b[\s\S]*?<\/\1>/g, "\n")
    .replace(/<\/?(?:em|strong|del|a|span|code|sup|sub)\b[^>]*>/g, "")
    .replace(/<br\s*\/?>/g, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&(amp|lt|gt|quot|#39);/g, (entity) => UNESCAPES[entity])
    .split("\n")
    .map((block) => block.replace(/\s+/g, " ").trim())
    .filter((block) => /[\p{L}\p{N}]/u.test(block));
  if (blocks.length === 0) return "";
  const first = blocks[0];
  let end = first.length;
  for (const stop of first.matchAll(STOP)) {
    const after = first.slice(stop.index + stop[0].length).trimStart();
    // a stop within the sentence: after an abbreviation or an initial, or before a word that goes on in small letters
    if (stop[0].startsWith(".") && stop[0].length === 1 && ABBREVIATED.test(first.slice(0, stop.index))) continue;
    if (after && !/^[\p{Lu}\p{N}“‘"'(\[—–-]/u.test(after)) continue;
    end = stop.index + stop[0].length;
    break;
  }
  const sentence = first.slice(0, end);
  const more = end < first.length || blocks.length > 1;
  if (sentence.length > length) return `${clip(sentence, length).replace(/…$/, "")} ${GOES_ON}`;
  return more ? `${sentence} ${GOES_ON}` : sentence;
}

/* ------------------------------------------------------------ typography */

/* what is shown exactly as it was typed: code, the text in a box being edited, a formula's source */
const AS_TYPED = new Set(["code", "pre", "kbd", "samp", "textarea", "script", "style", "math"]);
/* what sits within a line of text, so that a quotation may begin before it and end after it */
const WITHIN_A_LINE = new Set(
  "a abbr b cite del em i ins label mark q s small span strong sub sup time u".split(" ")
);
const TAG = /<(\/?)([A-Za-z][A-Za-z0-9-]*)\b([^>]*)>|<![^>]*>/g;
const TYPED_QUOTE = /&quot;|&#39;|["']/g;
/* after any of these, or at the start, a quotation mark opens */
const OPENS_AFTER = /[\s([{\u2014\u2013\u2018\u201c]/;
/* words that begin with an apostrophe, which is not an opening quotation mark */
const ELIDED = /^(?:\d\ds?\b|(?:tis|twas|twere|em|til)\b)/i;

/** the quotation marks in one stretch of text, where `before` is the character it follows */
function curl(text, before) {
  let out = "";
  let from = 0;
  for (const found of text.matchAll(TYPED_QUOTE)) {
    out += text.slice(from, found.index);
    from = found.index + found[0].length;
    // what the mark follows, as it has been set: a mark just opened is itself something to open after
    const previous = out ? out[out.length - 1] : before;
    const opens = previous === "" || OPENS_AFTER.test(previous);
    if (found[0] === '"' || found[0] === "&quot;") out += opens ? "\u201c" : "\u201d";
    else if (!opens || ELIDED.test(text.slice(from))) out += "\u2019";
    else out += "\u2018";
  }
  return out + text.slice(from);
}

/**
 * Sets the typewriter's quotation marks in finished HTML as a printer would:
 * "so" becomes “so” and it's becomes it’s. Only what is read as text is
 * touched: nothing inside a tag, and nothing that is shown as it was typed,
 * which is code, a formula, the text in a box being edited, and anything
 * within an element marked `data-typed`. What is stored is not changed; this
 * is how it is shown.
 */
export function typeset(html) {
  if (!/["']|&quot;|&#39;/.test(html)) return html;
  let out = "";
  let at = 0;
  let before = "";
  let typed = null;
  let depth = 0;
  TAG.lastIndex = 0;
  for (let found = TAG.exec(html); found; found = TAG.exec(html)) {
    const text = html.slice(at, found.index);
    at = TAG.lastIndex;
    const [tag, closing, called = "", attributes = ""] = found;
    const name = called.toLowerCase();
    if (typed) {
      out += text + tag;
      if (name !== typed) continue;
      if (closing) depth -= 1;
      else if (!attributes.endsWith("/")) depth += 1;
      if (depth === 0) {
        typed = null;
        before = "a";
      }
      continue;
    }
    if (text) {
      const set = curl(text, before);
      out += set;
      before = set[set.length - 1];
    }
    out += tag;
    const asTyped =
      AS_TYPED.has(name) || /\sdata-typed\b/.test(attributes) || (name === "span" && /\sclass="katex/.test(attributes));
    if (!closing && asTyped && !attributes.endsWith("/")) {
      typed = name;
      depth = 1;
    } else if (name === "br") before = " ";
    else if (!WITHIN_A_LINE.has(name)) before = "";
  }
  const rest = html.slice(at);
  return out + (typed ? rest : curl(rest, before));
}

/* in a note, the two things that are more than text: a bare link and a tag */
const NOTE_PARTS = /https?:\/\/[^\s<>"']+|(?<![A-Za-z0-9._@-])@(?=[A-Za-z0-9._-]{2})/g;

/** walks a note's text, handing each stretch of plain text, link and tag to `on` */
function readNote(raw, on) {
  let last = 0;
  for (const match of raw.matchAll(NOTE_PARTS)) {
    if (match.index < last) continue;
    let length;
    if (match[0] === "@") {
      const found = memberAt(raw.slice(match.index + 1));
      if (!found) continue;
      length = found.length + 1;
      on.text?.(raw.slice(last, match.index));
      on.member?.(found.member);
    } else {
      const url = match[0].replace(/[.,;:!?)\]]+$/, "");
      length = url.length;
      on.text?.(raw.slice(last, match.index));
      on.url?.(url);
    }
    last = match.index + length;
  }
  on.text?.(raw.slice(last));
}

export function renderNote(body) {
  const paragraph = (raw) => {
    let out = "";
    readNote(raw, {
      text: (plain) => (out += escapeHtml(plain)),
      url: (url) => (out += `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(url)}</a>`),
      member: (member) => (out += mentionLink(member)),
    });
    return `<p>${out.replace(/\n/g, "<br>")}</p>`;
  };
  return normalise(body).trim().split(/\n{2,}/).map(paragraph).join("");
}

/** the ids of the members a note tags */
export function taggedIn(body) {
  const members = new Set();
  readNote(normalise(body), { member: (member) => members.add(member.id) });
  return [...members];
}

/* ----------------------------------------------------------------- dates */

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const STAMP = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

/**
 * A <time> element. The server writes the date in UTC; the page's script
 * rewrites it in the reader's own time zone.
 */
export function timeTag(iso, style = "day") {
  const date = new Date(iso);
  const text = style === "day" ? DAY.format(date) : `${STAMP.format(date)} UTC`;
  return `<time datetime="${escapeHtml(iso)}" data-style="${style}">${escapeHtml(text)}</time>`;
}
