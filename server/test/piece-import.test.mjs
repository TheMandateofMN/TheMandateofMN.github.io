/*
 * Bringing a piece written elsewhere into the forum (bin/piece-import.mjs):
 * a Markdown file and the pictures beside it. It says what it would keep
 * before it keeps anything, keeps a piece once however often it is run, and
 * changes nothing that was here before it.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-piece-import-test-"));
process.env.DATA_DIR = scratch;

const { db, posts, remarks, revisions, users } = await import("../src/db.mjs");

after(() => rmSync(scratch, { recursive: true, force: true }));

const keeper = users.create({ username: "lillian", name: "Lillian Tern", role: "admin", passwordHash: "x" });
users.setMain(keeper);
const other = users.create({ username: "ada", name: "Ada Quill", role: "admin", passwordHash: "x" });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("not much of a picture")]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="1"/></svg>\n';

/** a folder with a piece in it: its text, and whatever files lie beside it */
function folderOf(text, files = {}) {
  const folder = mkdtempSync(join(scratch, "piece-"));
  writeFileSync(join(folder, "piece.md"), text);
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(folder, name), bytes);
  return join(folder, "piece.md");
}

function run(...args) {
  const done = spawnSync(process.execPath, [join(SERVER_ROOT, "bin", "piece-import.mjs"), ...args], {
    env: { ...process.env, DATA_DIR: scratch },
    encoding: "utf8",
  });
  return { code: done.status, out: done.stdout, err: done.stderr };
}

const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const kept = () => ({ posts: count("posts"), media: count("media"), comments: count("post_comments") });
const pictureFiles = () => (existsSync(join(scratch, "media")) ? readdirSync(join(scratch, "media")) : []);
const byTitle = (title) => db.prepare("SELECT * FROM posts WHERE title = ?").get(title);

const SOWER = [
  "# The Sower",
  "",
  '![A plate](plate.svg "Plate I. What it shows, (so to say).")',
  "",
  "The first paragraph, with *a title* in it.",
  "",
  "## A heading",
  "",
  "![A sketch](sketch.png#w=40)",
  "",
  "![From elsewhere](https://example.org/far.png)",
  "",
  "The last paragraph.",
  "",
].join("\n");

test("it says what it would keep, and keeps nothing until it is told to", () => {
  const before = kept();
  const said = run(folderOf(SOWER, { "plate.svg": SVG, "sketch.png": PNG }));
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, /“The Sower”/);
  assert.match(said.out, /2 pictures/);
  assert.match(said.out, /a piece of Lillian Tern's, not published/);
  assert.match(said.out, /Nothing was kept/);
  assert.deepEqual(kept(), before);
  assert.deepEqual(pictureFiles(), []);
});

test("told to, it keeps the pictures and the piece, each picture where it was named, and does not publish it", () => {
  const file = folderOf(SOWER, { "plate.svg": SVG, "sketch.png": PNG });
  const said = run(file, "--write", "--comment", "[To be read over. From elsewhere.]");
  assert.equal(said.code, 0, said.err);
  const post = byTitle("The Sower");
  assert.ok(post, said.out);
  assert.match(said.out, new RegExp(`Kept as /p/${post.id}\\.`));
  assert.equal(post.author_id, keeper);
  assert.equal(post.status, "draft");
  assert.equal(post.stage, "drafted");
  assert.equal(post.published_at, null);
  assert.equal(post.kind, "writing");
  assert.equal(post.layer, "apocrypha");

  // the title is its title and not its first line; the text is as it was written, but for where the pictures are
  const lines = post.body.split("\n");
  assert.match(lines[0], /^!\[A plate\]\(\/media\/[a-z0-9]+\.svg "Plate I\. What it shows, \(so to say\)\."\)$/);
  assert.match(post.body, /!\[A sketch\]\(\/media\/[a-z0-9]+\.png#w=40\)/);
  assert.match(post.body, /!\[From elsewhere\]\(https:\/\/example\.org\/far\.png\)/);
  assert.equal(
    post.body.replace(/\/media\/[a-z0-9]+\.svg/, "plate.svg").replace(/\/media\/[a-z0-9]+\.png/, "sketch.png"),
    SOWER.split("\n").slice(2).join("\n").trim()
  );

  // the pictures are the forum's own now: the files as they were, and a row for each
  const names = [...post.body.matchAll(/\/media\/([a-z0-9]+\.[a-z]+)/g)].map((found) => found[1]);
  assert.equal(names.length, 2);
  assert.deepEqual(pictureFiles().sort(), [...names].sort());
  assert.equal(readFileSync(join(scratch, "media", names[0]), "utf8"), SVG);
  assert.deepEqual(readFileSync(join(scratch, "media", names[1])), PNG);
  const rows = db.prepare("SELECT name, user_id, type, original FROM media ORDER BY id").all();
  assert.deepEqual(
    rows.map((row) => [row.name, row.user_id, row.type, row.original]),
    [
      [names[0], keeper, "image/svg+xml", "plate.svg"],
      [names[1], keeper, "image/png", "sketch.png"],
    ]
  );

  // the comment is for those who edit, and a piece that is not published has no versions yet
  assert.deepEqual(remarks.byPost(post.id).map((each) => [each.user_id, each.body]), [[keeper, "[To be read over. From elsewhere.]"]]);
  assert.equal(revisions.latest(post.id), undefined);
});

test("run again, it keeps nothing more: a piece whose title is here is left alone", () => {
  const before = kept();
  const files = pictureFiles().length;
  const post = byTitle("The Sower");
  const said = run(folderOf(SOWER.replace("The last paragraph.", "Another ending."), { "plate.svg": SVG, "sketch.png": PNG }), "--write", "--publish");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, new RegExp(`A piece of that title is here already \\(/p/${post.id}, not published\\)\\. Nothing was kept\\.`));
  assert.deepEqual(kept(), before);
  assert.equal(pictureFiles().length, files);
  assert.deepEqual(byTitle("The Sower"), post);
});

test("with --publish it is published as the form would publish it, and with --by it is that member's", () => {
  const said = run(folderOf("# Talents\n\nOnly words, *these*.\n"), "--write", "--publish", "--by", "ada");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, /and published\./);
  const post = byTitle("Talents");
  assert.equal(post.author_id, other);
  assert.equal(post.status, "published");
  assert.equal(post.stage, "finished");
  assert.ok(post.published_at);
  assert.equal(post.body, "Only words, *these*.");
  const version = revisions.latest(post.id);
  assert.equal(version.body, post.body);
  assert.equal(version.title, "Talents");
  // it came in at the foot of the list, under what was there
  assert.equal(posts.ledger().at(-1).id, post.id);
});

test("a diagram is part of the text: it is counted, not read as words, and kept as it was written for the forum to draw", () => {
  const drawing = ["```tikz Figure 1. A line, and what it is.", "\\draw[->] (0,0) -- (2,1) node[right] {$u_A$};", "", "\\fill (1,0.5) circle (1.5pt);", "```"].join("\n");
  const text = `# Drawn\n\nFour words before it.\n\n${drawing}\n\nAnd four after it.\n`;
  const said = run(folderOf(text), "--write");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, /“Drawn”, about 8 words, 0 pictures, 1 diagram\./);
  assert.equal(byTitle("Drawn").body, text.split("\n").slice(2).join("\n").trim());
});

test("what it cannot keep whole it does not keep at all", () => {
  const before = kept();
  const files = pictureFiles().length;
  const refused = (text, beside, pattern, ...more) => {
    const said = run(folderOf(text, beside), "--write", ...more);
    assert.equal(said.code, 1, said.out);
    assert.match(said.err, pattern);
  };
  refused("No title here.\n\nOnly words.\n", {}, /should begin with its title/);
  refused("# Only a title\n", {}, /has a title and no text/);
  refused("# Missing\n\n![One](here.png)\n\n![Two](gone.png)\n", { "here.png": PNG }, /gone\.png is named in the text and is not in/);
  refused("# Not a picture\n\n![One](here.png)\n\n![Two](words.png)\n", { "here.png": PNG, "words.png": "only words" }, /words\.png is not a picture/);
  refused("# Outside\n\n![One](../piece.md)\n", {}, /is not beside piece\.md/);
  refused("# Nobody's\n\nWords.\n", {}, /Nobody here signs in as nobody/, "--by", "nobody");
  refused(`# Too long\n\n\`\`\`tikz\n${"\\draw (0,0) -- (1,1);\n".repeat(1200)}\`\`\`\n`, {}, /The diagram is longer than one can be here/);
  assert.deepEqual(kept(), before);
  assert.equal(pictureFiles().length, files);
});

test("nothing that was here before is changed by it", () => {
  const old = posts.create({ authorId: keeper, title: "Kept before", body: "As it was.", status: "published", stage: "finished" });
  const was = { post: posts.byId(old), sower: byTitle("The Sower"), media: db.prepare("SELECT * FROM media ORDER BY id").all() };
  mkdirSync(join(scratch, "media"), { recursive: true });
  const said = run(folderOf("# Kept after\n\n![Another sketch](other.png)\n\nWords.\n", { "other.png": Buffer.concat([PNG, Buffer.from("!")]) }), "--write");
  assert.equal(said.code, 0, said.err);
  assert.deepEqual(posts.byId(old), was.post);
  assert.deepEqual(byTitle("The Sower"), was.sower);
  assert.deepEqual(db.prepare("SELECT * FROM media ORDER BY id").all().slice(0, was.media.length), was.media);
  assert.equal(count("media"), was.media.length + 1);
});

test("a picture that is here already, the same file under the same name, is not kept twice", () => {
  const before = kept();
  const files = pictureFiles().length;
  const address = /\/media\/[a-z0-9]+\.png/.exec(byTitle("The Sower").body)[0];
  // the same name with other bytes is another picture, and so is the same bytes under another name
  const text = "# Seen before\n\n![The sketch again](sketch.png#w=30)\n\n![Not it](plate.svg)\n\n![Nor this](copy.png)\n";
  const said = run(folderOf(text, { "sketch.png": PNG, "plate.svg": SVG.replace("r=\"1\"", "r=\"2\""), "copy.png": PNG }), "--write");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, /sketch\.png {2}1 KB {2}\(here already\)/);
  assert.doesNotMatch(said.out, /(plate\.svg|copy\.png).*here already/);
  assert.ok(byTitle("Seen before").body.startsWith(`![The sketch again](${address}#w=30)`));
  assert.equal(count("media"), before.media + 2);
  assert.equal(pictureFiles().length, files + 2);
});

/* ------------------------------------------------------------ rewording */

const PUBLISHED = "# Reworded\n\n![A sketch](sketch.png#w=40)\n\nAs it was first said.\n";
const AGAIN = "# Reworded\n\n![A sketch](sketch.png#w=40)\n\n![A newer one](newer.png)\n\nAs it is said now.\n";
const NEWER = Buffer.concat([PNG, Buffer.from(" and newer")]);

test("told --reword, it says what it would do to a published piece of that title, and does nothing until told to", () => {
  assert.equal(run(folderOf(PUBLISHED, { "sketch.png": PNG }), "--write", "--publish", "--by", "ada").code, 0);
  const post = byTitle("Reworded");
  const before = kept();
  const versions = count("revisions");
  const said = run(folderOf(AGAIN, { "sketch.png": PNG, "newer.png": NEWER }), "--reword");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, new RegExp(`The piece of that title \\(/p/${post.id}\\) would be given this wording by Lillian Tern\\. The wording it has stays among its versions\\.`));
  assert.match(said.out, /Nothing was kept/);
  assert.deepEqual(kept(), before);
  assert.equal(count("revisions"), versions);
  assert.deepEqual(byTitle("Reworded"), post);
});

test("told to, it gives the piece the new wording as saving it in the forum would, and what it said before is kept as a version", () => {
  const was = byTitle("Reworded");
  const before = kept();
  const said = run(folderOf(AGAIN, { "sketch.png": PNG, "newer.png": NEWER }), "--reword", "--write", "--summary", "A newer sketch, and the last line.");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, new RegExp(`/p/${was.id} has this wording now, as version 2\\. What it said before is version 1\\.`));
  const post = byTitle("Reworded");

  // only the wording changed: it is the same piece, of the same member, published when it was
  assert.match(post.body, /^!\[A sketch\]\(\/media\/[a-z0-9]+\.png#w=40\)\n\n!\[A newer one\]\(\/media\/[a-z0-9]+\.png\)\n\nAs it is said now\.$/);
  assert.notEqual(post.updated_at, undefined);
  for (const column of ["id", "author_id", "title", "status", "stage", "kind", "layer", "published_at", "created_at"]) assert.equal(post[column], was[column], column);
  assert.equal(post.author_id, other);

  // the picture that was here is used where it is; only the new one is kept
  assert.equal(/\/media\/[a-z0-9]+\.png/.exec(post.body)[0], /\/media\/[a-z0-9]+\.png/.exec(was.body)[0]);
  assert.deepEqual(kept(), { ...before, media: before.media + 1 });

  // both wordings are among its versions: the one it had, untouched, and the one it has, with who and why
  const [now, then] = revisions.list(post.id);
  assert.equal(revisions.list(post.id).length, 2);
  assert.equal(then.body, was.body);
  assert.equal(now.body, post.body);
  assert.equal(now.summary, "A newer sketch, and the last line.");
  assert.equal(now.user_id, keeper);
});

test("run again with the same wording, it changes nothing and keeps no version", () => {
  const was = byTitle("Reworded");
  const before = kept();
  const versions = count("revisions");
  const said = run(folderOf(AGAIN, { "sketch.png": PNG, "newer.png": NEWER }), "--reword", "--write");
  assert.equal(said.code, 0, said.err);
  assert.match(said.out, /has this wording already\. Nothing was kept\./);
  assert.deepEqual(byTitle("Reworded"), was);
  assert.deepEqual(kept(), before);
  assert.equal(count("revisions"), versions);
});

test("it rewords nothing whose present wording would not be kept", () => {
  const before = kept();
  const versions = count("revisions");
  const refused = (text, pattern) => {
    const said = run(folderOf(text), "--reword", "--write");
    assert.equal(said.code, 1, said.out);
    assert.match(said.err, pattern);
  };
  // no such piece: it is not made one by --reword
  refused("# Never kept\n\nWords.\n", /No piece of that title is here to be reworded/);
  // a piece that is not published has no versions
  const sower = byTitle("The Sower");
  refused("# The Sower\n\nOther words.\n", /is not published, so nothing would keep the wording it has/);
  assert.deepEqual(byTitle("The Sower"), sower);
  // a published piece whose wording was put there without a version being kept of it
  const bare = posts.create({ authorId: keeper, title: "Bare", body: "Put here by other means.", status: "published", stage: "finished" });
  refused("# Bare\n\nOther words.\n", /is not among its versions, so it would not be kept/);
  assert.equal(posts.byId(bare).body, "Put here by other means.");
  assert.deepEqual(kept(), { ...before, posts: before.posts + 1 });
  assert.equal(count("revisions"), versions);
});
