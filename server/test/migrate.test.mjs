/*
 * Bringing a forum's database up to date takes nothing away from it. This
 * makes a database as it stood before the latest step, with pieces in it,
 * lets the forum bring it up to date, and holds every row to what it was but
 * for what that step says it changes.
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
  const but = (kept) => rows(kept).map(({ stage: _, ...rest }) => rest);
  assert.deepEqual(but(after.posts), but(before.posts), "every title, text, mark and date of every piece is as it was");

  // the earliest of the canon, which the corpus was drawn around unasked, is written down as pinned; no other setting changed
  const settings = (kept) => Object.fromEntries(kept.map((row) => JSON.parse(row)).map((row) => [row.key, row.value]));
  assert.deepEqual(settings(after.settings), { ...settings(before.settings), corpus_centre: String(ids.first) });

  // and everything else the forum holds is exactly as it was
  for (const table of Object.keys(before)) {
    if (table === "posts" || table === "settings") continue;
    assert.deepEqual(after[table], before[table], table);
  }
});

test("a centre that was already chosen is left as it is", () => {
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const second = db.prepare("SELECT id FROM posts WHERE title = 'The second'").get().id;
  db.prepare("INSERT INTO settings (key, value) VALUES ('corpus_centre', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(second));
  db.exec("PRAGMA user_version = 17");
  db.close();
  forum(`await import("./src/db.mjs");`);
  const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
  assert.equal(now.prepare("SELECT value FROM settings WHERE key = 'corpus_centre'").get().value, String(second));
});
