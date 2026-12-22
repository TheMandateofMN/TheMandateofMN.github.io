/*
 * The draft of the outer site (src/outer-draft.mjs) as the landing page's
 * own markup, and the landing page read back as a draft.
 *
 * The landing page is index.html at the top of the repository. Two parts of
 * it are the draft's: the opening, which stands under the first page (all
 * that is inside .opening), and the sections of the manifesto (all that is
 * inside main.manifesto). `written` makes those two parts from a draft,
 * `applied` puts them into a page and touches nothing else of it, and
 * `read` takes a page and gives the draft it says.
 *
 * (The page once had the opening on its first page, under the word, and the
 * first page's stop at the head of the manifesto. Such a page is still read
 * and written: the draft's part of .opening is then what comes after the
 * wordmark, and of the manifesto what comes after that stop.)
 *
 * The two are each other's inverse: a page that was written from a draft
 * reads back as that draft, and a draft read from a page is written back as
 * the same characters. So the page can be changed by hand and brought into
 * the forum again, or changed in the forum and written out, and neither way
 * loses anything. What the draft has no kind for (an element it does not
 * know, or one it knows with something unexpected in it) is kept as a block
 * of kind "raw": the HTML as it stands.
 *
 * Each of the two parts is marked where it begins and ends, so that whoever
 * reads the page's source sees what is written from the draft:
 *
 *   <!-- draft:sections version 7 -->   ...   <!-- /draft:sections -->
 *
 * and the number says which version of the draft it was written from, where
 * that was known.
 */

import { BREAK, DraftError, ESSAY, FOLD, inline, INTERLUDE, parts, SILENT_KINDS, sound } from "./outer-draft.mjs";

const WIDTH = 120;
const MARK = { opening: "draft:opening", sections: "draft:sections" };

/* ------------------------------------------------------------ writing */

const escaped = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");

/** the words of a block as HTML: what is emphasised in <em>, what is strong in <strong>, a term in <dfn> */
export const inlineHtml = (text) => marked(inline(text));
const marked = (nodes) => nodes.map((node) => (node.type === "text" ? escaped(node.value) : `<${node.type}>${marked(node.children)}</${node.type}>`)).join("");

/** words broken into lines no longer than the page's source is kept to, each under `pad` */
function filled(words, pad) {
  const out = [];
  let row = "";
  for (const word of words.split(" ")) {
    if (row && pad.length + row.length + 1 + word.length > WIDTH) {
      out.push(pad + row);
      row = word;
    } else row = row ? `${row} ${word}` : word;
  }
  if (row) out.push(pad + row);
  return out;
}

/** an element with words in it: on one line where it fits, and otherwise its words on lines of their own between its tags */
const element = (pad, open, words, close) =>
  `${pad}${open}${words}${close}`.length <= WIDTH ? [`${pad}${open}${words}${close}`] : [`${pad}${open}`, ...filled(words, `${pad}  `), `${pad}${close}`];

/** lines that are each a <span>, inside an element */
const spans = (pad, open, rows, close) => [`${pad}${open}`, ...rows.map((row) => `${pad}  <span>${inlineHtml(row)}</span>`), `${pad}${close}`];

/** a group of lines: one line is the element's words, several are a <span> each */
const group = (pad, open, rows, close) => (rows.length === 1 ? element(pad, open, inlineHtml(rows[0]), close) : spans(pad, open, rows, close));

const raw = (pad, text) => text.split("\n").map((row) => (row ? pad + row : row));

/** a block of a section, as the lines of the page's source; `tenet` is which of the tenets it is, counted from one */
function step(block, pad, tenet) {
  const taken = parts(block.kind, block.text);
  if (block.kind === "raw") return raw(pad, taken);
  // a separation: where one scroll of the section ends and the next begins
  if (block.kind === BREAK) return [`${pad}<hr class="step step--break" />`];
  // a fold: what follows it on its scroll is held back until the reader presses for it
  if (block.kind === FOLD) return [`${pad}<hr class="step step--fold" />`];
  if (block.kind === "passage") {
    if (taken.length === 1 && !taken[0].turn) return element(pad, '<p class="step">', inlineHtml(taken[0].text), "</p>");
    return [`${pad}<div class="step">`, ...taken.flatMap((each) => element(`${pad}  `, each.turn ? '<p class="turn">' : "<p>", inlineHtml(each.text), "</p>")), `${pad}</div>`];
  }
  if (block.kind === "lines") {
    if (taken.length === 1) return group(pad, '<p class="step step--lines">', taken[0], "</p>");
    return [`${pad}<div class="step step--lines">`, ...taken.flatMap((rows) => group(`${pad}  `, "<p>", rows, "</p>")), `${pad}</div>`];
  }
  // a margin note: its lines as those of `lines` are, in an aside
  if (block.kind === "note")
    return [`${pad}<aside class="step step--note${taken.full ? " step--full" : ""}">`, ...taken.groups.flatMap((rows) => group(`${pad}  `, "<p>", rows, "</p>")), `${pad}</aside>`];
  if (block.kind === "refrain")
    return element(pad, '<p class="step step--refrain">', taken.map((row) => `<span>${inlineHtml(row)}</span>`).join(" "), "</p>");
  if (block.kind === "quote")
    return [
      `${pad}<blockquote class="step step--quote">`,
      ...taken.paragraphs.flatMap((each) => element(`${pad}  `, "<p>", inlineHtml(each), "</p>")),
      ...(taken.whose ? [`${pad}  <footer>— ${inlineHtml(taken.whose)}</footer>`] : []),
      `${pad}</blockquote>`,
    ];
  if (block.kind === "tenet")
    return [
      `${pad}<section class="step step--tenet" id="tenet-${tenet}">`,
      `${pad}  <h3 class="tenet__title">${[taken.numeral && `<span class="tenet__number">${escaped(taken.numeral)}</span>`, `<span class="tenet__name">${inlineHtml(taken.name)}</span>`].filter(Boolean).join(" ")}</h3>`,
      ...(taken.charge.length ? spans(`${pad}  `, '<p class="tenet__charge">', taken.charge, "</p>") : []),
      `${pad}</section>`,
    ];
  if (block.kind === "lexicon")
    return [
      `${pad}<dl class="step step--lexicon">`,
      ...taken.flatMap((each) => [
        `${pad}  <div class="entry">`,
        `${pad}    <dt>${[`<dfn>${inlineHtml(each.term)}</dfn>`, each.gloss && `<span class="entry__gloss">${inlineHtml(each.gloss)}</span>`].filter(Boolean).join(" ")}</dt>`,
        ...element(`${pad}    `, "<dd>", inlineHtml(each.meaning), "</dd>"),
        `${pad}  </div>`,
      ]),
      `${pad}</dl>`,
    ];
  throw new DraftError(`There is no kind of block called "${block.kind}".`);
}

/** a block of the opening: a quotation is the epigraph, and lines are the answer to it */
function opener(block, pad) {
  const taken = parts(block.kind, block.text);
  if (block.kind === "raw") return raw(pad, taken);
  if (block.kind === "quote")
    return [
      `${pad}<blockquote class="epigraph">`,
      ...taken.paragraphs.flatMap((each) => element(`${pad}  `, "<p>", inlineHtml(each), "</p>")),
      ...(taken.whose ? [`${pad}  <footer>— ${inlineHtml(taken.whose)}</footer>`] : []),
      `${pad}</blockquote>`,
    ];
  if (block.kind === "lines") return taken.flatMap((rows) => group(pad, '<p class="retort">', rows, "</p>"));
  throw new DraftError("The opening holds a quotation or a line, and nothing else.");
}

const noted = (thing, pad) => (thing.note ? [`${pad}<!-- ${thing.note} -->`] : []);

/** things one under another with an empty line between */
const apart = (things) => things.flatMap((rows, i) => (i ? ["", ...rows] : rows));

/**
 * The two parts of the landing page that are the draft's, each as the lines of the page's source
 * at the depth it stands at there: { opening, sections }.
 */
/** a section's number as the page writes it, in roman numerals: its place among the sections, as 1 is I and 4 is IV */
const ROMAN = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function roman(n) {
  let said = "";
  for (const [worth, sign] of ROMAN) for (; n >= worth; n -= worth) said += sign;
  return said;
}

/**
 * How a section opens, and its head. A section is numbered by its place among those that are
 * numbered, and its head is its numeral and name. An interlude has no number: its head is a
 * rule, which says nothing (it is what the page stops at for the interlude's first scroll), and a
 * name it has is only said to whatever reads the page aloud. An essay is written as a section is,
 * and says that it is one.
 */
function opened(section, number, pad) {
  const manner = section.manner ?? "";
  if (manner === INTERLUDE)
    return [`${pad}<section class="chapter chapter--interlude"${section.name ? ` aria-label="${escaped(section.name).replace(/"/g, "&quot;")}"` : ""}>`, `${pad}  <hr class="chapter__head" />`];
  return [
    `${pad}<section class="chapter${manner ? ` chapter--${manner}` : ""}" id="section-${number}">`,
    `${pad}  <h2 class="chapter__head">${[`<span class="chapter__number">${roman(number)}.</span>`, section.name && `<span class="chapter__name">${escaped(section.name)}</span>`].filter(Boolean).join(" ")}</h2>`,
  ];
}

export function written(doc, { openingPad = "          ", sectionsPad = "      " } = {}) {
  let tenet = 0;
  let number = 0;
  const opening = apart(doc.opening.blocks.map((block) => [...noted(block, openingPad), ...opener(block, openingPad)]));
  const sections = apart(
    doc.sections.map((section) => {
      const [open, head] = opened(section, (section.manner ?? "") === INTERLUDE ? 0 : ++number, sectionsPad);
      return [
        ...noted(section, sectionsPad),
        open,
        ...apart([[head], ...section.blocks.map((block) => [...noted(block, `${sectionsPad}  `), ...step(block, `${sectionsPad}  `, block.kind === "tenet" ? ++tenet : 0)])]),
        `${sectionsPad}</section>`,
      ];
    })
  );
  return { opening: opening.join("\n"), sections: sections.join("\n") };
}

/* ------------------------------------------------------------ reading */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const TOKEN = /<!--([\s\S]*?)-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };
const decoded = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] === "#") return String.fromCodePoint(name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    return ENTITIES[name.toLowerCase()] ?? all;
  });

/**
 * A page's source as what it is made of: elements ({ tag, attrs, children }), comments
 * ({ comment }) and text ({ text }), each with where it begins and ends in the source. It is
 * enough of a reader for a page written as this one is, and no more.
 */
export function tree(source) {
  const root = { tag: "#root", attrs: {}, children: [], start: 0, end: source.length, innerStart: 0, innerEnd: source.length };
  const open = [root];
  let at = 0;
  TOKEN.lastIndex = 0;
  for (let found = TOKEN.exec(source); found; found = TOKEN.exec(source)) {
    const top = open[open.length - 1];
    if (found.index > at) top.children.push({ text: source.slice(at, found.index), start: at, end: found.index });
    at = TOKEN.lastIndex;
    if (found[1] !== undefined) top.children.push({ comment: found[1].trim(), start: found.index, end: at });
    else if (found[2]) {
      const name = found[2].toLowerCase();
      const depth = open.findLastIndex((node) => node.tag === name);
      if (depth < 1) throw new DraftError(`The page closes a <${name}> that it did not open.`);
      open[depth].innerEnd = found.index;
      open[depth].end = at;
      open.length = depth;
    } else {
      const name = found[3].toLowerCase();
      const attrs = {};
      for (const [, key, double, single, bare] of found[4].matchAll(ATTRIBUTE)) attrs[key.toLowerCase()] = decoded(double ?? single ?? bare ?? "");
      const node = { tag: name, attrs, children: [], start: found.index, end: at, innerStart: at, innerEnd: at };
      top.children.push(node);
      if (!VOID.has(name) && !found[5]) open.push(node);
    }
  }
  if (at < source.length) open[open.length - 1].children.push({ text: source.slice(at), start: at, end: source.length });
  if (open.length > 1) throw new DraftError(`The page opens a <${open[open.length - 1].tag}> that it does not close.`);
  return root;
}

const classes = (node) => (node.attrs?.class ?? "").split(/\s+/).filter(Boolean);
const is = (node, tag, ...named) => node.tag === tag && named.every((name) => classes(node).includes(name));

function first(node, test) {
  for (const child of node.children ?? []) {
    if (!child.tag) continue;
    if (test(child)) return child;
    const found = first(child, test);
    if (found) return found;
  }
}

/* what is thrown by a reader that finds an element is not what its class says: it is then kept as it stands */
class Unfit extends Error {}
const unfit = () => {
  throw new Unfit();
};

/** the elements inside one, which must be all there is in it but space */
function kids(node) {
  for (const child of node.children) if (!child.tag && (child.comment !== undefined || child.text.trim())) unfit();
  return node.children.filter((child) => child.tag);
}

/** an element that has these attributes at most, and of its classes exactly these */
function plainly(node, named = [], attributes = []) {
  const found = classes(node);
  if (found.length !== named.length || !named.every((name) => found.includes(name))) unfit();
  for (const key of Object.keys(node.attrs)) if (key !== "class" && !attributes.includes(key)) unfit();
  if (!named.length && "class" in node.attrs && node.attrs.class.trim()) unfit();
  return node;
}

const INLINE = { em: "em", i: "em", strong: "strong", b: "strong", dfn: "dfn" };

/** the words inside an element, as the draft writes them: its marks for what is emphasised, strong or a term */
function words(node) {
  const said = (each) =>
    each.children
      .map((child) => {
        if (child.comment !== undefined) unfit();
        if (!child.tag) return decoded(child.text).replace(/[ \t\r\n]+/g, " ").replace(/[\\*_]/g, "\\$&");
        const type = INLINE[child.tag];
        if (!type || Object.keys(child.attrs).length) unfit();
        const inside = said(child);
        // a mark has words hard against it on both sides, so the space inside an element is set outside it
        const [, lead, core, trail] = /^( ?)(.*?)( ?)$/.exec(inside);
        if (!core) return inside;
        const mark = { em: "*", strong: "**", dfn: "_" }[type];
        return `${lead}${mark}${core}${mark}${trail}`;
      })
      .join("");
  return said(node).replace(/ +/g, " ").trim();
}

/** lines that are each a <span>, or the one line an element is where it has none */
function rowsOf(node) {
  if (!node.children.some((child) => child.tag === "span")) return [words(node)];
  return kids(node).map((each) => words(plainly(each.tag === "span" ? each : unfit())));
}

const QUOTED = (node) => {
  const inside = kids(node);
  const whose = inside[inside.length - 1]?.tag === "footer" ? words(plainly(inside.pop())).replace(/^(?:—|–|--)\s*/, "") : "";
  const paragraphs = inside.map((each) => words(plainly(each.tag === "p" ? each : unfit())));
  if (!paragraphs.length) unfit();
  return [...paragraphs, ...(whose ? [`— ${whose}`] : [])].join("\n\n");
};

/** a step of a section as a block of the draft: { kind, text } */
function block(node) {
  const named = classes(node);
  if (!named.includes("step")) unfit();
  const variant = named.filter((name) => name !== "step");
  // (a margin note may say as well that it is set at the size of the text)
  const full = variant.length === 2 && variant.includes("step--note") && variant.includes("step--full");
  if (variant.length > 1 && !full) unfit();
  const kind = full ? "step--note" : (variant[0] ?? "");
  plainly(node, named, kind === "step--tenet" ? ["id"] : []);
  if (kind === "") {
    if (node.tag === "p") return { kind: "passage", text: words(node) };
    if (node.tag !== "div") unfit();
    const paragraphs = kids(node).map((each) => {
      if (each.tag !== "p") unfit();
      const turn = classes(each).includes("turn");
      return `${turn ? "> " : ""}${words(plainly(each, turn ? ["turn"] : []))}`;
    });
    if (!paragraphs.length) unfit();
    return { kind: "passage", text: paragraphs.join("\n\n") };
  }
  if (kind === "step--lines") {
    if (node.tag === "p") return { kind: "lines", text: rowsOf(node).join("\n") };
    if (node.tag !== "div") unfit();
    return { kind: "lines", text: kids(node).map((each) => rowsOf(plainly(each.tag === "p" ? each : unfit())).join("\n")).join("\n\n") };
  }
  if (kind === "step--note" && node.tag === "aside") {
    const groups = kids(node).map((each) => rowsOf(plainly(each.tag === "p" ? each : unfit())).join("\n"));
    if (!groups.length) unfit();
    return { kind: "note", text: `${full ? "> " : ""}${groups.join("\n\n")}` };
  }
  if (kind === "step--break" && node.tag === "hr") return { kind: BREAK, text: "" };
  if (kind === "step--fold" && node.tag === "hr") return { kind: FOLD, text: "" };
  if (kind === "step--refrain" && node.tag === "p") return { kind: "refrain", text: kids(node).map((each) => words(plainly(each.tag === "span" ? each : unfit()))).join("\n") };
  if (kind === "step--quote" && node.tag === "blockquote") return { kind: "quote", text: QUOTED(node) };
  if (kind === "step--tenet" && node.tag === "section") {
    if (node.attrs.id !== undefined && !/^tenet-\d+$/.test(node.attrs.id)) unfit();
    const [title, charge, ...more] = kids(node);
    if (!title || more.length || !is(title, "h3", "tenet__title")) unfit();
    const inside = kids(plainly(title, ["tenet__title"]));
    const name = inside.pop();
    const numeral = inside.pop();
    if (!name || inside.length || !is(name, "span", "tenet__name") || (numeral && !is(numeral, "span", "tenet__number"))) unfit();
    const head = [numeral && words(plainly(numeral, ["tenet__number"])), words(plainly(name, ["tenet__name"]))].filter(Boolean).join(" ");
    const rows = charge ? rowsOf(plainly(charge.tag === "p" ? charge : unfit(), ["tenet__charge"])) : [];
    return { kind: "tenet", text: [head, ...rows].join("\n") };
  }
  if (kind === "step--lexicon" && node.tag === "dl")
    return {
      kind: "lexicon",
      text: kids(node)
        .map((entry) => {
          const [term, meaning, ...more] = kids(plainly(entry.tag === "div" ? entry : unfit(), ["entry"]));
          if (!term || !meaning || more.length || term.tag !== "dt" || meaning.tag !== "dd") unfit();
          const [name, gloss, ...extra] = kids(plainly(term));
          if (!name || extra.length || name.tag !== "dfn" || (gloss && !is(gloss, "span", "entry__gloss"))) unfit();
          return `${[words(plainly(name)), gloss && words(plainly(gloss, ["entry__gloss"]))].filter(Boolean).join(" ")}\n${words(plainly(meaning))}`;
        })
        .join("\n\n"),
    };
  return unfit();
}

/** a thing of the opening as a block of the draft */
function opens(node) {
  if (is(node, "blockquote", "epigraph")) return { kind: "quote", text: QUOTED(plainly(node, ["epigraph"])) };
  if (is(node, "p", "retort")) return { kind: "lines", text: rowsOf(plainly(node, ["retort"])).join("\n") };
  return unfit();
}

/** a stretch of the source as it stands, with the space it is set in from the margin taken off every line but the first */
function kept(source, node) {
  const lineStart = source.lastIndexOf("\n", node.start - 1) + 1;
  const pad = /^[ \t]*/.exec(source.slice(lineStart, node.start))[0];
  return source
    .slice(node.start, node.end)
    .split("\n")
    .map((row, i) => (i && row.startsWith(pad) ? row.slice(pad.length) : row))
    .join("\n")
    .trim();
}

const isMark = (node) => node.comment !== undefined && /^\/?draft:(opening|sections)\b/.test(node.comment);

/**
 * The things in a stretch of the page as blocks: each element as what it is, or as it stands
 * where it is not what the draft knows; a comment as the note of the block after it; and anything
 * else (words on their own, a comment with nothing after it) as it stands, so that nothing is left out.
 */
function blocks(source, nodes, reader) {
  const out = [];
  let note = [];
  const asItStands = (node) => ({ kind: "raw", text: kept(source, node) });
  for (const node of nodes) {
    if (isMark(node)) continue;
    if (node.comment !== undefined) {
      note.push(node);
      continue;
    }
    if (!node.tag) {
      if (node.text.trim()) out.push({ kind: "raw", text: node.text.trim() });
      continue;
    }
    let made;
    try {
      made = reader(node);
      // what would not be written back as it was read is kept as it stands instead (a separation or a fold says nothing, and is written back as what it is)
      if (made.kind !== "raw" && !SILENT_KINDS.includes(made.kind) && !made.text.trim()) unfit();
    } catch (error) {
      if (!(error instanceof Unfit) && !(error instanceof DraftError)) throw error;
      made = asItStands(node);
    }
    if (note.length) made.note = note.map((each) => each.comment).join(" ");
    note = [];
    out.push(made);
  }
  for (const left of note) out.push(asItStands(left));
  return out;
}

/** the two places of a page that are the draft's: the element the opening's words are in, and the manifesto */
function places(source) {
  const root = tree(source);
  const opening = first(root, (node) => classes(node).includes("opening"));
  const manifesto = first(root, (node) => node.tag === "main" && classes(node).includes("manifesto"));
  if (!opening || !manifesto) throw new DraftError("That is not the landing page: it has no opening (.opening) or no manifesto (main.manifesto).");
  return { opening, manifesto };
}

/** what of .opening is the draft's: all of it, or, on a page that has the wordmark in it, everything after that */
const afterWord = (opening) => opening.children.slice(opening.children.findIndex((node) => node.tag && classes(node).includes("wordmark")) + 1);

/** what of the manifesto is the draft's: all of it, or, on a page that has the first page's own stop in it, everything after that */
const afterCover = (manifesto) => manifesto.children.slice(manifesto.children.findIndex((node) => node.tag && classes(node).includes("step--cover")) + 1);

/**
 * The draft a page says, and the version of the draft the page says it was written from, if it
 * says: { doc, version }. The blocks and sections have no keys: src/outer-draft.mjs gives them
 * the ones they had before (`rekey`), or new ones.
 */
export function read(source) {
  const { opening, manifesto } = places(source);
  const doc = { opening: { blocks: blocks(source, afterWord(opening), opens) }, sections: [] };
  let note = [];
  let stray = [];
  for (const node of afterCover(manifesto)) {
    if (isMark(node)) continue;
    if (node.comment !== undefined) {
      note.push(node);
      continue;
    }
    if (node.tag && is(node, "section", "chapter")) {
      const inside = node.children.slice();
      const head = inside.findIndex((child) => child.tag && classes(child).includes("chapter__head"));
      // how it is read: as an interlude or an essay where it says so, and otherwise as a section
      const manner = classes(node).includes("chapter--interlude") ? INTERLUDE : classes(node).includes("chapter--essay") ? ESSAY : "";
      // the head says the section's name; its numeral is its place (written in roman numerals), and is not kept.
      // An interlude's head is a rule, and what it is known by is said on the section itself
      const name =
        manner === INTERLUDE
          ? (node.attrs["aria-label"] ?? "")
          : head === -1
            ? ""
            : (first(inside[head], (child) => classes(child).includes("chapter__name"))?.children ?? []).map((child) => decoded(child.text ?? "")).join("");
      if (head !== -1) inside.splice(head, 1);
      const section = { name: name.replace(/\s+/g, " ").trim(), ...(manner && { manner }), blocks: blocks(source, inside, block) };
      if (note.length) section.note = note.map((each) => each.comment).join(" ");
      note = [];
      doc.sections.push(section);
      continue;
    }
    if (node.tag || node.text.trim()) stray.push(node);
  }
  stray = [...stray, ...note];
  if (stray.length) {
    // what stands among the sections and is not one is kept at the foot of the last of them, as it stands
    if (!doc.sections.length) throw new DraftError("The manifesto has something in it and no section to keep it in.");
    for (const node of stray) doc.sections[doc.sections.length - 1].blocks.push({ kind: "raw", text: node.tag || node.comment !== undefined ? kept(source, node) : node.text.trim() });
  }
  const stamp = /<!--\s*draft:sections\s+version\s+(\d+)\s*-->/.exec(source);
  return { doc, version: stamp ? Number(stamp[1]) : null };
}

/* ------------------------------------------------- writing into a page */

const padOf = (source, at) => /^[ \t]*/.exec(source.slice(source.lastIndexOf("\n", at - 1) + 1, at))[0];

/**
 * A page with the draft written into it: the two parts that are the draft's are replaced, each
 * between its marks, and every other character of the page is as it was. `version` is the number
 * of the version written, which the mark over the sections then says.
 */
export function applied(source, doc, { version = null } = {}) {
  const checked = sound(doc);
  const { opening, manifesto } = places(source);
  // the draft's part of each runs from where its parent opens, or from the end of what stands before it there (the wordmark, the first page's stop), to where its parent closes
  const part = (parent, mine, name, stamp) => {
    const before = parent.children[parent.children.length - mine.length - 1];
    return { from: before?.tag ? before.end : parent.innerStart, to: parent.innerEnd, closing: padOf(source, parent.start), name, stamp, led: Boolean(before?.tag) };
  };
  const parts = [part(opening, afterWord(opening), MARK.opening, ""), part(manifesto, afterCover(manifesto), MARK.sections, version ? ` version ${version}` : "")];
  const made = written(checked, { openingPad: `${parts[0].closing}  `, sectionsPad: `${parts[1].closing}  ` });
  const bodies = [made.opening, made.sections];
  let out = source;
  // the later part first, so that the earlier one's place in the source is still where it was
  for (const i of [1, 0]) {
    const { from, to, closing, name, stamp, led } = parts[i];
    const pad = `${closing}  `;
    out = `${out.slice(0, from)}${led ? "\n\n" : "\n"}${pad}<!-- ${name}${stamp} -->\n${bodies[i] ? `${bodies[i]}\n` : ""}${pad}<!-- /${name} -->\n${closing}${out.slice(to)}`;
  }
  return out;
}
