#!/usr/bin/env node
/*
 * Brings a piece written elsewhere into the forum: a Markdown file, and the
 * pictures that lie beside it. It does what an editor does by hand on New
 * Piece (adds the pictures, puts each where the text names it, saves), and
 * nothing else. It only adds: no piece, picture or comment that is here is
 * changed or taken away, and a piece whose title is here already is left
 * alone, so that running it twice keeps it once.
 *
 *   node bin/piece-import.mjs <piece.md>                    says what would be kept, and keeps nothing
 *   node bin/piece-import.mjs <piece.md> --write            keeps it, not published: it is in Editorial,
 *                                                           to be read over and published from there
 *   node bin/piece-import.mjs <piece.md> --write --publish  keeps it and publishes it
 *   node bin/piece-import.mjs <piece.md> --by <screen name> whose piece it is: the main admin's unless said
 *   node bin/piece-import.mjs <piece.md> --comment "<words>"
 *                                                           a comment kept with it, for those who edit
 *
 * The file is the text as the forum keeps it (see src/render.mjs): a blank
 * line between paragraphs, "## " before a heading, and so on. Its first line
 * is its title, as "# The Title". A picture that lies beside the file is
 * named where it is to stand, alone on a line:
 *
 *     ![What it shows](plate-1.svg "Its caption, if it has one")
 *     ![What it shows](sketch.png#w=40)        set 40 hundredths of the column wide
 *
 * Each is kept among the forum's pictures and its address is put in the text.
 * A picture from elsewhere on the web, or one the forum keeps already
 * (/media/…), is left as it is written.
 *
 * A diagram is written in the text itself, as it is in the forum: a block
 * marked tikz, with its caption after that word. It is kept as written, and
 * the forum draws it with its own LaTeX when the piece is first opened.
 *
 * Like the forum it reads DATA_DIR. Try it on a copy first, and back the data
 * folder up before keeping anything in the forum's own (see README, "Never
 * erase the site's data"). The files themselves are not for git, which anyone
 * can read: keep them outside this folder.
 */

import { readFileSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { notAsRoot } from "../src/own-user.mjs";

notAsRoot("as-forum node /app/server/bin/piece-import.mjs");

const VALUED = new Set(["--by", "--comment"]);
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const valueOf = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : (args[at + 1] ?? null);
};
const file = args.find((arg, i) => !arg.startsWith("--") && !VALUED.has(args[i - 1]));
if (!file || flag("--help")) {
  console.error('Usage: node bin/piece-import.mjs <piece.md> [--by <screen name>] [--comment "<words>"] [--write [--publish]]');
  process.exit(file ? 0 : 1);
}
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

/* ------------------------------------------------------------- reading */

let source;
try {
  source = readFileSync(file, "utf8");
} catch {
  stop(`${file} could not be read.`);
}
const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
const opening = lines.findIndex((line) => line.trim());
const heading = opening === -1 ? null : /^#\s+(.+?)\s*#*\s*$/.exec(lines[opening]);
if (!heading) stop(`${file} should begin with its title, as "# The Title".`);
const title = heading[1].replace(/\s+/g, " ");
if (title.length > 200) stop("Keep the title under 200 characters.");
const written = lines.slice(opening + 1).join("\n").trim();
if (!written) stop(`${file} has a title and no text.`);

/* a picture as Markdown names one: what it shows, where it is, and a caption if it has one */
const PICTURE = /!\[([^\]\n]*)\]\(\s*([^()\s]+)((?:\s+"[^"\n]*")?)\s*\)/g;
/* how a picture is to be set, said after its name as the forum says it after its address (see PLACED in src/render.mjs) */
const SET = /#(?:w=\d{1,3}|left|right|w=\d{1,3},(?:left|right))$/i;
const folder = resolve(dirname(file));

/** the file a picture's name leads to, if it is one beside the text: null for one from the web or kept here already */
function beside(where) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(where) || where.startsWith("/")) return null;
  const name = where.replace(SET, "");
  const path = resolve(folder, decodeURIComponent(name));
  if (isAbsolute(name) || !path.startsWith(folder + sep)) stop(`${where} is not beside ${basename(file)}: a picture is named by a file in the same folder.`);
  return { name, path, set: where.slice(name.length) };
}

const pictures = new Map();
for (const [, , where] of written.matchAll(PICTURE)) {
  const found = beside(where);
  if (!found || pictures.has(found.name)) continue;
  let size = null;
  try {
    size = statSync(found.path).size;
  } catch {
    stop(`${found.name} is named in the text and is not in ${folder}.`);
  }
  pictures.set(found.name, { path: found.path, size });
}

/* ------------------------------------------------------------- keeping */

// the database is opened when these are loaded, so not before the checks above
const { config } = await import("../src/config.mjs");
const { db, posts, remarks, users } = await import("../src/db.mjs");
const { keep, kindOf } = await import("../src/media.mjs");
const { diagrams } = await import("../src/render.mjs");
const { postSaved } = await import("../src/weave.mjs");

const megabytes = Math.round(config.maxUploadBytes / 1024 / 1024);
for (const [name, picture] of pictures) {
  if (picture.size > config.maxUploadBytes) stop(`${name} is larger than a picture can be here, which is ${megabytes} MB.`);
  picture.bytes = readFileSync(picture.path);
  if (!kindOf(picture.bytes)) stop(`${name} is not a picture that can be shown here. Use a PNG, JPEG, GIF, WebP, AVIF or SVG.`);
}
if (Buffer.byteLength(written) > config.maxBodyBytes) stop("The text is longer than a piece can be here.");

// diagrams are drawn by the forum when the piece is opened; here it is only seen that each can be
const drawn = diagrams(written);
if (drawn.length > config.maxDiagrams) stop(`There are ${drawn.length} diagrams in the text, and the forum draws ${config.maxDiagrams} in one piece.`);
const long = drawn.findIndex((each) => each.length > config.maxDiagramLength);
if (long !== -1) stop(`The ${drawn.length === 1 ? "diagram" : `diagram that begins "${drawn[long].slice(0, 40).replace(/\s+/g, " ")}…"`} is longer than one can be here, which is ${config.maxDiagramLength} characters.`);

const by = valueOf("--by");
const keeper = by ? users.byUsername(by) : users.main();
if (!keeper) stop(by ? `Nobody here signs in as ${by}.` : "There is no main admin for the piece to be the piece of. Say whose it is with --by <screen name>.");
const comment = (valueOf("--comment") || "").trim();
const publish = flag("--publish");

const FENCED = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[`~]*[ \t]*$/gm;
const words = written.replace(FENCED, " ").replace(PICTURE, " ").split(/\s+/).filter(Boolean).length;
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
console.log(`${file}: “${title}”, about ${words} words, ${count(pictures.size, "picture")}${drawn.length ? `, ${count(drawn.length, "diagram")}` : ""}.`);
for (const [name, picture] of pictures) console.log(`  ${name}  ${Math.max(1, Math.round(picture.size / 1024))} KB`);
console.log(`It would be a piece of ${keeper.name}'s, ${publish ? "published" : "not published"}${comment ? ", with a comment for those who edit" : ""}.`);

const here = db.prepare("SELECT id, status FROM posts WHERE kind = 'writing' AND title = ? COLLATE NOCASE ORDER BY id LIMIT 1").get(title);
if (here) {
  console.log(`A piece of that title is here already (/p/${here.id}, ${here.status === "published" ? "published" : "not published"}). Nothing was kept.`);
  process.exit(0);
}
if (!flag("--write")) {
  console.log("Nothing was kept. Run it again with --write to keep it.");
  process.exit(0);
}

// the pictures first, as they are added first by hand; then the text, with the address of each where its name was
const kept = new Map();
for (const [name, picture] of pictures) kept.set(name, await keep(picture.bytes, { userId: keeper.id, original: basename(name) }));
const body = written.replace(PICTURE, (whole, shows, where, caption) => {
  const found = beside(where);
  return found ? `![${shows}](${kept.get(found.name)}${found.set}${caption})` : whole;
});
const id = posts.create({
  authorId: keeper.id,
  title,
  body,
  status: publish ? "published" : "draft",
  stage: publish ? "finished" : "drafted",
});
postSaved(id, { by: keeper.id });
if (comment) remarks.add({ postId: id, userId: keeper.id, body: comment });
console.log(`Kept as /p/${id}${publish ? ", and published." : ". It is not published: it is in Editorial, to be read over and published from there."}`);
