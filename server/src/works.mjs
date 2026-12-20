/*
 * Works: the books, films and whatever else was made elsewhere that the
 * writing here descends from, which are of the foundations. A work is a post like any
 * other (see the posts table); this is what is said of one besides. Its
 * title is the work's, and its text is its annotation: what the corpus
 * says of it, which opens under its title there. When a work was made is
 * not said, here or of anything else on the site.
 *
 * Where the work itself is to be found is its link: an address elsewhere on
 * the web, or a PDF of it sent up and kept here (see papers.mjs). A work may
 * also be kept here whole, as an essay typed in where it is added: that is
 * its own text (posts.work_text), which is read on its page under what is
 * said of it.
 */

/* what type of thing a work can be said to be */
export const MEDIA = ["Book (whole)", "Book (part)", "Essay", "Paper", "Passage", "Poem", "Speech", "Site", "Film", "Video", "Image"];

/* what one could be said to be before those were chosen: a work that was called one of these keeps the word until it is given another */
const OLDER = ["Painting", "Play", "Music", "Talk", "Game", "Other"];

/* the two layers of the corpus: the foundations, which every work made elsewhere is of, and the apocrypha */
export const LAYERS = ["foundations", "apocrypha"];

const MOST = { title: 200, creator: 160, link: 600, body: 20_000, text: 600_000 };
/* how many authors a work can be said to have, and how many places it is to be found at besides the first */
export const MOST_AUTHORS = 12;
export const MOST_LINKS = 12;

/* the address of a PDF that was sent up and is kept here, which a work's link may be */
const PAPER = /^\/papers\/[a-z0-9]+\.pdf$/;

/* the most that can be said of a piece written here where it opens on the corpus, and the most letters set after a title */
export const MOST_ANNOTATION = 3000;
const MOST_HAND = 2;

/**
 * How a piece written here is coloured on the corpus: "light", the lighter green, for one that
 * shows and tells; "graft", brown into green, for one that was once said to be so; and otherwise
 * nothing, which is the green they all are. It is not chosen: marking a piece as showing and
 * telling is what lightens it. A work made elsewhere keeps its bark whatever is said of it.
 */
export const toneOf = (post) =>
  post.kind === "work" ? "" : post.show_tell ? "light" : post.tone === "graft" ? "graft" : "";

const oneLine = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

/**
 * Whose a work is, as the names of its authors: they are kept as one line with "; " between
 * them, the first author first, and a work that has one author is kept as that name alone.
 */
export const authorsOf = (creator) =>
  String(creator ?? "")
    .split(";")
    .map(oneLine)
    .filter(Boolean);

/** where else a work is to be found, besides its link: the addresses that are kept of it, one to a line */
export const moreLinksOf = (post) =>
  String(post?.more_links ?? "")
    .split("\n")
    .map(oneLine)
    .filter(Boolean);

/** an address that leads out of the forum: http or https, and nothing else */
export function outwardLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * What a form says of a work, set straight: { values, error }. `get` reads a
 * field of the form by name, and `all` every field of that name, where the
 * form has several: a work may have several authors, each typed in a box of
 * its own (or in one box, with a semicolon between them), and may be found
 * at several addresses, of which the first is its link and the rest are
 * typed under it. A work needs a title; the rest may be left out.
 * `kept(link)` says whether a link that is the address of a PDF kept here
 * leads to one that is. A form that does not ask for the work's own text
 * says nothing of it (`text` is then undefined), and what is kept stays;
 * and so with the further addresses (`moreLinks`).
 */
export function readWork(get, { kept = () => true, all = (name) => [get(name)].filter((value) => value != null) } = {}) {
  const text = get("text");
  const authors = all("creator").flatMap(authorsOf);
  const asked = all("more_link");
  const further = asked.map(oneLine).filter(Boolean);
  const values = {
    title: oneLine(get("title")),
    creator: authors.join("; "),
    medium: [...MEDIA, ...OLDER].includes(get("medium")) ? get("medium") : "",
    link: oneLine(get("link")),
    body: String(get("body") ?? "").replace(/\r\n?/g, "\n").trim(),
    ...(text != null && { text: String(text).replace(/\r\n?/g, "\n").trim() }),
  };
  // a work with no link of its own but others under it is found at the first of those
  if (!values.link && further.length > 0) values.link = further.shift();
  const long = Object.keys(MOST).find((key) => (key === "creator" ? authors.some((name) => name.length > MOST.creator) : (values[key] ?? "").length > MOST[key]));
  const paper = PAPER.test(values.link);
  const reached = further.map(outwardLink);
  const error = !values.title
    ? "A work needs its title."
    : long
      ? `Keep ${{ body: "the notes", creator: "each author" }[long] ?? `the ${long}`} under ${MOST[long]} characters.`
      : authors.length > MOST_AUTHORS
        ? `A work can have up to ${MOST_AUTHORS} authors.`
        : paper && !kept(values.link)
          ? "That PDF is not here. Upload it again, or give a link instead."
          : (values.link && !paper && !outwardLink(values.link)) || reached.includes(null) || further.some((link) => link.length > MOST.link)
            ? "A link should be a web address, beginning with https://, or a PDF uploaded here."
            : further.length > MOST_LINKS
              ? `A work can have up to ${MOST_LINKS + 1} links.`
              : null;
  if (values.link && !paper && !error) values.link = outwardLink(values.link);
  // what the form says of the further addresses: each as a browser would write it, none twice, and none that is the link itself
  if (asked.length > 0) values.moreLinks = error ? further.join("\n") : [...new Set(reached)].filter((link) => link !== values.link).join("\n");
  return { values, error };
}

/**
 * What a form says of a piece that is for those who keep the corpus to say, set straight:
 * { values, error }. Only what the form asks for is in `values`, and only that is saved: the
 * rest of what is kept of the piece stays as it is. `work` says the piece is one made elsewhere,
 * whose annotation is its text and is read with it, and of which the form asks whether it shows
 * and tells, whether it is for the wider public, whether it is one of the founding texts, and where it stands in the
 * order those are read in. One written here has a letter after its
 * title, and which of the two layers it is of, where the form asks. Nothing else is said of a
 * piece written here: the claims are the bullets of the Claims piece's own text (what was once
 * typed of them in a box of their own is kept as it was, and no form asks for it), and whether
 * a piece is for the wider public is said in the list of every piece.
 */
export function readCuration(get, { work }) {
  const read = get("reading") == null ? null : String(get("reading")).trim();
  const values = work
    ? {
        showTell: get("show_tell") === "1",
        missionaria: get("missionaria") === "1",
        // (a form that does not ask whether a work is foundational leaves it as it is kept: the form that asks says
        // so, with a field that is sent whether or not the box is ticked)
        ...(get("foundational_asked") === "1" && { foundational: get("foundational") === "1" }),
        // (nor does one that does not ask where it stands in the order the founding texts are read in; the box left
        // empty says it stands nowhere in it. What was typed is handed back as it was, if it is no such number)
        ...(read !== null && { reading: READING.test(read) ? Number(read) : read || null }),
      }
    : {
        hand: oneLine(get("hand")),
        // a form that does not ask which layer leaves the piece in the one it is of
        ...(LAYERS.includes(get("layer")) && { layer: get("layer") }),
      };
  const error =
    !/^[\p{L}\p{N}]*$/u.test(values.hand ?? "") || [...(values.hand ?? "")].length > MOST_HAND
      ? "The superscript is one letter, or two: B, C."
      : typeof values.reading === "string"
        ? `The reading order is a number from 1 to ${MOST_READ}: 1 for the text that is read first. Leave it empty for a text that has no place in it.`
        : null;
  return { values, error };
}

/* how many texts the order the founding texts are read in can run to, and a place in it as it is typed */
export const MOST_READ = 99;
const READING = /^[1-9]\d?$/;

/** a place in the reading order as it is written before a title: a Roman numeral, or nothing for no place */
export function numeral(place) {
  const n = Number(place);
  if (!Number.isInteger(n) || n < 1 || n > MOST_READ) return "";
  return ["", "X", "XX", "XXX", "XL", "L", "LX", "LXX", "LXXX", "XC"][Math.floor(n / 10)] + ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][n % 10];
}

/** the type of a work as it is written under its title: nothing, for one whose type was never said */
export const typeOf = (medium) => (medium && medium !== "Other" ? medium : "");

/**
 * Whose a work is, in a word: the family name of its first author, which is
 * the last word of the name as it is usually written, or what stands before
 * a comma. "And others", where that was typed after the name, is no part of it.
 */
export function surname(creator) {
  const name = (authorsOf(creator)[0] ?? "").replace(/[\s,]+(?:et\.?\s+al\.?|and\s+others)$/i, "");
  if (name.includes(",")) return name.split(",")[0].trim();
  return name.split(" ").pop();
}

/** the authors of a work as they are said together: one name, two with "and" between them, more with commas and then "and" */
export function authorsSaid(creator) {
  const names = authorsOf(creator);
  // names written family name first have commas of their own, and are told apart by semicolons
  if (names.some((name) => name.includes(","))) return names.join("; ");
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Whose a work is and what type of thing, as they are written together: every author of it;
 * or `short`, as the list of every piece has it, the family name of the first alone.
 */
export const byline = (post, { short = false } = {}) =>
  [short ? surname(post.creator) : authorsSaid(post.creator), typeOf(post.medium)].filter(Boolean).join(" · ");
