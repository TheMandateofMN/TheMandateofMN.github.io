/*
 * Bringing a forum's database up to date takes nothing away from it. This
 * makes a database as it stood before each of the latest steps, with pieces
 * and members in it, lets the forum bring it up to date, and holds every row
 * to what it was but for what that step says it changes.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = mkdtempSync(join(tmpdir(), "gesserit-migrate-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** runs a little of the forum's own code against the scratch database, as a program of its own, and gives back what it printed */
const forum = (code) =>
  execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: SERVER_ROOT,
    env: { ...process.env, DATA_DIR: scratch },
    encoding: "utf8",
  });

/** every row of every table, by table: the rows of each in one order, whatever order they are kept in */
function everything(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const inOrder = (rows) => rows.map((row) => JSON.stringify(row, (_, value) => (typeof value === "bigint" ? String(value) : ArrayBuffer.isView(value) ? Buffer.from(value).toString("hex") : value))).sort();
  return Object.fromEntries(tables.map(({ name }) => [name, inOrder(db.prepare(`SELECT * FROM "${name}"`).all())]));
}

/**
 * Puts a database made today back to how one stood before the nineteenth step, which added to
 * pieces their layer and their shape on the corpus and to members their place in the list.
 * (Only ever done here, to a scratch database: the forum itself never takes a column away.)
 */
function beforeTheNineteenth(db) {
  db.exec("ALTER TABLE posts DROP COLUMN layer");
  db.exec("ALTER TABLE posts DROP COLUMN corpus_w");
  db.exec("ALTER TABLE users DROP COLUMN position");
}

/** the rows of a table as kept by everything(), read back, by id; and the pieces and the members without what the nineteenth step added to each */
const rowsOf = (kept) => kept.map((row) => JSON.parse(row)).sort((a, b) => a.id - b.id);
const piecesBefore = (kept) => rowsOf(kept).map(({ layer: _layer, corpus_w: _w, ...rest }) => rest);
const membersBefore = (kept) => rowsOf(kept).map(({ position: _position, ...rest }) => rest);

test("the eighteenth step marks what is published as completed and pins the piece the corpus was drawn around, and changes nothing else", () => {
  // a forum with a keeper and a member, and pieces at every stage, made by the forum itself
  const ids = JSON.parse(
    forum(`
      const { posts, users } = await import("./src/db.mjs");
      const keeper = users.create({ username: "lillian", name: "Lillian Tern", role: "admin", passwordHash: "x" });
      const member = users.create({ username: "mira", name: "Mira Okafor", role: "admin", passwordHash: "x" });
      users.setMain(keeper);
      const write = (fields) => posts.create({ authorId: keeper, ...fields });
      const first = write({ title: "The first of the canon", body: "Where it began.", status: "published" });
      const second = write({ title: "The second", body: "What followed.", status: "published" });
      const begun = write({ title: "Begun", body: "Half of it.", status: "draft" });
      const bare = write({ title: "Only a title", body: "", status: "draft", stage: "not-started" });
      const hers = posts.create({ authorId: member, title: "Another's, and earlier in no way", body: "By someone else.", status: "published" });
      const work = write({ title: "A book", body: "An annotation.", status: "published", work: { creator: "Someone", medium: "Essay", link: null } });
      posts.curate(second, { annotation: "Said of the second.", showTell: true, missionaria: true });
      console.log(JSON.stringify({ first, second, begun, bare, hers, work }));
    `)
  );

  // put back to how it stood before the step: what was published was said to be in progress, and no centre was chosen
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 18);
  db.exec("UPDATE posts SET stage = 'in-progress' WHERE status = 'published'");
  db.exec("DELETE FROM settings WHERE key = 'corpus_centre'");
  db.exec("PRAGMA user_version = 17");
  beforeTheNineteenth(db);
  const before = everything(db);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));

  const after = everything(new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true }));
  // no table is gone, and none has lost a row
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const table of Object.keys(before)) assert.ok(after[table].length >= before[table].length, `${table} has every row it had`);

  // of the pieces, only how far along the published ones are said to be has changed
  const rows = (kept) => kept.map((row) => JSON.parse(row)).sort((a, b) => a.id - b.id);
  const stage = Object.fromEntries(rows(after.posts).map((post) => [post.id, post.stage]));
  assert.deepEqual(
    [stage[ids.first], stage[ids.second], stage[ids.hers], stage[ids.work], stage[ids.begun], stage[ids.bare]],
    ["finished", "finished", "finished", "finished", "in-progress", "not-started"]
  );
  const but = (kept) => piecesBefore(kept).map(({ stage: _, ...rest }) => rest);
  assert.deepEqual(but(after.posts), but(before.posts), "every title, text, mark and date of every piece is as it was");

  // the earliest of the canon, which the corpus was drawn around unasked, is written down as pinned; no other setting changed
  const settings = (kept) => Object.fromEntries(kept.map((row) => JSON.parse(row)).map((row) => [row.key, row.value]));
  assert.deepEqual(settings(after.settings), { ...settings(before.settings), corpus_centre: String(ids.first) });

  // and everything else the forum holds is exactly as it was (the members but for their place in the list, which a later step gives them)
  for (const table of Object.keys(before)) {
    if (table === "posts" || table === "settings") continue;
    if (table === "users") assert.deepEqual(membersBefore(after.users), membersBefore(before.users), table);
    else assert.deepEqual(after[table], before[table], table);
  }
});

test("a centre that was already chosen is left as it is", () => {
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const second = db.prepare("SELECT id FROM posts WHERE title = 'The second'").get().id;
  db.prepare("INSERT INTO settings (key, value) VALUES ('corpus_centre', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(second));
  db.exec("PRAGMA user_version = 17");
  beforeTheNineteenth(db);
  db.close();
  forum(`await import("./src/db.mjs");`);
  const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
  assert.equal(now.prepare("SELECT value FROM settings WHERE key = 'corpus_centre'").get().value, String(second));
  now.close();
});

test("the nineteenth step gives every piece its layer and every member a place in the list, and changes nothing else", () => {
  // more of what a forum holds: members who came in no order of the alphabet, one of them removed, and a piece set by hand on the corpus
  const ids = JSON.parse(
    forum(`
      const { posts, users } = await import("./src/db.mjs");
      const zed = users.create({ username: "zed", name: "Zed Arkwright", passwordHash: "x" });
      const abe = users.create({ username: "abe", name: "abe lowercase", passwordHash: "x" });
      const gone = users.create({ username: "gone", name: "Aaron Gone", passwordHash: "x" });
      users.setActive(gone, false);
      const placed = posts.create({ authorId: zed, title: "Set by hand", body: "Where its keeper put it.", status: "published" });
      posts.place([{ id: placed, x: -120.5, y: 64 }]);
      console.log(JSON.stringify({ zed, abe, gone, placed }));
    `)
  );

  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 19);
  db.exec("PRAGMA user_version = 18");
  beforeTheNineteenth(db);
  const columns = (table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
  for (const gone of ["layer", "corpus_w"]) assert.ok(!columns("posts").includes(gone), gone);
  assert.ok(!columns("users").includes("position"));
  const before = everything(db);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table is gone, none has lost or gained a row, and every table but the two the step adds to is exactly as it was
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const table of Object.keys(before)) {
    assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
    if (table !== "posts" && table !== "users") assert.deepEqual(after[table], before[table], table);
  }
  // every piece is what it was, to the letter: its text, its marks, its place in Editorial and on the corpus
  assert.deepEqual(piecesBefore(after.posts), rowsOf(before.posts), "nothing of any piece has changed");
  assert.ok(rowsOf(before.posts).length >= 7);
  // what it gained: a work made elsewhere is of the foundations and what is written here of the apocrypha, as each was; and no shape yet
  for (const post of rowsOf(after.posts)) {
    assert.equal(post.layer, post.kind === "work" ? "foundations" : "apocrypha", post.title);
    assert.equal(post.corpus_w, null, post.title);
  }
  assert.ok(rowsOf(after.posts).some((post) => post.layer === "foundations") && rowsOf(after.posts).some((post) => post.layer === "apocrypha"));
  const placed = rowsOf(after.posts).find((post) => post.id === ids.placed);
  assert.deepEqual([placed.corpus_x, placed.corpus_y], [-120.5, 64], "a title set by hand is where it was set");

  // every member is who they were: their name, what they sign in with, their password, whether they can sign in
  assert.deepEqual(membersBefore(after.users), rowsOf(before.users), "nothing of any member has changed");
  // what they gained is a place, each their own, in the order they were listed in until now: those who can sign in, by name
  // however it is capitalised, and then those removed
  const members = rowsOf(after.users).sort((a, b) => a.position - b.position);
  assert.deepEqual(members.map((member) => member.position), members.map((_, i) => i + 1));
  assert.deepEqual(members.map((member) => member.name), ["abe lowercase", "Lillian Tern", "Mira Okafor", "Zed Arkwright", "Aaron Gone"]);

  // started again, the forum changes nothing: the step is taken once
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // and what its keepers do afterwards is not undone by another start: the order of the members, a piece's layer, a title's shape
  forum(`
    const { posts, users } = await import("./src/db.mjs");
    users.arrange([${ids.zed}, ${ids.abe}]);
    posts.curate(${ids.placed}, { layer: "foundations" });
    posts.shape([{ id: ${ids.placed}, w: 14 }]);
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  const now = rowsOf(kept.posts).find((post) => post.id === ids.placed);
  assert.deepEqual([now.layer, now.corpus_w, now.corpus_x, now.corpus_y], ["foundations", 14, -120.5, 64]);
  const order = Object.fromEntries(rowsOf(kept.users).map((member) => [member.id, member.position]));
  assert.deepEqual([order[ids.zed], order[ids.abe]], [1, 2]);
});
