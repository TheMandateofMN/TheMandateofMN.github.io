/*
 * The outer site as it is drafted in the forum.
 *
 * The landing page says its manifesto in an opening (the line that stands
 * under its first page, or a quotation and its answer) and in sections, and each thing it
 * says is of a kind: a paragraph, lines, a quotation, a tenet, terms, a
 * refrain. Here that is a document: the opening and the sections, each a
 * list of blocks in the order they are said in, each block its kind and its
 * words as plain text. A section is read a scroll at a time, and a block
 * that says nothing, a separation, stands where one scroll of it ends and
 * the next begins. A scroll shows all it says, unless another block that
 * says nothing, a fold, stands in it: what follows the fold is held back
 * until the reader presses for it. A note is set in the margin beside what
 * its scroll says. A section may also be an interlude, which has no number
 * and no heading and stands between sections, or an essay, which keeps its
 * number and heading and is read as one page. Those who edit put the blocks in order and
 * word them; every member can say something of a block, or suggest other
 * words for it (src/routes-outer.mjs). Every change is kept as a version,
 * whole, so that any of them can be read again, compared and gone back to.
 *
 * Nothing here knows of HTML: src/outer-page.mjs writes a document as the
 * landing page's own markup and reads one back from it. Nothing here knows
 * of the database either: a change is worked out from one document to the
 * next, with what it was in a sentence, and src/db.mjs keeps it.
 *
 * THE DOCUMENT
 *
 *   { format: 1, next: 41,
 *     opening:  { blocks: [Block] },                        what stands under the first page
 *     sections: [{ key: "s3", name: "Hestia", manner, note, blocks: [Block] }] }
 *   Block = { key: "b12", kind, text, note }
 *
 * A key is given once and never again to anything else (`next` is the number
 * the next one takes), so that what was said of a block is still about that
 * block after it has been moved or reworded, and a version can be compared
 * with another block by block. `note` is a comment that stands over the block
 * in the page's source, where there is one: it is carried, and not shown on
 * the page. `manner` is how a section is read, and is there only where it
 * is not as a numbered section a scroll at a time: "interlude" or "essay".
 *
 * THE WORDS OF A BLOCK, by its kind (`text` is always plain text):
 *
 *   passage  paragraphs, with an empty line between. One that begins "> " is
 *            the one the passage turns on (a verdict, a question), set apart.
 *   lines    what is said a line at a time: each line a line, and an empty
 *            line between one group of them and the next.
 *   quote    the quotation, in paragraphs; whose it is on a last line that
 *            begins with a dash ("— Paul Atreides").
 *   tenet    its numeral and name on the first line ("I. HESTIA!"), then the
 *            lines of its charge.
 *   lexicon  terms: for each, the term and in brackets what it is glossed as
 *            ("Biopolitics (population-level regulation):"), what it means on
 *            the lines under it, and an empty line before the next.
 *   refrain  a line said over and over: each saying on a line.
 *   note     a margin note: lines, as of `lines`. It stands in the margin
 *            beside what its scroll says, small, and is not moved by the
 *            scrolling. One whose first line begins "> " is set at the size
 *            of the text.
 *   break    a separation: no words. What follows it in its section, as far
 *            as the next, is shown as a scroll of its own. It is added after
 *            a block and moved like one, and is not reworded.
 *   fold     no words either. What follows it on its scroll is held back
 *            until the reader presses for it. Added and moved as a
 *            separation is.
 *   raw      something of the page this has no kind for, kept as the HTML it
 *            is. It can be moved, and is not made or reworded here.
 *
 * Within the words: *so* is emphasis, **so** is strong, and _so_ is a term
 * where it is first said what it means. A backslash before any of those
 * three marks, or before another backslash, says it is meant as itself.
 */

import { createHash } from "node:crypto";

export const FORMAT = 1;

/** what could not be done, said so that it can be shown to whoever asked */
export class DraftError extends Error {}

/* the kinds a block that says something can be given here, each with what it is called. "raw" is not among them, being
   only ever found; nor are "break" and "fold", which say nothing and are put in on their own */
export const KINDS = [
  ["passage", "Paragraph"],
  ["lines", "Lines"],
  ["quote", "Quote"],
  ["tenet", "Tenet"],
  ["lexicon", "Terms"],
  ["refrain", "Refrain"],
  ["note", "Margin note"],
];

/* how a section is read. As a section: numbered and named, a scroll at a time (which is not written down). As an
   interlude: with no number and no heading, between sections, a scroll at a time all the same; a name it is given is
   only what it is known by here, and the page does not show it. As an essay: numbered and named, but read as one page
   with no stops in it, and left out of the page's contents */
export const INTERLUDE = "interlude";
export const ESSAY = "essay";
export const MANNERS = [
  ["", "Section"],
  [INTERLUDE, "Interlude"],
  [ESSAY, "Essay"],
];

/* a separation: where one scroll of a section ends and the next begins */
export const BREAK = "break";
/* a fold: what follows it on its scroll is held back until the reader presses for it */
export const FOLD = "fold";

/* the kinds that say nothing, each with what it is called, how it is spoken of, and the landing page's own element for it */
const SILENT = new Map([
  [BREAK, { name: "Separation", a: "a separation", written: /^<hr\s+class="step step--break"\s*\/?>$/ }],
  [FOLD, { name: "Fold", a: "a fold", written: /^<hr\s+class="step step--fold"\s*\/?>$/ }],
]);
export const SILENT_KINDS = [...SILENT.keys()];

export const kindName = (kind) => KINDS.find(([key]) => key === kind)?.[1] ?? (kind === "raw" ? "As written" : SILENT.get(kind)?.name ?? kind);

/**
 * Which of the kinds that say nothing a block is, or "" if it says something. One that was read
 * as it stands on the page, before this knew what it was, is one all the same.
 */
export function silent(block) {
  if (SILENT.has(block.kind)) return block.kind;
  if (block.kind !== "raw") return "";
  const text = String(block.text ?? "").trim();
  return SILENT_KINDS.find((kind) => SILENT.get(kind).written.test(text)) ?? "";
}
export const isBreak = (block) => silent(block) === BREAK;
/** one of them as a sentence begins with it: "A separation", "A fold" */
export const aSilent = (kind) => SILENT.get(kind).a.replace(/^a/, "A");

/* what each kind's words are to look like, said under the box they are typed in */
export const HINTS = {
  passage: "Paragraphs, with an empty line between. Begin one with > to set it apart as the turn of the passage.",
  lines: "One line to a line. An empty line begins another group.",
  quote: "The quotation, then whose it is on a last line that begins with a dash: — Paul Atreides",
  tenet: "Its numeral and name on the first line (I. HESTIA!), then the lines of its charge.",
  lexicon: "For each term: the term and its gloss in brackets on one line, what it means under it, and an empty line before the next.",
  refrain: "Each saying of the line on a line of its own.",
  note: "One line to a line, as of lines. It stands small in the margin; begin the first line with > to set it at the size of the text.",
};

/* the opening stands alone in the window under the first page, and holds only what it has a place for */
export const OPENING = "opening";
export const OPENING_KINDS = ["quote", "lines"];

export const MOST = { text: 6000, name: 80, note: 400, blocks: 300, sections: 30, summary: 300 };

/* ------------------------------------------------------ marks in the words */

/*
 * The words of a block as what they are: runs of text, and what is emphasised, strong or a term,
 * each with the same inside it. What cannot be read as a mark is text.
 */
const MARKS = /\\([\\*_])|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=\S)([^*]*?\S)\*|(?<![\w\\])_(?=\S)([^_]*?\S)_(?!\w)/g;

export function inline(text) {
  const nodes = [];
  const say = (value) => {
    if (!value) return;
    const last = nodes[nodes.length - 1];
    if (last?.type === "text") last.value += value;
    else nodes.push({ type: "text", value });
  };
  let at = 0;
  for (const found of String(text).matchAll(MARKS)) {
    say(text.slice(at, found.index));
    at = found.index + found[0].length;
    if (found[1] !== undefined) say(found[1]);
    else if (found[2] !== undefined) nodes.push({ type: "strong", children: inline(found[2]) });
    else if (found[3] !== undefined) nodes.push({ type: "em", children: inline(found[3]) });
    else nodes.push({ type: "dfn", children: inline(found[4]) });
  }
  say(text.slice(at));
  return nodes;
}

const WRAP = { em: "*", strong: "**", dfn: "_" };

/** those words as they are typed, every mark that is meant as itself said to be */
export const inlineText = (nodes) =>
  nodes.map((node) => (node.type === "text" ? node.value.replace(/[\\*_]/g, "\\$&") : `${WRAP[node.type]}${inlineText(node.children)}${WRAP[node.type]}`)).join("");

/** and as they are read, with no marks at all */
export const inlinePlain = (nodes) => nodes.map((node) => (node.type === "text" ? node.value : inlinePlain(node.children))).join("");

/** one line of a block's words as it is kept: no space at its ends or doubled within, and its marks said one way */
const line = (text) => inlineText(inline(String(text).replace(/[ \t]+/g, " ").trim()));

/** a block's words with their marks taken off: what they say, for naming the block and for telling what changed */
export const plain = (text) => inlinePlain(inline(String(text ?? "")));

/* ------------------------------------------------------- a block's words */

const lines = (text) =>
  String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((each) => each.replace(/[ \t]+/g, " ").trim());

/** the runs of lines that have an empty line between them */
function groups(text) {
  const out = [[]];
  for (const each of lines(text)) {
    if (each) out[out.length - 1].push(each);
    else if (out[out.length - 1].length) out.push([]);
  }
  if (!out[out.length - 1].length) out.pop();
  return out;
}

const DASH = /^(?:—|–|--)\s*/;
const NUMERAL = /^([IVXLCDM]+\.)\s+(.+)$/;
const GLOSS = /^(.*?\S)\s+(\(.*\):?)$/;

/**
 * What a block says, taken apart according to its kind:
 *
 *   passage  [{ text, turn }]                    its paragraphs
 *   lines    [[line]]                            its groups of lines
 *   quote    { paragraphs: [text], whose }       whose is "" where it is not said
 *   tenet    { numeral, name, charge: [line] }   numeral is "" where it has none
 *   lexicon  [{ term, gloss, meaning }]          gloss is "" where it has none
 *   refrain  [line]
 *   note     { full, groups: [[line]] }          full where it is set at the size of the text
 *   break    "", there being nothing it says, and the same of a fold
 *   raw      the HTML as it is
 */
export function parts(kind, text) {
  if (kind === "raw") return String(text ?? "");
  if (SILENT.has(kind)) return "";
  const runs = groups(text);
  if (kind === "passage")
    return runs.map((run) => {
      const joined = run.join(" ");
      const turn = /^>\s*/.test(joined);
      return { text: line(joined.replace(/^>\s*/, "")), turn };
    });
  if (kind === "lines") return runs.map((run) => run.map(line));
  if (kind === "refrain") return runs.flat().map(line);
  if (kind === "note") {
    const full = /^>/.test(runs[0]?.[0] ?? "");
    if (full) runs[0][0] = runs[0][0].replace(/^>\s*/, "");
    return { full, groups: runs.map((run) => run.filter(Boolean).map(line)).filter((run) => run.length) };
  }
  if (kind === "quote") {
    const last = runs[runs.length - 1];
    let whose = "";
    // whose it is stands on the last line of all, after a dash, when there is something before it to be whose
    if (last && DASH.test(last[last.length - 1]) && runs.flat().length > 1) {
      whose = line(last.pop().replace(DASH, ""));
      if (!last.length) runs.pop();
    }
    return { paragraphs: runs.map((run) => line(run.join(" "))), whose };
  }
  if (kind === "tenet") {
    const [first = "", ...rest] = runs.flat();
    const found = NUMERAL.exec(first);
    return { numeral: found ? found[1] : "", name: line(found ? found[2] : first), charge: rest.map(line) };
  }
  if (kind === "lexicon")
    return runs.map(([first, ...rest]) => {
      const found = GLOSS.exec(first);
      return { term: line(found ? found[1] : first), gloss: found ? line(found[2]) : "", meaning: line(rest.join(" ")) };
    });
  throw new DraftError(`There is no kind of block called "${kind}".`);
}

/** a block's words written out again from what they were taken apart into: the one way each is kept */
export function textOf(kind, taken) {
  if (kind === "raw") return String(taken).replace(/\s+$/, "");
  if (SILENT.has(kind)) return "";
  if (kind === "passage") return taken.map((each) => (each.turn ? `> ${each.text}` : each.text)).join("\n\n");
  if (kind === "lines") return taken.map((run) => run.join("\n")).join("\n\n");
  if (kind === "refrain") return taken.join("\n");
  if (kind === "note") return taken.groups.length ? `${taken.full ? "> " : ""}${taken.groups.map((run) => run.join("\n")).join("\n\n")}` : "";
  if (kind === "quote") return [...taken.paragraphs, ...(taken.whose ? [`— ${taken.whose}`] : [])].join("\n\n");
  if (kind === "tenet") return [[taken.numeral, taken.name].filter(Boolean).join(" "), ...taken.charge].join("\n");
  if (kind === "lexicon") return taken.map((each) => [[each.term, each.gloss].filter(Boolean).join(" "), each.meaning].filter(Boolean).join("\n")).join("\n\n");
  throw new DraftError(`There is no kind of block called "${kind}".`);
}

/** a block's words as they are kept, whatever way they were typed */
export const tidy = (kind, text) => textOf(kind, parts(kind, text));

/** a comment of the page's source as it is kept: on one line, and with nothing in it that would end the comment early */
export const tidyNote = (note) =>
  String(note ?? "")
    .replace(/\s+/g, " ")
    .replace(/-{2,}/g, "—")
    .trim();

const ONLY_OPENING = "The opening holds a quotation or a line, and nothing else.";

/** why a block cannot be of this kind with these words, or null if it can; `where` is the key of what it is to stand in */
export function problem(kind, text, where = "") {
  if (kind === "raw") return String(text ?? "").trim() ? null : "There is nothing in it.";
  if (SILENT.has(kind)) return where === OPENING ? ONLY_OPENING : null;
  if (!KINDS.some(([key]) => key === kind)) return "Choose what kind of thing it is.";
  if (where === OPENING && !OPENING_KINDS.includes(kind)) return ONLY_OPENING;
  const kept = tidy(kind, text);
  if (!plain(kept).trim()) return "Say what it is to say.";
  if (kept.length > MOST.text) return `Keep it under ${MOST.text} characters.`;
  const taken = parts(kind, kept);
  if (kind === "note" && !taken.groups.length) return "Say what it is to say.";
  if (kind === "quote" && !taken.paragraphs.length) return "A quotation needs what is quoted as well as whose it is.";
  if (kind === "tenet" && !taken.name) return "A tenet needs its name on the first line.";
  if (kind === "lexicon" && taken.some((each) => !each.meaning)) return "Each term needs what it means on the line under it.";
  return null;
}

/* ---------------------------------------------------------- the document */

export const emptyDraft = () => ({ format: FORMAT, next: 1, opening: { blocks: [] }, sections: [] });

const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * Every list of blocks there is, the opening's first: { key, name, number, after, manner, blocks }.
 * A section's number is its place among those that are numbered, which an interlude is not (its
 * number is 0); `after` is how many numbered sections stand before it.
 */
export const shelves = (doc) => {
  let n = 0;
  return [
    { key: OPENING, name: "Opening", number: 0, after: 0, manner: "", blocks: doc.opening.blocks },
    ...doc.sections.map((section) => {
      const manner = section.manner ?? "";
      const after = n;
      return { key: section.key, name: section.name, number: manner === INTERLUDE ? 0 : ++n, after, manner, blocks: section.blocks };
    }),
  ];
};

/** where a section is, said without its name: "section 3", "the interlude after section 3" */
export const shelfPlace = (shelf) =>
  shelf.key === OPENING ? "the opening" : shelf.manner === INTERLUDE ? (shelf.after ? `the interlude after section ${shelf.after}` : "the interlude before the first section") : `section ${shelf.number}`;

/** what a section or the opening is called where it is spoken of */
export const shelfName = (shelf) => (shelf.key === OPENING ? "the opening" : `${shelfPlace(shelf)}${shelf.name ? ` (${shelf.name})` : ""}`);

const shelfAt = (doc, key) => shelves(doc).find((shelf) => shelf.key === key);
const capital = (said) => said[0].toUpperCase() + said.slice(1);

/** where a block is: { shelf, index, block }, or undefined */
export function place(doc, key) {
  for (const shelf of shelves(doc)) {
    const index = shelf.blocks.findIndex((block) => block.key === key);
    if (index !== -1) return { shelf, index, block: shelf.blocks[index] };
  }
}

/** every block, in the order the page says them */
export const blocksOf = (doc) => shelves(doc).flatMap((shelf) => shelf.blocks);

/** how a block is named where it is spoken of: how it opens, in quotation marks; a separation or a fold, which says nothing, as what it is */
export function called(block, length = 48) {
  const mark = silent(block);
  if (mark) return SILENT.get(mark).a;
  const words = (block.kind === "raw" ? block.text.replace(/<[^>]*>/g, " ") : plain(block.text)).replace(/^>\s*/, "").replace(/\s+/g, " ").trim();
  const short = words.length > length ? `${words.slice(0, length).replace(/\s+\S*$/, "")}…` : words;
  // it is said inside quotation marks: its own are made the inner kind, and those at its ends left out
  const inner = short.replace(/^[“"]+|[”"]+$/g, "").replace(/“/g, "‘").replace(/”/g, "’").replace(/"/g, "'");
  return `“${inner}”`;
}

const has = (value) => value !== undefined && value !== null;

/**
 * A document as it is kept, from one that was handed in (typed into a file, written by a program,
 * read off the page): every block's words tidied, every block and section given a key if it has
 * none, and `next` past every key there is. It refuses what is not a document at all, two things
 * with one key, and a block that cannot be what it says it is.
 */
export function sound(given) {
  if (!given || typeof given !== "object" || !Array.isArray(given.sections)) throw new DraftError("That is not a draft: it has no sections.");
  if (has(given.format) && given.format !== FORMAT) throw new DraftError(`That draft is of format ${given.format}; this forum reads format ${FORMAT}.`);
  if (given.sections.length > MOST.sections) throw new DraftError(`A draft has at most ${MOST.sections} sections.`);
  const seen = new Set();
  let next = Number.isInteger(given.next) && given.next > 0 ? given.next : 1;
  // what has no key yet is given one at the end, past every key there is
  const wanting = [];
  const claim = (from, letter, into) => {
    if (!has(from.key) || from.key === "") return void wanting.push([into, letter]);
    const key = String(from.key);
    if (!new RegExp(`^${letter}[1-9]\\d{0,8}$`).test(key)) throw new DraftError(`"${key}" cannot be a key: one is ${letter} and a number.`);
    if (seen.has(key)) throw new DraftError(`Two things have the key ${key}.`);
    seen.add(key);
    next = Math.max(next, Number(key.slice(1)) + 1);
    into.key = key;
  };
  const block = (each, where) => {
    if (!each || typeof each !== "object") throw new DraftError("A block is missing.");
    // (a separation or a fold that was kept as the page writes it is what it is)
    const kind = silent(each) || String(each.kind ?? "");
    const known = kind === "raw" || SILENT.has(kind) || KINDS.some(([key]) => key === kind);
    const out = { key: null, kind, text: known ? tidyFor(kind, each.text) : String(each.text ?? "") };
    const wrong = problem(kind, out.text, where);
    if (wrong) throw new DraftError(`${called({ kind: "passage", text: String(each.text ?? "") })} cannot be kept as it is. ${wrong}`);
    claim(each, "b", out);
    const note = tidyNote(each.note);
    if (note) out.note = note.slice(0, MOST.note);
    return out;
  };
  const out = { format: FORMAT, next: 1, opening: { blocks: [] }, sections: [] };
  out.opening.blocks = (given.opening?.blocks ?? []).map((each) => block(each, OPENING));
  for (const each of given.sections) {
    if (!each || typeof each !== "object" || !Array.isArray(each.blocks)) throw new DraftError("A section is missing its blocks.");
    const section = { key: null, name: String(each.name ?? "").replace(/\s+/g, " ").trim().slice(0, MOST.name) };
    const manner = String(each.manner ?? "");
    if (!MANNERS.some(([key]) => key === manner)) throw new DraftError(`A section is read as a section, an interlude or an essay, and not as "${manner}".`);
    if (manner) section.manner = manner;
    claim(each, "s", section);
    const note = tidyNote(each.note);
    if (note) section.note = note.slice(0, MOST.note);
    section.blocks = each.blocks.map((one) => block(one, "section"));
    out.sections.push(section);
  }
  if (blocksOf(out).length > MOST.blocks) throw new DraftError(`A draft has at most ${MOST.blocks} blocks.`);
  for (const [thing, letter] of wanting) thing.key = `${letter}${next++}`;
  out.next = next;
  return out;
}

/**
 * Gives the blocks and sections of a document that have no key yet the keys they had in an
 * earlier one, wherever they can be told to be the same: a block by its kind and its words, a
 * section by its name, each taken once and in order. A document read off the page again is in
 * this way the same blocks as before, with what was said of each still about it, and only what
 * is new in it is new. The comments that stood over a block in the source are kept where the
 * page no longer has them.
 */
export function rekey(given, earlier) {
  const doc = copy(given);
  if (!earlier) return sound(doc);
  const was = new Map();
  const put = (key, thing) => (was.get(key) ?? was.set(key, []).get(key)).push(thing);
  const saying = (block) => (silent(block) ? `b\n${silent(block)}\n` : `b\n${block.kind}\n${block.kind === "raw" ? String(block.text).replace(/\s+$/, "") : tidy(block.kind, block.text)}`);
  for (const shelf of shelves(earlier)) for (const block of shelf.blocks) put(silent(block) ? saying(block) : `b\n${block.kind}\n${block.text}`, block);
  for (const section of earlier.sections) put(`s\n${section.name}`, section);
  const taken = new Set(blocksOf(doc).concat(doc.sections).map((thing) => thing.key).filter(has));
  const same = (thing, id) => {
    if (has(thing.key)) return;
    const found = (was.get(id) ?? []).find((each) => !taken.has(each.key));
    if (!found) return;
    thing.key = found.key;
    taken.add(found.key);
    if (!thing.note && found.note) thing.note = found.note;
  };
  for (const each of doc.opening?.blocks ?? []) same(each, saying(each));
  for (const section of doc.sections) {
    same(section, `s\n${String(section.name ?? "").replace(/\s+/g, " ").trim()}`);
    for (const each of section.blocks) same(each, saying(each));
  }
  reworded(doc, earlier, taken);
  doc.next = Math.max(doc.next ?? 1, earlier.next ?? 1);
  return sound(doc);
}

/* the words two blocks have in common, as a part of all the words either has: 1 when they use the same words, 0 when none */
const wordsOf = (block) => new Set((block.kind === "raw" ? String(block.text).replace(/<[^>]*>/g, " ") : plain(block.text)).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
function alike(one, other) {
  const [a, b] = [wordsOf(one), wordsOf(other)];
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / (a.size + b.size - shared || 1);
}

/**
 * The second look of `rekey`, at what the first left without a key. Blocks that stand where as
 * many blocks stood that have gone (after the same block, or before the same one, or as the
 * whole of the same section) and say much of what those said are those blocks in other words,
 * and keep their keys: what was said of a line is still about it when the line was reworded on
 * the page. A section with another name between the same sections is that section renamed.
 */
function reworded(doc, earlier, taken) {
  const claim = (thing, found) => {
    thing.key = found.key;
    taken.add(found.key);
    if (!thing.note && found.note) thing.note = found.note;
  };
  /* the run of things with no key from `from` on, and the run that went from between the same neighbours in `old` */
  const runs = (list, old, from) => {
    let to = from;
    while (to < list.length && !has(list[to].key)) to++;
    const gone = (start, step) => {
      const out = [];
      for (let i = start; i >= 0 && i < old.length && !taken.has(old[i].key); i += step) step > 0 ? out.push(old[i]) : out.unshift(old[i]);
      return out;
    };
    const before = from > 0 ? old.findIndex((each) => each.key === list[from - 1].key) : -1;
    const after = to < list.length ? old.findIndex((each) => each.key === list[to].key) : -1;
    const went = from > 0 && before !== -1 ? gone(before + 1, 1) : to < list.length && after !== -1 ? gone(after - 1, -1) : from === 0 && to === list.length ? gone(0, 1) : [];
    return { run: list.slice(from, to), went, to };
  };

  for (let i = 0; i < doc.sections.length; ) {
    if (has(doc.sections[i].key)) {
      i++;
      continue;
    }
    const { run, went, to } = runs(doc.sections, earlier.sections, i);
    if (run.length === went.length) run.forEach((section, at) => claim(section, went[at]));
    i = to;
  }

  const old = new Map([[OPENING, earlier.opening?.blocks ?? []], ...earlier.sections.map((section) => [section.key, section.blocks])]);
  const stood = new Map(); // the blocks each block of the earlier document stood among
  for (const blocks of old.values()) for (const block of blocks) stood.set(block.key, blocks);
  for (const [key, blocks] of [[OPENING, doc.opening?.blocks ?? []], ...doc.sections.map((section) => [section.key, section.blocks])]) {
    for (let i = 0; i < blocks.length; ) {
      if (has(blocks[i].key)) {
        i++;
        continue;
      }
      // among the blocks its neighbour stood among; with no neighbour that was there before, among those of its own section
      const beside = blocks[i - 1] ?? blocks.slice(i).find((each) => has(each.key));
      const { run, went, to } = runs(blocks, (beside && stood.get(beside.key)) ?? old.get(key) ?? [], i);
      if (run.length === went.length && run.every((block, at) => alike(block, went[at]) >= 0.3)) run.forEach((block, at) => claim(block, went[at]));
      i = to;
    }
  }
}

/**
 * A document's words and order, as a short string that is another for any other document. What
 * is handed out with a version's number carries it (`exported`), so that what comes back can be
 * told to be that version still, or one that has been revised since.
 */
export const digest = (doc) => createHash("sha256").update(JSON.stringify({ ...doc, next: 0 })).digest("hex").slice(0, 16);

/** whether two documents say the same, in the same order, with the same keys */
export const same = (one, other) => JSON.stringify({ ...one, next: 0 }) === JSON.stringify({ ...other, next: 0 });

/* ------------------------------------------------------------- changes */

/*
 * Each of these takes a document and what is to be done to it, and returns { doc, summary }: the
 * document afterwards, which is a new one, and what was done in a sentence. What cannot be done
 * is refused with a DraftError that says why.
 */

const shelfOf = (doc, key) => {
  const shelf = shelves(doc).find((each) => each.key === key);
  if (!shelf) throw new DraftError("That section is not in the draft any more.");
  return shelf;
};

/** where in a list of blocks something is to go: after the block with this key, or at the head if none is named */
function slot(shelf, after) {
  if (!after) return 0;
  const index = shelf.blocks.findIndex((block) => block.key === after);
  if (index === -1) throw new DraftError("The block it was to follow is not there any more.");
  return index + 1;
}

const whereSaid = (shelf, index) => `in ${shelfName(shelf)}${index > 0 ? `, after ${called(shelf.blocks[index - 1])}` : shelf.blocks.length > 1 ? ", first" : ""}`;

/** a block that is new, as it is said in a sentence: its kind and how it opens */
const theNew = (block) => (SILENT.has(block.kind) ? called(block) : `${kindName(block.kind).toLowerCase()} ${called(block)}`);

/** a sentence about a block, which names it by its own words: where those end a sentence, the stop after them is not said twice */
const sentence = (said) => said.replace(/([.!?]”)\.(?= |$)/g, "$1");

const because = (why) => {
  const said = String(why ?? "").replace(/\s+/g, " ").trim().slice(0, MOST.summary);
  return said ? ` Why: ${said}` : "";
};

/** a new block, of `kind` and saying `text`, in the section `section` after the block `after` */
export function addBlock(before, { kind, text, section, after = "", why = "" }) {
  const doc = copy(before);
  const shelf = shelfOf(doc, section);
  if (blocksOf(doc).length >= MOST.blocks) throw new DraftError(`A draft has at most ${MOST.blocks} blocks.`);
  if (kind === "raw") throw new DraftError("Choose what kind of thing it is.");
  const wrong = problem(kind, text, shelf.key);
  if (wrong) throw new DraftError(wrong);
  const block = { key: `b${doc.next++}`, kind, text: tidy(kind, text) };
  const index = slot(shelf, after);
  // a separation stands between things that are said, and so does a fold: with nothing before it, or beside another of
  // either, it would separate nothing, or hold nothing back
  if (SILENT.has(kind)) {
    const [above, below] = [shelf.blocks[index - 1], shelf.blocks[index]];
    if (!above) throw new DraftError(`${aSilent(kind)} follows something that is said: there is nothing before this one.`);
    if (kind === FOLD && !below) throw new DraftError("A fold holds back what follows it: there is nothing after this one.");
    const beside = [above, below].filter(Boolean).map(silent).find(Boolean);
    if (beside) throw new DraftError(beside === kind ? `There is ${SILENT.get(kind).a} there already.` : `${aSilent(kind)} does not stand beside ${SILENT.get(beside).a}.`);
  }
  shelf.blocks.splice(index, 0, block);
  return { doc, key: block.key, summary: sentence(`Added ${theNew(block)} ${whereSaid(shelf, index)}.${because(why)}`) };
}

/**
 * Says a block in other words, or as another kind of thing. `was` is what it said when whoever
 * is changing it began: if it says something else by now, someone has changed it since, and it
 * is left as they left it.
 */
export function editBlock(before, key, { kind, text, was, why = "" }) {
  const doc = copy(before);
  const found = place(doc, key);
  if (!found) throw new DraftError("That block is not in the draft any more.");
  const { block, shelf } = found;
  if (has(was) && tidyFor(block.kind, was) !== block.text)
    throw new DraftError("Someone changed this block while you were writing. What you wrote is below; look at what it says now and save again if yours should replace it.");
  if (block.kind === "raw") throw new DraftError("This is kept as it is written on the page, and is not reworded here.");
  if (SILENT.has(block.kind)) throw new DraftError(`${aSilent(block.kind)} says nothing: it is moved, or taken out.`);
  const to = kind || block.kind;
  if (to === "raw" || SILENT.has(to)) throw new DraftError("Choose what kind of thing it is.");
  const wrong = problem(to, text, shelf.key);
  if (wrong) throw new DraftError(wrong);
  const kept = tidy(to, text);
  if (to === block.kind && kept === block.text) return { doc: before, summary: "" };
  const name = called(block);
  const summary =
    to !== block.kind && kept === block.text
      ? `Made ${name} ${aKind(to)} (it was ${aKind(block.kind)}).`
      : `Reworded ${name}${to !== block.kind ? `, now ${aKind(to)}` : ""}.`;
  block.kind = to;
  block.text = kept;
  return { doc, summary: sentence(summary) + because(why) };
}

/** a kind as it is said in a sentence: "a refrain", "a quote", and of those named in the plural, "lines", "terms" */
const aKind = (kind) => {
  const name = kindName(kind).toLowerCase();
  return /s$/.test(name) ? name : `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
};
const tidyFor = (kind, text) => (kind === "raw" ? String(text ?? "").replace(/\r\n?/g, "\n").replace(/\s+$/, "") : tidy(kind, text));

/** puts a block somewhere else: in the section `section`, after the block `after` (or at its head) */
export function moveBlock(before, key, { section, after = "" }) {
  const doc = copy(before);
  const found = place(doc, key);
  if (!found) throw new DraftError("That block is not in the draft any more.");
  if (after === key) return { doc: before, summary: "" };
  const to = shelfOf(doc, section);
  if (to.key === OPENING && !OPENING_KINDS.includes(found.block.kind)) throw new DraftError(ONLY_OPENING);
  found.shelf.blocks.splice(found.index, 1);
  const index = slot(to, after);
  to.blocks.splice(index, 0, found.block);
  if (same(doc, before)) return { doc: before, summary: "" };
  return { doc, summary: sentence(`Moved ${called(found.block)} ${whereSaid(to, index).replace(/^in /, "to ")}.`) };
}

/** moves a block one place up or down, into the next section where it is at the end of its own */
export function nudgeBlock(before, key, way) {
  const found = place(before, key);
  if (!found) throw new DraftError("That block is not in the draft any more.");
  const all = shelves(before);
  const at = all.indexOf(all.find((shelf) => shelf.key === found.shelf.key));
  const fits = (shelf) => shelf && (shelf.key !== OPENING || OPENING_KINDS.includes(found.block.kind));
  if (way < 0) {
    if (found.index > 0) return moveBlock(before, key, { section: found.shelf.key, after: found.index > 1 ? found.shelf.blocks[found.index - 2].key : "" });
    const above = all[at - 1];
    if (!fits(above)) return { doc: before, summary: "" };
    return moveBlock(before, key, { section: above.key, after: above.blocks[above.blocks.length - 1]?.key ?? "" });
  }
  if (found.index < found.shelf.blocks.length - 1) return moveBlock(before, key, { section: found.shelf.key, after: found.shelf.blocks[found.index + 1].key });
  const below = all[at + 1];
  if (!fits(below)) return { doc: before, summary: "" };
  return moveBlock(before, key, { section: below.key, after: "" });
}

/** takes a block out of the draft. The versions before this one still have it */
export function removeBlock(before, key, { why = "" } = {}) {
  const doc = copy(before);
  const found = place(doc, key);
  if (!found) throw new DraftError("That block is not in the draft any more.");
  found.shelf.blocks.splice(found.index, 1);
  return { doc, summary: sentence(`Took out ${called(found.block)} from ${shelfName(found.shelf)}.${because(why)}`) };
}

const nameOf = (name) => {
  const said = String(name ?? "").replace(/\s+/g, " ").trim();
  if (said.length > MOST.name) throw new DraftError(`Keep a section's name under ${MOST.name} characters.`);
  return said;
};

/** a new section, with nothing in it yet, after the section `after` (or last of all) */
export function addSection(before, { name = "", after = null, manner = "" } = {}) {
  const doc = copy(before);
  if (doc.sections.length >= MOST.sections) throw new DraftError(`A draft has at most ${MOST.sections} sections.`);
  const section = { key: `s${doc.next++}`, name: nameOf(name), ...(mannerOf(manner) && { manner: mannerOf(manner) }), blocks: [] };
  const index = after === null ? doc.sections.length : after === OPENING || after === "" ? 0 : doc.sections.findIndex((each) => each.key === after) + 1;
  if (index === 0 && after !== OPENING && after !== "" && after !== null) throw new DraftError("The section it was to follow is not there any more.");
  doc.sections.splice(index, 0, section);
  return { doc, key: section.key, summary: `Added ${shelfName(shelfAt(doc, section.key))}.` };
}

const mannerOf = (manner) => {
  const said = String(manner ?? "");
  if (!MANNERS.some(([key]) => key === said)) throw new DraftError("Choose how it is read: as a section, an interlude or an essay.");
  return said;
};

/** says how a section is read: as a numbered section a scroll at a time (""), as an interlude, or as an essay */
export function mannerSection(before, key, manner) {
  const doc = copy(before);
  const section = doc.sections.find((each) => each.key === key);
  if (!section) throw new DraftError("That section is not in the draft any more.");
  const to = mannerOf(manner);
  if ((section.manner ?? "") === to) return { doc: before, summary: "" };
  const was = shelfName(shelfAt(before, key));
  if (to) section.manner = to;
  else delete section.manner;
  return { doc, summary: `${capital(was)} is now ${MANNER_SAID[to]}.` };
}

const MANNER_SAID = {
  "": "a numbered section, read a scroll at a time",
  [INTERLUDE]: "an interlude: it has no number and no heading",
  [ESSAY]: "an essay: it is read as one page, and is not in the page's contents",
};

/** gives a section another name, or none */
export function renameSection(before, key, name) {
  const doc = copy(before);
  const index = doc.sections.findIndex((each) => each.key === key);
  if (index === -1) throw new DraftError("That section is not in the draft any more.");
  const to = nameOf(name);
  const was = doc.sections[index].name;
  if (to === was) return { doc: before, summary: "" };
  doc.sections[index].name = to;
  const where = shelfPlace(shelfAt(doc, key));
  return { doc, summary: to ? `Named ${where} “${to}”${was ? ` (it was “${was}”)` : ""}.` : `Took the name “${was}” off ${where}.` };
}

/** moves a section, with all that is in it, one place up or down */
export function nudgeSection(before, key, way) {
  const doc = copy(before);
  const index = doc.sections.findIndex((each) => each.key === key);
  if (index === -1) throw new DraftError("That section is not in the draft any more.");
  const to = index + (way < 0 ? -1 : 1);
  if (to < 0 || to >= doc.sections.length) return { doc: before, summary: "" };
  const [section] = doc.sections.splice(index, 1);
  doc.sections.splice(to, 0, section);
  const [was, now] = [shelfAt(before, key), shelfAt(doc, key)];
  return { doc, summary: `Moved ${shelfName(was)} ${way < 0 ? "up" : "down"}${shelfPlace(was) === shelfPlace(now) ? "" : `: it is now ${shelfPlace(now)}`}.` };
}

/** takes a section out, which is done only to one with nothing in it: what it holds is moved or taken out first, a block at a time */
export function removeSection(before, key) {
  const doc = copy(before);
  const index = doc.sections.findIndex((each) => each.key === key);
  if (index === -1) throw new DraftError("That section is not in the draft any more.");
  const [section] = doc.sections.splice(index, 1);
  if (section.blocks.length) throw new DraftError("Only a section with nothing in it is taken out. Move what it holds, or take that out, first.");
  return { doc, summary: `Took out ${shelfName(shelfAt(before, key))}, which was empty.` };
}

/* ------------------------------------------- what changed between two versions */

/** the longest run of keys that two lists have in the same order, as a set */
function inOrder(one, other) {
  const rows = one.length + 1;
  const cols = other.length + 1;
  const table = Array.from({ length: rows }, () => new Uint16Array(cols));
  for (let i = one.length - 1; i >= 0; i--)
    for (let j = other.length - 1; j >= 0; j--) table[i][j] = one[i] === other[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const kept = new Set();
  for (let i = 0, j = 0; i < one.length && j < other.length; ) {
    if (one[i] === other[j]) kept.add(one[i]), i++, j++;
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  return kept;
}

/**
 * What is different in `after` from `before`, block by block and section by section, each as
 * { type, key, ... } with `says`, the change in a sentence:
 *
 *   added, removed, reworded (`was`, `now`), kind (`was`, `now`), moved (`from`, `to`)
 *   section-added, section-removed, section-renamed, section-moved, section-manner (`was`, `now`)
 *
 * A block that was both moved and reworded is listed for each. Nothing, for two that say the same.
 */
export function changes(before, after) {
  const out = [];
  const was = new Map(shelves(before).flatMap((shelf) => shelf.blocks.map((block, index) => [block.key, { block, shelf, index }])));
  const now = new Map(shelves(after).flatMap((shelf) => shelf.blocks.map((block, index) => [block.key, { block, shelf, index }])));
  const stays = inOrder(
    [...was.keys()].filter((key) => now.has(key)),
    [...now.keys()].filter((key) => was.has(key))
  );
  const sectionsWere = new Map(before.sections.map((section, index) => [section.key, { section, index }]));
  const sectionsAre = new Map(after.sections.map((section, index) => [section.key, { section, index }]));
  const sectionStays = inOrder(
    before.sections.map((each) => each.key).filter((key) => sectionsAre.has(key)),
    after.sections.map((each) => each.key).filter((key) => sectionsWere.has(key))
  );
  for (const [key, { section, index }] of sectionsAre) {
    const old = sectionsWere.get(key);
    const shelf = shelfAt(after, key);
    if (!old) out.push({ type: "section-added", key, says: sentence(`Added ${shelfName(shelf)}.`) });
    else {
      if (old.section.name !== section.name)
        out.push({ type: "section-renamed", key, was: old.section.name, now: section.name, says: sentence(`${capital(shelfPlace(shelf))} is named “${section.name}”; it was “${old.section.name}”.`) });
      if ((old.section.manner ?? "") !== (section.manner ?? ""))
        out.push({ type: "section-manner", key, was: old.section.manner ?? "", now: section.manner ?? "", says: `${capital(shelfName(shelfAt(before, key)))} is now ${MANNER_SAID[section.manner ?? ""]}.` });
      if (!sectionStays.has(key)) out.push({ type: "section-moved", key, from: old.index + 1, to: index + 1, says: `What was ${shelfName({ ...shelfAt(before, key), name: section.name })} is now ${shelfPlace(shelf)}.` });
    }
  }
  for (const [key] of sectionsWere) if (!sectionsAre.has(key)) out.push({ type: "section-removed", key, says: `Took out ${shelfName(shelfAt(before, key))}.` });
  for (const [key, { block, shelf, index }] of now) {
    const old = was.get(key);
    if (!old) {
      out.push({ type: "added", key, kind: block.kind, now: block.text, says: sentence(`Added ${theNew(block)} ${whereSaid(shelf, index)}.`) });
      continue;
    }
    if (old.block.kind !== block.kind)
      out.push({ type: "kind", key, was: old.block.kind, now: block.kind, says: sentence(`${called(block)} is ${aKind(block.kind)}; it was ${aKind(old.block.kind)}.`) });
    if (old.block.text !== block.text) out.push({ type: "reworded", key, was: old.block.text, now: block.text, says: sentence(`Reworded ${called(old.block)}.`) });
    // a block is moved if it is in another section than it was, or in another order among those that stayed
    if (old.shelf.key !== shelf.key || !stays.has(key))
      out.push({ type: "moved", key, from: old.shelf.key, to: shelf.key, says: sentence(`Moved ${called(block)} ${whereSaid(shelf, index).replace(/^in /, "to ")}.`) });
  }
  for (const [key, { block, shelf }] of was)
    if (!now.has(key)) out.push({ type: "removed", key, kind: block.kind, was: block.text, says: sentence(`Took out ${called(block)} from ${shelfName(shelf)}.`) });
  return out;
}

/* ----------------------------------------------- the draft, for whoever revises it */

const indent = (text, by) =>
  String(text)
    .split("\n")
    .map((each) => (each ? by + each : each))
    .join("\n");

const dayOf = (when) => String(when ?? "").slice(0, 10);

/**
 * Everything of the draft that someone revising it needs, as one thing that can be written out
 * as JSON: the version it is, the document, what has been said of it and is not yet dealt with,
 * which version the landing page shows and what has changed since, and the versions there have
 * been. `who` says how each of those who wrote is named, from the number the forum knows them by
 * and their name; unless it is given each is "member 4", by that number, so that what is written
 * out can be handed on without naming anyone.
 *
 *   version    { n, at, by, summary, digest }    the latest, which `doc` is (`digest` is of that document)
 *   published  { n, at } | null                  the version said to be what the landing page shows
 *   notes      [{ id, on, kind, body, proposed, proposed_kind, quoted, version, by, at }]
 *              `on` is the key of the block or section it is about, or null for the whole
 *   history    [{ n, at, by, summary }]          newest first
 */
export function exported({ latest, notes = [], published = null, history = [], who = (id) => (id ? `member ${id}` : "a former member") }) {
  const doc = latest?.doc ?? null;
  const publishedDoc = published?.doc ?? null;
  return {
    format: FORMAT,
    version: latest ? { n: latest.n, at: latest.created_at, by: latest.made_by || who(latest.user_id, latest.author_name), summary: latest.summary, digest: digest(doc) } : null,
    published: published ? { n: published.n, at: published.published_at } : null,
    doc,
    notes: notes.map((note) => ({
      id: note.id,
      on: note.block_key,
      kind: note.kind,
      body: note.body,
      ...(note.kind === "suggestion" && { action: note.action, proposed: note.proposed, proposed_kind: note.proposed_kind }),
      quoted: note.quoted,
      version: note.version,
      by: who(note.user_id, note.author_name),
      at: note.created_at,
    })),
    changes: publishedDoc && doc ? changes(publishedDoc, doc) : null,
    history: history.map((each) => ({ n: each.n, at: each.created_at, by: each.made_by || who(each.user_id, each.author_name), summary: each.summary })),
  };
}

/** what a note says, as it is set down in the brief under what it is about */
function noteSaid(note) {
  const head = `${note.kind === "suggestion" ? "Suggestion" : "Comment"} ${note.id} (${note.by}, ${dayOf(note.at)}, on version ${note.version})`;
  if (note.kind !== "suggestion") return `- ${head}:\n${indent(note.body, "      ")}`;
  const what = note.action === "add" ? `add ${aKind(note.proposed_kind)} after this` : "reword this to";
  return `- ${head}: ${what}\n${indent(note.proposed, "      ")}${note.body ? `\n    because:\n${indent(note.body, "      ")}` : ""}`;
}

/**
 * The same as words: the draft set out for someone, or some program, that is to revise the
 * landing page from it. It says what the draft is, how its words are written, every block with
 * its key and what has been said of it, what has changed since the version the landing page
 * shows, and the versions there have been.
 */
export function brief(out) {
  if (!out.doc) return "# The outer site, as drafted in the forum\n\nNothing has been drafted yet: the landing page has not been brought into the forum.\n";
  const about = new Map();
  for (const note of out.notes) (about.get(note.on) ?? about.set(note.on, []).get(note.on)).push(note);
  const here = new Set([null, OPENING, ...out.doc.sections.map((each) => each.key), ...blocksOf(out.doc).map((each) => each.key)]);
  const said = (key, by = "  ") => (about.get(key) ?? []).map((note) => indent(noteSaid(note), by)).join("\n");
  const block = (each) =>
    [`- [${each.key}] ${each.kind}${each.note ? `  (in the page's source: ${each.note})` : ""}`, indent(each.text, "      "), said(each.key, "    ")].filter(Boolean).join("\n");
  const shelf = (each) =>
    [
      each.key === OPENING
        ? `### Opening (key: ${OPENING})`
        : each.manner === INTERLUDE
          ? `### Interlude${each.name ? `, known here as ${each.name}` : ""} (key: ${each.key})`
          : `### ${each.number}. ${each.name || "(no name)"}${each.manner === ESSAY ? ", an essay" : ""} (key: ${each.key})`,
      said(each.key, ""),
      each.blocks.length ? each.blocks.map(block).join("\n\n") : "(nothing in it)",
    ]
      .filter(Boolean)
      .join("\n\n");
  const gone = out.notes.filter((note) => !here.has(note.on));
  const lines = [
    "# The outer site, as drafted in the forum",
    "",
    `This is version ${out.version.n} of the draft, saved ${dayOf(out.version.at)} by ${out.version.by}: ${out.version.summary}`,
    out.published
      ? out.published.n === out.version.n
        ? "It is the version the landing page is said to show."
        : `The landing page is said to show version ${out.published.n}; what has changed since is listed below.`
      : "No version has been said to be what the landing page shows.",
    "",
    "## How to read it",
    "",
    "The landing page is the word on its first page, then an opening (a scroll of its own under that page), then",
    "sections. The opening and each section hold blocks, in the order they are said in.",
    "A block is written here as `- [key] kind` with its words indented under it. Its key never changes, and is",
    "what a comment, a suggestion or a later version knows it by. The kinds, and how the words of each are written:",
    "",
    "- passage: paragraphs, with an empty line between. One that begins `> ` is the turn of the passage, set apart.",
    "- lines: one line to a line; an empty line begins another group of lines.",
    "- quote: the quotation, then whose it is on a last line that begins with a dash.",
    "- tenet: numeral and name on the first line, then the lines of its charge.",
    "- lexicon: for each term, the term with its gloss in brackets, what it means on the next line, an empty line between terms.",
    "- refrain: each saying of the line on a line.",
    "- note: a margin note, written as lines are. It stands small in the margin beside what its scroll says (under it",
    "  on a narrow window), and fades in a moment after that has. Begin its first line with `> ` to set it at the",
    "  size of the text.",
    "- break: a separation. It has no words. A section is shown a scroll at a time, and a break is where one scroll of",
    "  it ends and the next begins. One goes between two blocks that say something, never first or last in a section,",
    "  nor beside another.",
    "- fold: no words either. What follows it on its scroll is held back until the reader presses for it (a small",
    "  arrow under what is shown, or that line itself): it is not opened by scrolling. One goes between two blocks",
    "  that say something, on the same scroll.",
    "- raw: HTML kept as it is on the page.",
    "",
    "In the words, `*so*` is emphasis, `**so**` is strong and `_so_` marks a term where it is defined.",
    "The opening holds quotes and lines only: it is shown alone in the window, and is said there with nobody scrolling.",
    "Everything there fades: a fade in and a fade out are 1.75s each, a thing stays 3.5s, and 1.4s pass before the next.",
    "The first paragraph of a quote there is said alone, in the middle. After it, a paragraph that opens with ‘ begins",
    "a stack, which runs on through who says it: what is said at the left, who says it at the right, each line coming",
    "under the one before it, all of it staying and going together. The line under the quote is the answer: it comes",
    "last, in the middle, and stays. The words 'blink' and 'blinks' blink once; nothing else does. Left and come back",
    "to, it is said again from the first, as every scroll is.",
    "",
    "A section has a manner, `manner` in the data. With none it is numbered (in roman numerals, by its place among",
    "those that are numbered) and named, and read a scroll at a time: its title is a scroll of its own before its",
    "first (the numeral, large, over the name), unless its first lines block begins with its name, which is then the",
    "title over the rest of that block. Within a section everything fades; between one section and the next the page",
    "is lettered, as the first page is: what is left is taken apart letter by letter, and what comes is put together",
    "so. (What a reader asks for by name, in the page's contents, is there at once, with a very faint movement the",
    "way the page would have scrolled. A scroll left by a step of the wheel or a key fades where it was read.)",
    "An `interlude` has no number and no heading and stands between sections, read a scroll at a time as well; a name",
    "it has is only what it is known by here. An `essay` keeps its number and its heading, but is read as a page is.",
    "Essays, and any interlude next to one, are one page together, scrolled freely with no stops in it and with one",
    "unlabelled mark in the page's contents: writing at the left of a column, each paragraph fading in as it is",
    "scrolled to. A break there ends one part of it: a lines block alone in its part has a window's height to itself;",
    "several blocks in one part are said in one place, one at a time, from when they are scrolled to, and the last",
    "stays. Such a part and the short paragraphs next to it are set close together, in one window's height, and",
    "come in the order they are written, each when the one before it has been said. Folds do nothing there.",
    "An interlude that holds a refrain and nothing else is the closing screen: a scroll of its own, the last, its",
    "sayings one under another, each fainter than the one before. Coming to it from the page, what was read is taken",
    "apart letter by letter and the refrain is put together so.",
    "",
    "A scroll stays until the reader scrolls on, and is read without moving it, so it says little: one thing (a beat),",
    "or a few that follow from one another. Where it says several, the blocks are said one at a time, with nobody",
    "scrolling: each fades in, stays and fades out before the next fades in, and the last stays, which is the held",
    "beat; an arrow then pops up at the foot of the window, to say that it is time to scroll (it does not wait for a",
    "note, or for points). A held lines block has a glow about it. What a scroll says is centred a little above the",
    "middle of the window, at about 46% of its height. So a new block means",
    "'this fades out, then that fades in'. Inside one block a blank line means 'then this appears beneath, and both",
    "stay': the groups of a lines block, or the paragraphs of a passage, come one after another and all of them stay,",
    "while the lines of one group come together. A scroll left and come back to is said again from its first block.",
    "A note fades in beside the block it follows once that block is whole, and stays for as long as it does, so put",
    "each note straight after what it is a note to. A note whose lines each begin with a point (`• so`) is not for",
    "the margin: its lines are points, set about the block it follows (upper left, upper right, lower left, lower",
    "right, and under it, in that order), each fading in in its turn; they stay, and go together, while that block",
    "stays.",
    "A lines block is set large and bright, for the line a section comes to; one that is a word to a line is a column,",
    "larger and at the left, and `*so*` in it is bold as well. A passage is set at the size of the text, and is best",
    "kept to a sentence or two: a short one is set in the middle, and one that runs to more than two lines of the",
    "window is written from the left, in its column; one of several paragraphs is written at the left, each under the",
    "one before. A lines block that begins with a term alone on its first line (`_so_`) has the term as a small label",
    "over it, at the left, with no line under it, and what follows the term pops up a line at a time (a column of",
    "single words there is adrift). A lines block with more than one such term (each alone in its group, as",
    "`_madness_`, then its lines, then `_degradation_`, then its lines) is one thing of several sides, a side to each",
    "term, side by side: the first pops up a line at a time, and the next fades in beside it, about level with its",
    "middle. A line of signs with no letter in it keeps changing, and a line said again straight under itself swells",
    "and trembles, its last saying bursting.",
    "A scroll with a fold in it is not said a block at a time: what is before the fold is all there at once, and",
    "what is after the fold waits to be pressed for. Put a fold, where there is one, after everything else on its scroll.",
    "What is held back under a fold is set as statements, not as an essay: each paragraph stands in the middle of the",
    "page on its own, so keep a paragraph to a sentence or two (a long one is shown a sentence at a time). There the",
    "turn of a passage (`> `) is set larger and brighter than the rest, a term (`_so_`) is in gold, and a phrase marked",
    "strong (`**so**`) is lit in teal green.",
    "",
    "## The draft",
    "",
    shelves(out.doc).map(shelf).join("\n\n"),
    "",
  ];
  if (about.get(null)?.length) lines.push("## Said of the whole", "", said(null, ""), "");
  if (gone.length) lines.push("## Said of what is no longer in the draft", "", gone.map((note) => `${noteSaid(note)}\n    it was about: ${note.quoted ?? note.on}`).join("\n"), "");
  if (out.changes?.length) lines.push(`## Changed since version ${out.published.n}, which the landing page shows`, "", out.changes.map((each) => `- ${each.says} [${each.key}]`).join("\n"), "");
  if (out.history.length)
    lines.push("## Versions, newest first", "", out.history.map((each) => `- ${each.n}. ${dayOf(each.at)}, ${each.by}: ${each.summary}`).join("\n"), "");
  return lines.join("\n");
}
