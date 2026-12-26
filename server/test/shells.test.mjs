/*
 * The layers of the inner site, end to end: a real server on a spare port with a scratch
 * database, driven over HTTP as a browser would. The hidden core is the forum the other tests
 * are about. Here it is the middle shell that is looked at, from a sister's side of it: that
 * she has the reading room and nothing else, that nothing is in the reading room but what was
 * released to it, as it was released, and that nothing is released but by the Mentat's leave
 * or by the consent of everyone in the inner circle.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-shells-test-"));
process.env.DATA_DIR = scratch;
process.env.NUMBERS_KEY = "a key for these tests and for nothing else, long enough";

const auth = await import("../src/auth.mjs");
const { db, posts, users } = await import("../src/db.mjs");
const { can, inCore, isSister, shellOf, standing } = await import("../src/permissions.mjs");
const { comments, outward, releases, SISTERS_MAY } = await import("../src/shells.mjs");

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

let base;
let child;
const people = {};

async function signIn(username, id) {
  const token = auth.createSession(id);
  people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  return people[username];
}

before(async () => {
  // the inner circle: two admins, the first of them the main one, and a member of the core who edits. And two sisters
  for (const [username, name, role, shell] of [
    ["zan", "Zan Huang", "admin", null],
    ["ines", "Inés Marchetti", "admin", null],
    ["mira", "Mira Okafor", "member", "core"],
    ["odrade", "Darwi Odrade", "member", null],
    ["chani", "Chani Kynes", "member", "middle"],
  ]) {
    const id = users.create({ username, name, role, shell, passwordHash: await auth.hashPassword(`${username}-password`) });
    await signIn(username, id);
  }
  users.setPermissions(people.mira.id, ["edit", "write"]);

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DATA_DIR: scratch,
      PUBLIC_URL: "",
      LATEX: "off",
      PACE: "off",
      // everything the forum can have is switched on, so that every route it can have is there to be refused
      MESSAGES: "on",
      PROJECTS: "on",
      NOTIFICATIONS: "on",
      VERSIONS: "on",
      MARGINS: "on",
      CANON: "on",
      TEXTS: "on",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((ready, fail) => {
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`the server stopped early (${code})`)));
    child.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
  });
});

after(async () => {
  if (child && child.exitCode === null) {
    const gone = new Promise((done) => child.once("exit", done));
    child.kill();
    await gone;
  }
  rmSync(scratch, { recursive: true, force: true });
});

/* ---------------------------------------------------------------- helpers */

const get = (path, who, headers = {}) =>
  fetch(base + path, { redirect: "manual", headers: { ...(who ? { Cookie: people[who].cookie } : {}), ...headers } });

function post(path, who, fields = {}) {
  const body = new URLSearchParams(fields);
  if (who) body.set("_csrf", people[who].csrf);
  return fetch(base + path, { method: "POST", redirect: "manual", headers: { Origin: base, ...(who ? { Cookie: people[who].cookie } : {}) }, body });
}

function sentTo(response) {
  assert.ok(response.status >= 300 && response.status < 400, `expected a redirect, got ${response.status}`);
  return response.headers.get("location");
}

const read = async (path, who) => (await get(path, who)).text();

async function publish(fields, who = "zan") {
  const response = await post("/write", who, { status: "published", ...fields });
  return Number(sentTo(response).match(/^\/p\/(\d+)$/)[1]);
}

const upload = (who, bytes) =>
  fetch(base + "/media", {
    method: "POST",
    redirect: "manual",
    headers: {
      Origin: base,
      Accept: "application/json",
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent("a picture.png"),
      Cookie: people[who].cookie,
      "X-CSRF-Token": people[who].csrf,
    },
    body: bytes,
  });

/* a picture of one dot, and another of another colour, so that the two are kept as two */
const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const OTHER_DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** proposes a piece for a layer, and gives back the number of the release it made */
async function propose(postId, target, who = "zan") {
  const response = await post("/releases", who, { post: String(postId), target });
  return Number(sentTo(response).match(/^\/releases\/(\d+)\?done=/)[1]);
}

const answer = (id, who, said) => post(`/releases/${id}/answer`, who, { answer: said });

/** what the core's own pages say that a sister's never may: the places of its menu */
const CORE_WORDS = /Editorial|Member Log|House Management|Stream|Outer Site|Releases|Corpus/;

/* ----------------------------------------------------------------- tests */

test("who is of which layer: an admin of the core whatever is kept, anyone not said to be of the core a sister, and a sister holds nothing", () => {
  assert.equal(shellOf({ role: "admin", shell: "middle" }), "core");
  assert.equal(shellOf({ role: "member", shell: "core" }), "core");
  assert.equal(shellOf({ role: "member", shell: "middle" }), "middle");
  // whoever is not said to be of the core is not of it: nothing kept, or nobody at all
  assert.equal(shellOf({ role: "member" }), "middle");
  assert.equal(shellOf(null), "middle");
  assert.ok(!inCore(undefined) && !isSister(undefined));

  // what a sub-admin is given is held in the core and nowhere else
  assert.equal(can({ role: "member", shell: "core", permissions: "edit members" }, "edit"), true);
  assert.equal(can({ role: "member", shell: "middle", permissions: "edit members" }, "edit"), false);
  assert.equal(can({ role: "member", permissions: "edit" }, "edit"), false);
  assert.equal(can({ role: "admin", shell: "middle" }, "edit"), true);
  assert.deepEqual(
    [{ role: "admin" }, { role: "member", shell: "core", permissions: "edit" }, { role: "member", shell: "core" }, { role: "member", shell: "middle", permissions: "edit" }].map(standing),
    ["Admin", "Sub-admin", "Member", "Sister"]
  );

  // as they were made: an admin and whoever was said to be of the core are; the rest are sisters, and told of nothing
  const kept = (name) => users.byUsername(name);
  assert.deepEqual(["zan", "ines", "mira", "odrade", "chani"].map((name) => shellOf(kept(name))), ["core", "core", "core", "middle", "middle"]);
  assert.deepEqual(["mira", "odrade"].map((name) => kept(name).texts), ["pieces", ""]);
  // the inner circle is the core, and those the core can tag and write to are the core
  assert.deepEqual(users.circle().map((member) => member.username), ["zan", "ines", "mira"]);
  assert.deepEqual(users.active().map((member) => member.username).sort(), ["ines", "mira", "zan"]);
});

test("a sister is taken to the reading room, which says nothing of the core, and every other page the forum has is not there to her", async () => {
  assert.equal(sentTo(await get("/", "odrade")), "/apocrypha");
  const room = await get("/apocrypha", "odrade");
  assert.equal(room.status, 200);
  const page = await room.text();
  assert.match(page, /<body class="veil"/);
  assert.match(page, /Sister Darwi, these are the writings that have been opened to you/);
  assert.match(page, /Nothing has been opened yet/);
  assert.doesNotMatch(page, CORE_WORDS);
  assert.doesNotMatch(page, /masthead/);
  // her preferences are the lighting, her screen name and her password, and nothing she could be told of
  const account = await read("/account", "odrade");
  assert.match(account, /<body class="veil"/);
  assert.match(account, /Lighting/);
  assert.doesNotMatch(account, /Notifications|account\/texts/);
  assert.doesNotMatch(account, CORE_WORDS);

  // every route there is, as it is written where it is made, from every file that makes one
  const files = ["server.mjs", ...readdirSync(join(SERVER_ROOT, "src")).filter((name) => /^routes-.*\.mjs$/.test(name)).map((name) => join("src", name))];
  const routes = new Set();
  for (const file of files)
    for (const [, method, path] of readFileSync(join(SERVER_ROOT, file), "utf8").matchAll(/router\.(get|post)\(\s*"([^"]+)"/g)) routes.add(`${method.toUpperCase()} ${path}`);
  assert.ok(routes.size > 150, `the routes were found (${routes.size})`);
  // what is open to her is a route that is there
  for (const open of SISTERS_MAY) assert.ok(routes.has(open), `${open} is a route`);
  assert.ok(SISTERS_MAY.size < 30, "and the list of them is short");

  const filled = (path) =>
    path
      .replace(":token", "abcdefghijklmnopqrstuvwx")
      .replace(":username", "zan")
      .replace(":file", "0123456789abcdef0123456789abcdef.svg")
      .replace(":name", "nothing.png")
      .replace(/:[a-z]+/g, "1");
  const shut = [...routes].filter((route) => !SISTERS_MAY.has(route));
  assert.ok(shut.length > 130);
  for (const route of shut) {
    const [method, path] = route.split(" ");
    const response = method === "GET" ? await get(filled(path), "odrade") : await post(filled(path), "odrade", { body: "x", title: "x", post: "1", target: "middle", answer: "consent" });
    assert.equal(response.status, 404, `${route} is not there to a sister`);
    const said = await response.text();
    assert.doesNotMatch(said, CORE_WORDS, `and ${route} says nothing of the core in refusing`);
  }
  // as the script of a page asks, too, and whatever a sub-admin was once given
  users.setPermissions(people.odrade.id, ["edit", "members", "moderate", "write", "projects"]);
  try {
    for (const path of ["/suggest.json", "/outer/draft.json", "/corpus", "/house", "/invitations", "/releases", "/search?q=a", "/stream", "/outer", "/m/zan", "/graph", "/write", "/canon"]) {
      assert.equal((await get(path, "odrade")).status, 404, path);
      assert.equal((await get(path, "odrade", { Accept: "application/json" })).status, 404, path);
    }
  } finally {
    users.setPermissions(people.odrade.id, []);
  }
  // the same pages are there to the core
  for (const path of ["/corpus", "/house", "/invitations", "/releases", "/stream"]) assert.equal((await get(path, "zan")).status, 200, path);
  // and someone who is not signed in is still sent to the door, as ever
  assert.equal(sentTo(await get("/apocrypha")), "/login?next=%2Fapocrypha");
});

let first;
let second;
let picture;
let hidden;

test("a piece published in the core is not in the middle shell until it is released, and it is released only when everyone of the inner circle has consented", async () => {
  picture = (await (await upload("zan", DOT)).json()).url;
  hidden = (await (await upload("zan", OTHER_DOT)).json()).url;
  assert.notEqual(picture, hidden);
  second = await publish({ title: "The Unopened Book", body: `Kept in the core.\n\n![](${hidden})` });
  first = await publish({
    title: "On Patience",
    body: `The first wording, which @zan began. See [[The Unopened Book]] and [the same](/p/${second}), and [the corpus](/corpus).\n\n![A dot](${picture})`,
  });
  // in the core it is a piece like any other, with its links and its tag
  const inCorePage = await read(`/p/${first}`, "mira");
  assert.match(inCorePage, new RegExp(`href="/p/${second}"`));
  assert.match(inCorePage, /href="\/m\/zan">@Zan Huang/);

  // published, and not in the middle shell: not listed, not read, and its picture not sent
  assert.doesNotMatch(await read("/apocrypha", "odrade"), /On Patience/);
  assert.equal((await get(`/apocrypha/${first}`, "odrade")).status, 404);
  assert.equal((await get(`/p/${first}`, "odrade")).status, 404);
  assert.equal((await get(picture, "odrade")).status, 404);
  assert.equal((await get(picture, "zan")).status, 200);

  // it is proposed by someone who edits, and by nobody else: not a member of the core who does not, and not a sister
  users.setPermissions(people.mira.id, []);
  assert.equal((await post("/releases", "mira", { post: String(first), target: "middle" })).status, 403);
  users.setPermissions(people.mira.id, ["edit", "write"]);
  assert.equal((await post("/releases", "odrade", { post: String(first), target: "middle" })).status, 404);
  // nor is anything but a published piece of the Apocrypha
  const draft = Number(sentTo(await post("/write", "zan", { title: "Unfinished", body: "Not yet.", status: "draft" })).match(/\d+/)[0]);
  const refused = await post("/releases", "zan", { post: String(draft), target: "middle" });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /It is not published in the core/);
  assert.equal((await post("/releases", "zan", { post: String(first), target: "elsewhere" })).status, 422);
  assert.equal(releases.open().length, 0);

  const id = await propose(first, "middle", "zan");
  // proposing it is consent, and with two others to ask it is only proposed
  let kept = releases.byId(id);
  assert.deepEqual([kept.state, kept.decided_how, kept.title], ["open", null, "On Patience"]);
  assert.deepEqual(releases.answers(id).map((each) => [each.username, each.answer]), [["zan", "consent"], ["ines", null], ["mira", null]]);
  assert.equal((await get(`/apocrypha/${first}`, "odrade")).status, 404);
  // the menu tells those who have not answered, and the page shows the wording and who is wanting
  assert.match(await read("/corpus", "ines"), /Releases <span class="badge" aria-hidden="true">1<\/span/);
  assert.doesNotMatch(await read("/corpus", "zan"), /Releases <span class="badge"/);
  const asked = await read(`/releases/${id}`, "ines");
  assert.match(asked, /The first wording/);
  assert.match(asked, /1 of 3 consent/);
  assert.match(asked, /none is named, so only everyone’s consent releases it/);
  // it cannot be proposed twice
  assert.equal((await post("/releases", "mira", { post: String(first), target: "middle" })).status, 422);

  // one more consents: still not everyone. One objects: it stays open, for as long as the objection stands
  assert.match(sentTo(await answer(id, "ines", "consent")), /done=consent$/);
  assert.equal(releases.byId(id).state, "open");
  assert.match(sentTo(await answer(id, "mira", "object")), /done=object$/);
  assert.equal(releases.byId(id).state, "open");
  assert.equal((await get(`/apocrypha/${first}`, "odrade")).status, 404);
  // nobody gives leave alone who is not the Mentat, an admin included; and nobody answers who is not of the circle
  const alone = await post(`/releases/${id}/grant`, "ines");
  assert.equal(alone.status, 422);
  assert.match(await alone.text(), /Only the Mentat can release by their own leave/);
  assert.equal((await answer(id, "odrade", "consent")).status, 404);
  assert.equal(releases.byId(id).state, "open");
  // nor can anyone but whoever proposed it end it
  assert.equal((await post(`/releases/${id}/end`, "ines")).status, 422);

  // the objection taken back, everyone has consented, and it is released: by all of them, and it says so
  assert.match(sentTo(await answer(id, "mira", "consent")), /done=released$/);
  kept = releases.byId(id);
  assert.deepEqual([kept.state, kept.decided_how, kept.decided_by], ["released", "unanimous", people.mira.id]);
  assert.ok(kept.decided_at);
});

test("what is released is read in the middle shell as it was worded, with nothing in it that leads into the core or names anyone of it", async () => {
  const room = await read("/apocrypha", "odrade");
  assert.match(room, new RegExp(`<a class="room__name" href="/apocrypha/${first}">On Patience</a>`));
  assert.doesNotMatch(room, /The Unopened Book<\/a>/);
  assert.doesNotMatch(room, /Zan Huang/);

  const response = await get(`/apocrypha/${first}`, "odrade");
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(page, /<body class="veil"/);
  assert.match(page, /The first wording, which @zan began\./);
  // a piece that is not released is named as the text names it and leads nowhere; the links into the core are words
  assert.doesNotMatch(page, /href="\/p\//);
  assert.doesNotMatch(page, /href="\/m\//);
  assert.doesNotMatch(page, /href="\/corpus/);
  assert.doesNotMatch(page, /Zan Huang/);
  assert.doesNotMatch(page, CORE_WORDS);
  assert.match(page, /the same/);
  // nothing of who decided it, which is the core's to know
  assert.doesNotMatch(page, /inner circle|Mentat|releases\//);
  // its picture is hers now; the picture of a piece that is not released is not, and no other page of the core is
  assert.match(page, new RegExp(`<img src="${picture}"`));
  assert.equal((await get(picture, "odrade")).status, 200);
  assert.equal((await get(hidden, "odrade")).status, 404);
  assert.equal((await get(`/apocrypha/${second}`, "odrade")).status, 404);
  assert.equal((await get(`/p/${first}`, "odrade")).status, 404);
  // the mark of who is reading lies over her pages as over any
  assert.match(page, /<div class="mark" aria-hidden="true" style="background-image:url\(\/mark\/\d+-\d+-paper\.svg\?v=\d+\)"><\/div>/);
  assert.equal((await get(page.match(/url\((\/mark\/[^)]+)\)/)[1], "odrade")).status, 200);

  // those of the core read the same, under their own menu, and are told where it was decided
  const seen = await read(`/apocrypha/${first}`, "mira");
  assert.match(seen, /As the sisters read it/);
  assert.match(seen, /by the consent of the whole inner circle/);
  assert.doesNotMatch(seen, /<body class="veil"/);
});

test("a piece changed in the core is still read as it was released, until the new wording is released: here by the Mentat, whom only the main admin names", async () => {
  assert.equal(sentTo(await post(`/p/${first}/edit`, "zan", { title: "On Patience", body: "The second wording, which says more than was agreed." })), `/p/${first}`);
  assert.match(await read(`/p/${first}`, "mira"), /The second wording/);
  const still = await read(`/apocrypha/${first}`, "odrade");
  assert.match(still, /The first wording/);
  assert.doesNotMatch(still, /second wording/);
  // the core is told that what the sisters read is no longer what it has
  assert.match(await read(`/apocrypha/${first}`, "zan"), /The core has since changed it/);

  const id = await propose(first, "middle", "mira");
  assert.equal(releases.byId(id).state, "open");
  assert.match(await read(`/apocrypha/${first}`, "odrade"), /The first wording/);

  // with no Mentat, the main admin names one and no other admin does; never a sister
  assert.equal(users.mentat(), null);
  assert.equal((await post(`/members/${people.ines.id}/mentat`, "ines", { mentat: "1" })).status, 403);
  assert.equal((await post(`/members/${people.ines.id}/mentat`, "mira", { mentat: "1" })).status, 403);
  assert.equal(users.mentat(), null);
  assert.equal((await post(`/members/${people.odrade.id}/mentat`, "zan", { mentat: "1" })).status, 400);
  // (it is done from the page a member is edited on, where it says which layer they are of)
  const edited = (whom, who) => read(`/members/${people[whom].id}/edit`, who);
  assert.match(await edited("ines", "zan"), /is of the hidden core, as every admin is, and of the inner circle[\s\S]*Name Mentat/);
  assert.doesNotMatch(await edited("ines", "ines"), /Name Mentat|Hand on Mentat/);
  assert.doesNotMatch(await edited("odrade", "zan"), /Name Mentat/);
  assert.equal(sentTo(await post(`/members/${people.ines.id}/mentat`, "zan", { mentat: "1" })), "/invitations");
  assert.equal(users.mentat().id, people.ines.id);
  // while there is one, the place is theirs: nobody takes it from them or gives it to another, the main admin included
  const taken = await post(`/members/${people.zan.id}/mentat`, "zan", { mentat: "1" });
  assert.equal(taken.status, 403);
  assert.match(await taken.text(), /Inés Marchetti is the Mentat, and the place is theirs to hand on/);
  assert.equal((await post(`/members/${people.ines.id}/mentat`, "zan", { mentat: "0" })).status, 403);
  assert.equal(users.mentat().id, people.ines.id);
  for (const whom of ["zan", "ines", "mira"]) assert.doesNotMatch(await edited(whom, "zan"), /Name Mentat|Hand on Mentat|Lay down Mentat/);
  // the Mentat hands it on, and there is one still
  assert.match(await edited("ines", "ines"), /is <strong>the Mentat<\/strong>[\s\S]*Lay down Mentat/);
  assert.match(await edited("zan", "ines"), /Hand on Mentat/);
  assert.equal(sentTo(await post(`/members/${people.zan.id}/mentat`, "ines", { mentat: "1" })), "/invitations");
  assert.equal(users.mentat().id, people.zan.id);
  assert.equal(users.byId(people.ines.id).mentat, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE mentat = 1").get().n, 1);
  assert.match(await read("/invitations", "zan"), /Admin · Mentat/);
  assert.deepEqual(
    db.prepare("SELECT action, detail, by_id, member_id FROM admin_log WHERE action = 'mentat' ORDER BY id").all().map((row) => ({ ...row })),
    [
      { action: "mentat", detail: "named", by_id: people.zan.id, member_id: people.ines.id },
      { action: "mentat", detail: "handed on", by_id: people.ines.id, member_id: people.zan.id },
    ]
  );

  // who is no longer the Mentat gives no leave; the Mentat does, whoever has or has not answered
  assert.equal((await post(`/releases/${id}/grant`, "ines")).status, 422);
  assert.match(sentTo(await post(`/releases/${id}/grant`, "zan")), /done=released$/);
  const kept = releases.byId(id);
  assert.deepEqual([kept.state, kept.decided_how, kept.decided_by], ["released", "mentat", people.zan.id]);
  assert.match(await read(`/apocrypha/${first}`, "odrade"), /The second wording/);
  // the release before it gave way, and is kept as it was
  const earlier = db.prepare("SELECT state, body, decided_how FROM releases WHERE post_id = ? AND id <> ?").get(first, id);
  assert.equal(earlier.state, "superseded");
  assert.equal(earlier.decided_how, "unanimous");
  assert.match(earlier.body, /The first wording/);
  // its picture went with the first wording: it is no longer in anything released, and is no longer hers
  assert.equal((await get(picture, "odrade")).status, 404);
});

test("the sisters say what they have to say under a piece, and nothing said of it in the core is shown them", async () => {
  // what is said in the core: a margin note, and a comment between those who edit
  sentTo(await post(`/p/${first}/notes`, "mira", { body: "A note in the margin of the core." }));
  sentTo(await post(`/p/${first}/comments`, "zan", { body: "A remark between editors." }));
  const before = await read(`/apocrypha/${first}`, "odrade");
  assert.doesNotMatch(before, /note in the margin|remark between editors/);
  assert.match(before, /Nothing has been said yet/);

  // nothing is said under a piece that is not there, and nothing empty
  assert.equal((await post(`/apocrypha/${second}/comments`, "odrade", { body: "Let me in." })).status, 404);
  assert.equal((await post(`/apocrypha/${first}/comments`, "odrade", { body: "   " })).status, 422);
  const said = sentTo(await post(`/apocrypha/${first}/comments`, "odrade", { body: "It stirred something.\n\n<b>Truly</b> @zan" }));
  const [, id] = said.match(/^\/apocrypha\/\d+#said-(\d+)$/);
  for (const who of ["odrade", "chani", "zan"]) {
    const page = await read(`/apocrypha/${first}`, who);
    assert.match(page, /<strong>Darwi Odrade<\/strong>/, who);
    // as plain words: nothing in it is markup, and nobody is tagged by it
    assert.match(page, /<p>It stirred something\.<\/p><p>&lt;b&gt;Truly&lt;\/b&gt; @zan<\/p>/, who);
  }
  assert.match(await read("/apocrypha", "chani"), /1 voice beneath it/);
  // it is kept apart from what is said in the core, where it does not appear
  assert.doesNotMatch(await read(`/p/${first}`, "zan"), /It stirred something/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM notes WHERE body LIKE '%stirred%'").get().n, 0);

  // one of the core answers there, under their name
  sentTo(await post(`/apocrypha/${first}/comments`, "ines", { body: "It was meant to." }));
  assert.match(await read(`/apocrypha/${first}`, "odrade"), /<strong>Inés Marchetti<\/strong>/);

  // it is taken away by whoever said it, or by one of the core who moderates: not by another sister
  assert.equal((await post(`/apocrypha/comments/${id}/remove`, "chani")).status, 403);
  assert.equal(comments.on(first).length, 2);
  assert.equal(sentTo(await post(`/apocrypha/comments/${id}/remove`, "odrade")), `/apocrypha/${first}#said`);
  assert.doesNotMatch(await read(`/apocrypha/${first}`, "chani"), /It stirred something/);
  // and is kept, with who took it away
  const kept = comments.byId(Number(id));
  assert.ok(kept.removed_at);
  assert.equal(kept.removed_by, people.odrade.id);
  assert.match(kept.body, /It stirred something/);
  const again = Number(sentTo(await post(`/apocrypha/${first}/comments`, "chani", { body: "Too much." })).match(/#said-(\d+)$/)[1]);
  assert.equal(sentTo(await post(`/apocrypha/comments/${again}/remove`, "zan")), `/apocrypha/${first}#said`);
  assert.equal(comments.byId(again).removed_by, people.zan.id);
});

test("nothing reaches the outer site but through the middle shell, by the same checks, and a piece taken back from the middle is taken back from both", async () => {
  assert.deepEqual(outward(), []);
  // a piece that is not marked for those outside is not proposed for them, and one that is not in the middle shell is not either
  let refused = await post("/releases", "zan", { post: String(first), target: "outer" });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /It is not marked Missionaria/);
  await post(`/p/${second}/missionaria`, "zan", { missionaria: "1" });
  refused = await post("/releases", "zan", { post: String(second), target: "outer" });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /does not stand released to the middle shell/);
  // ticking the box sends nothing: a piece that is published and marked is only marked
  assert.deepEqual(posts.outward().map((post) => post.id), [second]);
  assert.deepEqual(outward(), []);

  await post(`/p/${first}/missionaria`, "zan", { missionaria: "1" });
  // the core words it a third way meanwhile: what is proposed for the outer site is what stands in the middle shell, and not that
  await post(`/p/${first}/edit`, "zan", { title: "On Patience", body: "A third wording, which nobody has agreed to." });
  const id = await propose(first, "outer", "mira");
  assert.match(releases.byId(id).body, /The second wording/);
  assert.deepEqual(outward(), []);
  await answer(id, "ines", "consent");
  assert.deepEqual(outward(), []);
  assert.match(sentTo(await answer(id, "zan", "consent")), /done=released$/);
  assert.deepEqual(
    outward().map(({ id: piece, title, body }) => ({ piece, title, body })),
    [{ piece: first, title: "On Patience", body: "The second wording, which says more than was agreed." }]
  );

  // unticked, it is no longer what goes; ticked again, it is, without being asked about again
  await post(`/p/${first}/missionaria`, "zan", { missionaria: "0" });
  assert.deepEqual(outward(), []);
  await post(`/p/${first}/missionaria`, "zan", { missionaria: "1" });
  assert.equal(outward().length, 1);

  // taken back in the core, it is gone from every layer beyond it, and back when it is published again
  await post(`/p/${first}/published`, "zan", { published: "0" });
  assert.equal((await get(`/apocrypha/${first}`, "odrade")).status, 404);
  assert.doesNotMatch(await read("/apocrypha", "odrade"), /On Patience/);
  assert.deepEqual(outward(), []);
  assert.match(await read("/releases", "zan"), /Released, and read nowhere/);
  await post(`/p/${first}/published`, "zan", { published: "1" });
  assert.match(await read(`/apocrypha/${first}`, "odrade"), /The second wording/);
  assert.equal(outward().length, 1);

  // anyone of the inner circle takes it back from the middle shell, and it is taken back from the outer site with it
  const standing = releases.standingFor(first, "middle");
  assert.equal((await post(`/releases/${standing.id}/end`, "odrade")).status, 404);
  assert.match(sentTo(await post(`/releases/${standing.id}/end`, "mira")), /done=back$/);
  assert.equal((await get(`/apocrypha/${first}`, "odrade")).status, 404);
  assert.deepEqual(outward(), []);
  assert.deepEqual(
    db.prepare("SELECT target, state, ended_by FROM releases WHERE post_id = ? AND state = 'withdrawn' ORDER BY id").all(first).map((row) => ({ ...row })),
    [
      { target: "middle", state: "withdrawn", ended_by: people.mira.id },
      { target: "outer", state: "withdrawn", ended_by: people.mira.id },
    ]
  );
  // every release there was is still kept, and what was done is in the log
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM releases WHERE post_id = ?").get(first).n, 3);
  const log = db.prepare("SELECT action FROM admin_log WHERE action LIKE 'release%' ORDER BY id").all().map((row) => row.action);
  for (const action of ["release-proposed", "release-consent", "release-objection", "released", "release-granted", "release-taken-back"]) assert.ok(log.includes(action), action);
  // and nothing stands released that was not decided: the database itself refuses it
  const open = await propose(first, "middle", "mira");
  assert.throws(() => db.prepare("UPDATE releases SET state = 'released' WHERE id = ?").run(open), /CHECK constraint failed/);
  // the Mentat refuses it, and it is kept as refused
  assert.match(sentTo(await post(`/releases/${open}/end`, "zan")), /done=over$/);
  assert.equal(releases.byId(open).state, "refused");
});

test("an admin says which layer a member is of; made a sister, a member holds nothing the core gave; and a sister is named nowhere in the core but the Member Log", async () => {
  // the log says who is a sister, to the admins, and the page she is edited on says what that is and offers to bring her in
  const log = await read("/invitations", "zan");
  assert.match(log, /Darwi Odrade[\s\S]*?<span class="members__can">Sister<\/span>/);
  const hers = await read(`/members/${people.odrade.id}/edit`, "zan");
  assert.match(hers, /Darwi Odrade is a sister, of the middle shell/);
  assert.match(hers, new RegExp(`action="/members/${people.odrade.id}/shell"[\\s\\S]*?name="shell" value="core"[\\s\\S]*?Bring into core`));
  assert.match(await read(`/members/${people.mira.id}/edit`, "zan"), /name="shell" value="middle"[\s\S]*?Make sister/);
  // nobody is offered it of an admin, or of themselves
  assert.doesNotMatch(await read(`/members/${people.ines.id}/edit`, "zan"), /\/shell"/);
  assert.doesNotMatch(await read(`/members/${people.zan.id}/edit`, "zan"), /\/shell"/);
  // she is not offered as someone to tag, and a tag of her in the core is words
  const offered = await (await get("/suggest.json", "zan")).json();
  assert.deepEqual(offered.people.map((each) => each.username).sort(), ["ines", "mira"]);
  const tagging = await publish({ title: "A word to a sister", body: "Written for @odrade and @mira." });
  const tagged = await read(`/p/${tagging}`, "zan");
  assert.match(tagged, /href="\/m\/mira"/);
  assert.doesNotMatch(tagged, /href="\/m\/odrade"/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM mentions WHERE user_id = ?").get(people.odrade.id).n, 0);

  // only an admin moves anyone; nobody moves an admin, or themselves
  assert.equal((await post(`/members/${people.odrade.id}/shell`, "mira", { shell: "core" })).status, 403);
  assert.equal((await post(`/members/${people.odrade.id}/shell`, "odrade", { shell: "core" })).status, 404);
  assert.equal((await post(`/members/${people.ines.id}/shell`, "zan", { shell: "middle" })).status, 400);
  assert.equal((await post(`/members/${people.zan.id}/shell`, "zan", { shell: "middle" })).status, 400);
  assert.equal((await post(`/members/${people.odrade.id}/shell`, "zan", { shell: "nowhere" })).status, 400);
  assert.equal(shellOf(users.byId(people.odrade.id)), "middle");

  // brought into the core, the same sign-in has the core at once; made a sister again, it has it no longer
  assert.equal(sentTo(await post(`/members/${people.odrade.id}/shell`, "zan", { shell: "core" })), "/invitations");
  assert.equal((await get("/corpus", "odrade")).status, 200);
  assert.equal(sentTo(await get("/", "odrade")), "/corpus");
  assert.deepEqual(users.circle().map((member) => member.username), ["zan", "ines", "mira", "odrade"]);
  users.setPermissions(people.odrade.id, ["edit"]);
  assert.equal((await get("/", "odrade")).status, 200);
  assert.equal(sentTo(await post(`/members/${people.odrade.id}/shell`, "zan", { shell: "middle" })), "/invitations");
  assert.equal((await get("/corpus", "odrade")).status, 404);
  assert.equal(sentTo(await get("/", "odrade")), "/apocrypha");
  // what she was given in the core went with it, and is not hers again by coming back
  assert.equal(users.byId(people.odrade.id).permissions, "");
  await post(`/members/${people.odrade.id}/shell`, "zan", { shell: "core" });
  assert.equal(sentTo(await get("/", "odrade")), "/corpus");
  await post(`/members/${people.odrade.id}/shell`, "zan", { shell: "middle" });
  assert.deepEqual(
    db.prepare("SELECT detail FROM admin_log WHERE action = 'shell' AND member_id = ? ORDER BY id").all(people.odrade.id).map((row) => row.detail),
    ["into the hidden core", "to the middle shell", "into the hidden core", "to the middle shell"]
  );
});

test("whoever is invited comes in as a sister, to the reading room, unless an admin says they are for the core", async () => {
  const link = async (fields) => {
    const made = await post("/invitations", "zan", { ...fields, then: "link" });
    assert.equal(made.status, 201);
    return new URL((await made.text()).match(/<code id="issued-link">([^<]+)<\/code>/)[1]).pathname;
  };
  const come = async (path, username) => {
    const response = await fetch(base + path, { method: "POST", redirect: "manual", headers: { Origin: base }, body: new URLSearchParams({ username, password: "a long and unrelated pass phrase" }) });
    return { to: sentTo(response), cookie: response.headers.get("set-cookie").split(";")[0] };
  };

  // the form offers the middle shell first, and the log says where each is bound
  assert.match(await read("/invitations/new", "zan"), /<option value="middle" selected>/);
  const asSister = await link({ name: "Murbella Hallis" });
  const forCore = await link({ name: "Bellonda Vare", shell: "core" });
  const invited = await read("/invitations", "zan");
  assert.match(invited, /Murbella Hallis[\s\S]*?<span class="members__can">Sister<\/span>/);
  assert.match(invited, /Bellonda Vare[\s\S]*?<span class="members__can">For the core<\/span>/);

  const sister = await come(asSister, "murbella");
  assert.equal(sister.to, "/apocrypha");
  assert.equal(shellOf(users.byUsername("murbella")), "middle");
  assert.match(await (await fetch(base + "/apocrypha", { headers: { Cookie: sister.cookie } })).text(), /Sister Murbella/);
  assert.equal((await fetch(base + "/corpus", { headers: { Cookie: sister.cookie }, redirect: "manual" })).status, 404);

  const core = await come(forCore, "bellonda");
  assert.notEqual(core.to, "/apocrypha");
  assert.equal(shellOf(users.byUsername("bellonda")), "core");
  assert.equal((await fetch(base + "/corpus", { headers: { Cookie: core.cookie }, redirect: "manual" })).status, 200);

  // what is kept of someone invited keeps where they are bound when their line is saved from a form that does not ask
  const waiting = await link({ name: "Sheeana Brugh", shell: "core" });
  const contact = db.prepare("SELECT id FROM contacts WHERE name = 'Sheeana Brugh'").get().id;
  await post(`/invitations/${contact}`, "zan", { name: "Sheeana Brugh", place: "1" });
  assert.equal(db.prepare("SELECT shell FROM contacts WHERE id = ?").get(contact).shell, "core");
  await post(`/invitations/${contact}`, "zan", { name: "Sheeana Brugh", place: "1", shell: "middle" });
  assert.equal(db.prepare("SELECT shell FROM contacts WHERE id = ?").get(contact).shell, "middle");
  assert.equal((await come(waiting, "sheeana")).to, "/apocrypha");
});

test("the server names the Mentat whoever is: one of the core who can sign in, and nobody else", () => {
  const run = (...args) => spawnSync(process.execPath, ["bin/add-user.mjs", ...args], { cwd: SERVER_ROOT, env: { ...process.env, DATA_DIR: scratch }, encoding: "utf8" });
  assert.equal(users.mentat().id, people.zan.id);
  // not a sister, and not someone who is not there
  let done = run("--mentat", "odrade");
  assert.notEqual(done.status, 0);
  assert.match(done.stderr, /not of the hidden core/);
  assert.notEqual(run("--mentat", "nobody-of-that-name").status, 0);
  assert.equal(users.mentat().id, people.zan.id);

  done = run("--mentat", "mira");
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /Mira Okafor \(mira\) is now the Mentat/);
  assert.equal(users.mentat().id, people.mira.id);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE mentat = 1").get().n, 1);
  // made a sister, she is the Mentat no longer, and there is none
  users.setShell(people.mira.id, "middle");
  assert.equal(users.mentat(), null);
  users.setShell(people.mira.id, "core");
  assert.equal(users.mentat(), null);

  assert.equal(run("--mentat", "zan").status, 0);
  assert.equal(users.mentat().id, people.zan.id);
  const last = db.prepare("SELECT by_id, member_id, detail FROM admin_log WHERE action = 'mentat' ORDER BY id DESC LIMIT 1").get();
  assert.deepEqual({ ...last }, { by_id: null, member_id: people.zan.id, detail: "named" });
});

test("with one alone in the inner circle, their proposing is everyone's consent; and whoever joins the circle is asked before anything more is released", async () => {
  // everyone of the core but the main admin is gone from it
  for (const name of ["ines", "mira", "bellonda"]) users.setActive(users.byUsername(name).id, false);
  users.setMentat(people.zan.id, false);
  try {
    assert.deepEqual(users.circle().map((member) => member.username), ["zan"]);
    const alone = await post("/releases", "zan", { post: String(second), target: "middle" });
    assert.match(sentTo(alone), /done=released$/);
    assert.equal(releases.standingFor(second, "middle").decided_how, "unanimous");
    assert.match(await read(`/apocrypha/${second}`, "chani"), /Kept in the core/);
    assert.equal((await get(hidden, "chani")).status, 200);

    // someone is of the circle again: what is proposed now waits for them
    users.setActive(people.mira.id, true);
    const id = await propose(first, "middle", "zan");
    assert.equal(releases.byId(id).state, "open");
    assert.equal((await get(`/apocrypha/${first}`, "chani")).status, 404);
    // and a sister's consent is nobody's: made one of the circle's number in the table by hand, it still counts for nothing
    db.prepare("INSERT INTO release_answers (release_id, user_id, answer, at) VALUES (?, ?, 'consent', ?)").run(id, people.chani.id, new Date().toISOString());
    assert.equal(releases.byId(id).state, "open");
    assert.match(sentTo(await answer(id, "mira", "consent")), /done=released$/);
  } finally {
    for (const name of ["ines", "mira", "bellonda"]) users.setActive(users.byUsername(name).id, true);
  }
});
