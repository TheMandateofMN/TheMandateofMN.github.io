/*
 * The groundwork for sending pieces from the forum to the landing page
 * (src/outer.mjs): what would go, as which files, and what a push would do
 * with them. Nothing is sent by it yet, which is held to here as well.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-outer-test-"));
process.env.DATA_DIR = scratch;
for (const name of ["OUTER_REPO", "OUTER_BRANCH", "OUTER_PATH", "OUTER_TOKEN"]) delete process.env[name];

const { posts, users } = await import("../src/db.mjs");
const outer = await import("../src/outer.mjs");
const { outward, releases } = await import("../src/shells.mjs");

after(() => rmSync(scratch, { recursive: true, force: true }));

const keeper = users.create({ username: "lillian", name: "Lillian Tern", role: "admin", passwordHash: "x" });
users.setMain(keeper);
const write = (fields) => posts.create({ authorId: keeper, status: "published", stage: "finished", ...fields });

test("what goes out is what is written here, published and marked Missionaria, in the order it is kept in", () => {
  const out = write({ title: "For those outside", body: "Said *plainly*." });
  const held = write({ title: "Marked, and not published", body: "Not yet.", status: "draft" });
  const inside = write({ title: "Published, and kept inside", body: "For members." });
  const work = write({ title: "A book by someone else", body: "An annotation.", work: { creator: "Someone", medium: "Essay", link: null } });
  for (const id of [out, held, work]) posts.curate(id, { missionaria: true });

  assert.deepEqual(posts.outward().map((post) => post.id), [out]);
  assert.ok(![held, inside, work].some((id) => posts.outward().some((post) => post.id === id)));
  // a second, which comes in at the foot of the list as any new piece does
  const second = write({ title: "Also for those outside", body: "More." });
  posts.curate(second, { missionaria: true });
  assert.deepEqual(posts.outward().map((post) => post.id), [out, second]);
});

test("each piece is a file named by its number, and a list of them all goes with them, under one folder", () => {
  const pieces = posts.outward();
  const made = outer.bundle(pieces, { path: "missionaria" });
  assert.deepEqual(
    made.files.map((file) => file.path),
    [...pieces.map((piece) => `missionaria/piece-${piece.id}.json`), "missionaria/index.json"]
  );
  const [first] = made.files;
  const said = JSON.parse(first.text);
  assert.deepEqual(Object.keys(said), ["format", "id", "slug", "title", "file", "html"]);
  assert.equal(said.slug, "for-those-outside");
  assert.match(said.html, /Said <em>plainly<\/em>\./);
  assert.equal(JSON.parse(made.files[1].text).slug, "also-for-those-outside");
  // the list names each, and says nothing of when: no date is shown for any piece
  const list = JSON.parse(made.files.at(-1).text);
  assert.deepEqual(list.pieces.map((piece) => piece.file), pieces.map((piece) => `piece-${piece.id}.json`));
  assert.doesNotMatch(made.files.map((file) => file.text).join(""), /_at"|\d{4}-\d{2}-\d{2}T/);
  // nothing of who wrote it, or of the forum's members, goes with it
  assert.doesNotMatch(made.files.map((file) => file.text).join(""), /Lillian|lillian|author/);
  // every file ends as git would have it, and with nothing to send there is still the list, empty
  assert.ok(made.files.every((file) => file.text.endsWith("}\n")));
  assert.deepEqual(JSON.parse(outer.bundle([], { path: "missionaria" }).files[0].text), { format: 1, pieces: [] });
});

test("what leads back into the forum is listed with the piece, since it will not work outside", () => {
  const made = outer.bundle(
    [{ id: 7, title: "With a picture", body: "![a leaf](/media/abc.png) and [another piece](/p/3), and [elsewhere](https://example.org/x)." }],
    { path: "missionaria" }
  );
  assert.deepEqual(made.pieces[0].inward.sort(), ["/media/abc.png", "/p/3"]);
  assert.equal(JSON.parse(made.files.at(-1).text).pieces[0].inward, undefined, "which is for whoever sends to see, and is not sent");
});

test("the folder it writes under is its own, and cannot be the landing page's", () => {
  assert.equal(outer.outerPath("missionaria"), "missionaria");
  assert.equal(outer.outerPath("/pieces/out/"), "pieces/out");
  for (const path of ["", "/", ".", "..", "../elsewhere", "missionaria/../assets", "assets", "assets/pieces", "server", "index.html", "CNAME", ".github", "a b", "~"])
    assert.throws(() => outer.outerPath(path), outer.OuterError, JSON.stringify(path));
});

test("a push adds and updates its own files, leaves what it no longer has, and stops at a file it did not make", () => {
  const files = [
    { path: "missionaria/piece-1.json", text: "one\n" },
    { path: "missionaria/piece-2.json", text: "two, reworded\n" },
    { path: "missionaria/piece-3.json", text: "three\n" },
    { path: "missionaria/index.json", text: "the list\n" },
  ];
  // the hash is the one git gives a file of that text
  assert.equal(outer.blobSha("hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
  assert.deepEqual(outer.plan(files), { add: files.map((file) => file.path), update: [], same: [], clash: [], left: [] });

  const before = { format: 1, pieces: [{ file: "piece-1.json" }, { file: "piece-2.json" }, { file: "piece-9.json" }, { file: "../index.html" }] };
  const ours = outer.oursFrom(before, "missionaria");
  assert.deepEqual([...ours].sort(), ["missionaria/index.json", "missionaria/piece-1.json", "missionaria/piece-2.json", "missionaria/piece-9.json"]);
  const there = new Map([
    ["missionaria/piece-1.json", outer.blobSha("one\n")],
    ["missionaria/piece-2.json", outer.blobSha("two\n")],
    ["missionaria/piece-9.json", outer.blobSha("nine\n")],
    ["missionaria/index.json", outer.blobSha("the list before\n")],
  ]);
  assert.deepEqual(outer.plan(files, there, ours), {
    add: ["missionaria/piece-3.json"],
    update: ["missionaria/piece-2.json", "missionaria/index.json"],
    same: ["missionaria/piece-1.json"],
    clash: [],
    left: ["missionaria/piece-9.json"],
  });
  // a file of that name which no push of ours listed is somebody else's: it is not written over
  there.set("missionaria/piece-3.json", outer.blobSha("put there by hand\n"));
  assert.deepEqual(outer.plan(files, there, ours).clash, ["missionaria/piece-3.json"]);
  // nothing in a plan is ever a removal
  assert.deepEqual(Object.keys(outer.plan(files, there, ours)).sort(), ["add", "clash", "left", "same", "update"]);
});

test("it is ready only when it is told where and given a token, which it never hands on", () => {
  assert.deepEqual(outer.readiness(), { ready: false, missing: ["OUTER_REPO", "OUTER_TOKEN"], repo: "", branch: "main", path: "missionaria", token: false });
  const set = outer.readiness({ repo: "someone/site", branch: "main", path: "missionaria", token: "a-secret-token" });
  assert.deepEqual(set, { ready: true, missing: [], repo: "someone/site", branch: "main", path: "missionaria", token: true });
  assert.doesNotMatch(JSON.stringify(set), /a-secret-token/);
  assert.deepEqual(outer.readiness({ repo: "not a repository", branch: "main", path: "assets", token: "t" }).missing, ["OUTER_REPO", "OUTER_PATH"]);
});

test("nothing is sent: the sending is not built, and says so, whatever is set", async () => {
  await assert.rejects(outer.send(), outer.OuterError);
  const env = { ...process.env, DATA_DIR: scratch, OUTER_REPO: "someone/site", OUTER_TOKEN: "a-secret-token" };
  const kept = () => JSON.stringify(posts.ledger());
  const before = kept();

  // the command shows what would go, writes it into a folder to be looked at when asked, and changes nothing in the forum
  const folder = mkdtempSync(join(tmpdir(), "gesserit-outer-out-"));
  const show = (...args) => spawnSync(process.execPath, ["bin/outer.mjs", ...args], { cwd: SERVER_ROOT, env, encoding: "utf8" });
  try {
    // marked Missionaria, a piece is only put forward: nothing would go that has not been released to the outer site
    const none = show();
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /2 pieces are published and marked Missionaria, and not released to the outer site, so would not go:\n {2}For those outside\n {2}Also for those outside/);
    assert.match(none.stdout, /No piece stands released to the outer site, so there is nothing to send\./);
    assert.doesNotMatch(none.stdout, /would go:/);
    assert.deepEqual(outward(), []);

    // released to the middle shell and from there to the outer site (by the one who is all of the inner circle here), they would
    const [first, second] = posts.outward();
    for (const piece of [first, second]) assert.equal(releases.propose({ postId: piece.id, target: "middle", by: keeper }).state, "released");
    assert.equal(releases.propose({ postId: first.id, target: "outer", by: keeper }).state, "released");
    const one = show();
    assert.match(one.stdout, /1 piece is published and marked Missionaria, and not released to the outer site, so would not go:\n {2}Also for those outside/);
    assert.match(one.stdout, /1 piece would go:/);
    assert.equal(releases.propose({ postId: second.id, target: "outer", by: keeper }).state, "released");
    assert.deepEqual(outward().map((piece) => piece.id), posts.outward().map((piece) => piece.id));

    const shown = show("--out", folder);
    assert.equal(shown.status, 0, shown.stderr);
    assert.match(shown.stdout, /repository {2}someone\/site/);
    assert.match(shown.stdout, /token {7}set/);
    assert.match(shown.stdout, /2 pieces would go:/);
    assert.doesNotMatch(shown.stdout, /would not go/);
    assert.match(shown.stdout, /Nothing was sent\./);
    assert.doesNotMatch(shown.stdout + shown.stderr, /a-secret-token/);
    assert.deepEqual(readdirSync(join(folder, "missionaria")).sort(), [...posts.outward().map((piece) => `piece-${piece.id}.json`), "index.json"].sort());
    assert.equal(JSON.parse(readFileSync(join(folder, "missionaria", "index.json"), "utf8")).pieces.length, 2);

    const sent = spawnSync(process.execPath, ["bin/outer.mjs", "--send"], { cwd: SERVER_ROOT, env, encoding: "utf8" });
    assert.equal(sent.status, 2);
    assert.match(sent.stderr, /not built yet/);
    assert.doesNotMatch(sent.stdout, /Nothing was sent|Sent/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  assert.equal(kept(), before, "what the forum holds is as it was");
});
