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
export const MEDIA = ["Book (whole)", "Book (part)", "Essay", "Paper", "Passage", "Site", "Film", "Video", "Image"];

/* what one could be said to be before those were chosen: a work that was called one of these keeps the word until it is given another */
const OLDER = ["Painting", "Poem", "Play", "Music", "Talk", "Game", "Other"];

/* the two layers of the corpus: the foundations, which every work made elsewhere is of, and the apocrypha */
export const LAYERS = ["foundations", "apocrypha"];

const MOST = { title: 200, creator: 160, link: 600, body: 20_000, text: 600_000 };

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
 * field of the form by name. A work needs a title; the rest may be left out.
 * `kept(link)` says whether a link that is the address of a PDF kept here
 * leads to one that is. A form that does not ask for the work's own text
 * says nothing of it (`text` is then undefined), and what is kept stays.
 */
export function readWork(get, { kept = () => true } = {}) {
  const text = get("text");
  const values = {
    title: oneLine(get("title")),
    creator: oneLine(get("creator")),
    medium: [...MEDIA, ...OLDER].includes(get("medium")) ? get("medium") : "",
    link: oneLine(get("link")),
    body: String(get("body") ?? "").replace(/\r\n?/g, "\n").trim(),
    ...(text != null && { text: String(text).replace(/\r\n?/g, "\n").trim() }),
  };
  const long = Object.keys(MOST).find((key) => (values[key] ?? "").length > MOST[key]);
  const paper = PAPER.test(values.link);
  const error = !values.title
    ? "A work needs its title."
    : long
      ? `Keep ${{ body: "the annotation", creator: "the author" }[long] ?? `the ${long}`} under ${MOST[long]} characters.`
      : paper && !kept(values.link)
        ? "That PDF is not here. Upload it again, or give a link instead."
        : values.link && !paper && !outwardLink(values.link)
          ? "The link should be a web address, beginning with https://, or a PDF uploaded here."
          : null;
  if (values.link && !paper && !error) values.link = outwardLink(values.link);
  return { values, error };
}

/**
 * What a form says of a piece that is for those who keep the corpus to say, set straight:
 * { values, error }. Only what the form asks for is in `values`, and only that is saved: the
 * rest of what is kept of the piece stays as it is. `work` says the piece is one made elsewhere,
 * whose annotation is its text and is read with it, and of which the form asks whether it shows
 * and tells and whether it is for the wider public. One written here has a letter after its
 * title; which of the two layers it is of, where the form asks; and where it is the piece the
 * corpus is drawn around, `centre`, its claims. No other piece written here has anything said of
 * it on the corpus, and whether one is for the wider public is said in the list of every piece.
 */
export function readCuration(get, { work, centre = false }) {
  const values = work
    ? { showTell: get("show_tell") === "1", missionaria: get("missionaria") === "1" }
    : {
        hand: oneLine(get("hand")),
        // a form that does not ask which layer leaves the piece in the one it is of
        ...(LAYERS.includes(get("layer")) && { layer: get("layer") }),
        ...(centre && { annotation: String(get("annotation") ?? "").replace(/\r\n?/g, "\n").trim() }),
      };
  const error =
    (values.annotation ?? "").length > MOST_ANNOTATION
      ? `Keep the claims under ${MOST_ANNOTATION} characters.`
      : !/^[\p{L}\p{N}]*$/u.test(values.hand ?? "") || [...(values.hand ?? "")].length > MOST_HAND
        ? "The superscript is one letter, or two: B, C."
        : null;
  return { values, error };
}

/** the type of a work as it is written under its title: nothing, for one whose type was never said */
export const typeOf = (medium) => (medium && medium !== "Other" ? medium : "");

/**
 * Whose a work is, in a word: the family name, which is the last word of the
 * name as it is usually written, or what stands before a comma.
 */
export function surname(creator) {
  const name = oneLine(creator);
  if (name.includes(",")) return name.split(",")[0].trim();
  return name.split(" ").pop();
}

/** whose a work is and what type of thing, as they are written together under its title */
export const byline = (post, { short = false } = {}) =>
  [short ? surname(post.creator) : oneLine(post.creator), typeOf(post.medium)].filter(Boolean).join(" · ");
