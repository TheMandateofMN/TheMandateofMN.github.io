/*
 * The forum end to end: a real server on a spare port with a scratch database,
 * driven over HTTP the way a browser would. This is where the rules about who
 * may do what are checked.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttpServer, request } from "node:http";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { claimed, device, open } from "./receiving.mjs";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-test-"));
process.env.DATA_DIR = scratch;

const auth = await import("../src/auth.mjs");
const { db, media, mentions, notes, posts, revisions, users } = await import("../src/db.mjs");
const { pages, pageVersions, projects, proposals } = await import("../src/projects.mjs");
const { messages, rooms } = await import("../src/chat.mjs");
const { subscriptions } = await import("../src/push.mjs");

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

/* A push service of our own, on this machine: it keeps what the forum sends to the devices that
   subscribe with it, and says that an address under /gone is a subscription that has ended. */
let service;
let pushBase;
const pushed = [];
/* how long the forum waits, here, before telling devices of something said */
const PUSH_DELAY = 120;

before(async () => {
  for (const [username, name, role] of [
    ["zak", "Zak Hurst", "admin"],
    ["mira", "Mira Okafor", "member"],
    ["tomas", "Tomás Lindqvist", "member"],
  ]) {
    // (everyone here is of the hidden core, which is the forum these tests are about: the middle shell is tested in shells.test.mjs)
    const id = users.create({ username, name, role, shell: "core", passwordHash: await auth.hashPassword(`${username}-password`) });
    const token = auth.createSession(id);
    people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  }

  service = createHttpServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      pushed.push({ path: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(req.url.startsWith("/gone") ? 410 : 201).end();
    });
  });
  await new Promise((ready) => service.listen(0, "127.0.0.1", ready));
  pushBase = `http://127.0.0.1:${service.address().port}`;

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    // LaTeX is switched off here, so that these tests say the same on every machine; test/tex.test.mjs draws
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DATA_DIR: scratch,
      PUBLIC_URL: "",
      LATEX: "off",
      PUSH_HOSTS: new URL(pushBase).host,
      PUSH_DELAY_MS: String(PUSH_DELAY),
      // these tests ask for pages far faster than a reader does; the pace itself is tested apart, below
      PACE: "off",
      // conversations and projects are put away unless they are asked for. They are asked for here,
      // so that what is kept for the day they come back is still held to what it did; that a
      // forum without them has neither is tested apart, below
      MESSAGES: "on",
      PROJECTS: "on",
      NOTIFICATIONS: "on",
      // and so are the versions of a piece, and the list of those who are to be invited
      VERSIONS: "on",
      MARGINS: "on",
      // and so is the page of the canon, which is put away likewise
      CANON: "on",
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
  service?.close();
  rmSync(scratch, { recursive: true, force: true });
});

/* ---------------------------------------------------------------- helpers */

const get = (path, who) =>
  fetch(base + path, { redirect: "manual", headers: who ? { Cookie: people[who].cookie } : {} });

/** posts a form as a browser would, with the member's CSRF token unless told otherwise */
function post(path, who, fields = {}, { csrf = true } = {}) {
  const body = new URLSearchParams(fields);
  if (who && csrf) body.set("_csrf", people[who].csrf);
  return fetch(base + path, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: base, ...(who ? { Cookie: people[who].cookie } : {}) },
    body,
  });
}

/** the response sent the browser on to another page; gives back where */
function sentTo(response) {
  assert.ok(response.status >= 300 && response.status < 400, `expected a redirect, got ${response.status}`);
  return response.headers.get("location");
}

const noteId = (location) => Number(location.match(/#note-(\d+)$/)[1]);

const read = async (path, who) => (await get(path, who)).text();

/** asks as a browser does when an address is opened by itself, which says so in a header fetch will not send */
const opened = (path, who, how = { "Sec-Fetch-Dest": "document" }) =>
  new Promise((done, fail) => {
    request(base + path, { headers: { Cookie: people[who].cookie, ...how } }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => done({ status: res.statusCode, type: res.headers["content-type"], text: Buffer.concat(chunks).toString("utf8") }));
    })
      .on("error", fail)
      .end();
  });

async function publish(fields, who = "zak") {
  const response = await post("/write", who, { status: "published", ...fields });
  return Number(sentTo(response).match(/^\/p\/(\d+)$/)[1]);
}

/**
 * Lets a member publish for as long as `work` takes, as a sub-admin given that would: a member
 * with nothing more than any member has writes nothing for the corpus.
 */
async function publishing(who, work) {
  users.setPermissions(people[who].id, ["write"]);
  try {
    return await work();
  } finally {
    users.setPermissions(people[who].id, []);
  }
}

/** saves a post again, as its edit form would */
const revise = (id, fields, who = "zak") => post(`/p/${id}/edit`, who, { status: "published", ...fields });

/** sends a file the way the editor does: the file is the body, and the token goes in a header */
function upload(who, bytes, { csrf = true } = {}) {
  return fetch(base + "/media", {
    method: "POST",
    redirect: "manual",
    headers: {
      Origin: base,
      Accept: "application/json",
      "Content-Type": "application/octet-stream",
      "X-File-Name": encodeURIComponent("a picture.png"),
      ...(who ? { Cookie: people[who].cookie } : {}),
      ...(who && csrf ? { "X-CSRF-Token": people[who].csrf } : {}),
    },
    body: bytes,
  });
}

/** the smallest PNG there is: one transparent dot */
const DOT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

/* ----------------------------------------------------------------- tests */

test("nothing is shown to someone who has not signed in", async () => {
  const id = await publish({ title: "Behind the door", body: "For members." });

  assert.equal(sentTo(await get("/")), "/login");
  assert.equal(sentTo(await get(`/p/${id}`)), `/login?next=${encodeURIComponent(`/p/${id}`)}`);
  assert.equal(sentTo(await get("/write")), "/login?next=%2Fwrite");
  assert.equal(sentTo(await post("/write", null, { body: "Let me in." })), "/login");
  assert.equal(sentTo(await post(`/p/${id}/notes`, null, { body: "Let me in." })), "/login");

  const page = await get("/login");
  assert.equal(page.status, 200);
  const gate = await page.text();
  assert.doesNotMatch(gate, /Behind the door/);
  // the page is named, small, over the form, under the mark and what is said of it
  assert.match(gate, /<h1 class="rubric gate__title">Sign in<\/h1>/);
  assert.equal(gate.match(/<h1/g).length, 1);
});

test("signing in takes a name and its password", async () => {
  const wrong = await post("/login", null, { username: "mira", password: "not-her-password" });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get("set-cookie"), null);

  const right = await post("/login", null, { username: "Mira", password: "mira-password", next: "/p/1" });
  assert.equal(sentTo(right), "/p/1");
  const cookie = right.headers.get("set-cookie");
  assert.match(cookie, /^session=[^;]+;.*HttpOnly/i);

  const journal = await fetch(base + "/", { headers: { Cookie: cookie.split(";")[0] } });
  assert.equal(journal.status, 200);
  assert.match(await journal.text(), /Mira Okafor/);
});

test("every member can read what an admin publishes", async () => {
  const id = await publish({ title: "On reading slowly", body: "Good things take a second reading." });

  // those who keep the forum come to the list of every piece; a member comes to the corpus, where it is drawn
  assert.match(await read("/", "zak"), /On reading slowly/);
  for (const who of ["mira", "tomas"]) {
    assert.equal(sentTo(await get("/", who)), "/corpus");
    assert.match(await read("/corpus", who), /On reading slowly/, `${who} sees it on the corpus`);
  }
  for (const who of ["zak", "mira", "tomas"]) {
    const page = await get(`/p/${id}`, who);
    assert.equal(page.status, 200);
    // the opening capital is set apart as a drop capital, so match what follows it
    assert.match(await page.text(), /ood things take a second reading\./);
  }
});

test("only those who keep the corpus change or delete what is published", async () => {
  const id = await publish({ title: "The admin's own", body: "Written by an admin." });
  const before = posts.ledger().length;

  assert.equal((await get(`/p/${id}/edit`, "mira")).status, 403);
  assert.equal((await post(`/p/${id}/edit`, "mira", { title: "Mine now", body: "Rewritten." })).status, 403);
  assert.equal((await post(`/p/${id}/delete`, "mira")).status, 403);

  assert.equal(posts.ledger().length, before, "nothing was added or taken away");
  assert.equal(posts.byId(id).title, "The admin's own");
  assert.equal(posts.byId(id).body, "Written by an admin.");

  // and a member is not offered what they cannot do
  const asMember = await (await get(`/p/${id}`, "mira")).text();
  assert.doesNotMatch(asMember, /href="\/write|\/edit"|\/delete"/);
  assert.match(await read("/", "zak"), /<a class="button button--small" href="\/write">New Piece<\/a>/);
  const asAdmin = await (await get(`/p/${id}`, "zak")).text();
  assert.match(asAdmin, new RegExp(`/p/${id}/edit"`));

  assert.equal(sentTo(await post(`/p/${id}/edit`, "zak", { title: "Revised", body: "Second thoughts." })), `/p/${id}`);
  assert.equal(posts.byId(id).title, "Revised");
  assert.equal(sentTo(await post(`/p/${id}/delete`, "zak")), "/");
  assert.equal((await get(`/p/${id}`, "zak")).status, 404);
});

test("only those who keep the corpus write for it: a member is not offered it, and is refused", async () => {
  // nothing a member is shown leads to writing a piece or adding a work
  for (const path of ["/corpus", "/account", "/canon"]) assert.doesNotMatch(await read(path, "mira"), /href="\/write"|href="\/submit"/, path);
  for (const path of ["/write", "/submit"]) assert.equal((await get(path, "mira")).status, 403, path);

  const before = posts.ledger().length;
  for (const status of ["draft", "published"])
    assert.equal((await post("/write", "mira", { title: "Mine, for your eyes", body: "By a member.", status })).status, 403);
  assert.equal((await post("/submit", "mira", { title: "A book I liked", creator: "Someone" })).status, 403);
  assert.equal(posts.ledger().length, before, "nothing was kept");

  // those who keep it are offered both on the page it is kept from, and over the corpus in Editor Mode, each a button like the other
  for (const path of ["/corpus?edit=1", "/"]) {
    const kept = await read(path, "zak");
    assert.match(kept, /<a class="button button--small" href="\/write">New Piece<\/a>/, path);
    assert.match(kept, /<a class="button button--small" href="\/submit">Add Foundation<\/a>/, path);
    assert.doesNotMatch(kept, /button--quiet[^"]*" href="\/submit"|>Foundation<\/a>/, path);
  }
  // the corpus as everyone reads it offers neither, to them as to anyone
  assert.doesNotMatch(await read("/corpus", "zak"), /href="\/write"|href="\/submit"/);
  // a sub-admin who has been given the writing of it is offered it on the page it is kept from; Editor Mode is the admins' alone
  await publishing("mira", async () => {
    for (const path of ["/write", "/submit"]) assert.equal((await get(path, "mira")).status, 200, path);
    assert.match(await read("/", "mira"), /href="\/write">New Piece<\/a>/);
    for (const path of ["/corpus", "/corpus?edit=1"]) assert.doesNotMatch(await read(path, "mira"), /href="\/write"|href="\/submit"|Editor Mode|data-editing/, path);
  });
});

test("a piece is written under a title, with a letter to set after it, and is published or saved", async () => {
  const blank = await read("/write", "zak");
  assert.match(blank, /<h1 class="page-title page-title--form">New Piece<\/h1>/);
  assert.match(blank, /<main class="column column--desk" id="main">/);
  assert.match(blank, /<label for="title">Title<\/label>\s*<input id="title" name="title" value="" maxlength="200" autocomplete="off" \/>/);
  assert.match(blank, /<label for="hand">Superscript<\/label>\s*<input id="hand" name="hand" value="" maxlength="2"/);
  assert.match(blank, /<label for="body">Text<\/label>/);
  // nothing is asked of what the corpus says of it: a new piece has no annotation, and whether it is Missionaria is said in the list
  assert.doesNotMatch(blank, /name="show_tell"|name="missionaria"|name="annotation"|class="checks"|class="curation"|Show and Tell|Annotation|Claims/);
  assert.match(
    blank,
    /<button class="button button--small" type="submit" name="status" value="published">Publish<\/button>\s*<button class="button button--quiet button--small" type="submit" name="status" value="draft">Save<\/button>/
  );
  // nothing is explained, counted or offered besides
  assert.doesNotMatch(
    blank,
    /class="hint"|data-count|Save for review|Open a text file|Writing it as plain text|class="guide"|<fieldset|<legend|What changed|type="file"[^>]*data-load-into|Optional/
  );

  // saved, it is not published; what its form offers then is the same, with the way to delete it
  // (a form left open from when it asked whether a piece shows and tells is not listened to)
  const id = Number(sentTo(await post("/write", "zak", { title: "Saved for later", body: "Half of it.", status: "draft", show_tell: "1" })).match(/\d+/)[0]);
  assert.deepEqual([posts.byId(id).status, posts.byId(id).stage, posts.byId(id).show_tell], ["draft", "in-progress", 0]);
  // what was said of a piece before the form stopped asking is kept through every saving of it
  posts.curate(id, { showTell: true, missionaria: true, annotation: "Said of it once." });
  const editing = await read(`/p/${id}/edit`, "zak");
  assert.match(editing, /<h1 class="page-title page-title--form">Edit<\/h1>/);
  assert.doesNotMatch(editing, /name="show_tell"|name="missionaria"|name="annotation"/);
  assert.match(editing, />Publish<\/button>\s*<button[^>]*value="draft">Save<\/button>/);
  assert.match(editing, /data-confirm="Delete this post for good\?">Delete this post<\/button>/);
  assert.doesNotMatch(editing, /Take back for review|Save as version|What changed/);

  // its page says how far along it is, and has no date and no margin
  const page = await read(`/p/${id}`, "zak");
  assert.match(page, /<p class="post__meta"><span>In Progress<\/span>/);
  assert.doesNotMatch(page, /<time|id="notes"|Margin notes|class="flourish"|id="commentaries"/);

  // published, there is one thing to press, which saves it; nothing is said of versions or of taking it back
  assert.equal(sentTo(await revise(id, { title: "Saved for later", body: "All of it." })), `/p/${id}`);
  assert.deepEqual([posts.byId(id).status, posts.byId(id).stage], ["published", "finished"], "published from its form, it is completed");
  assert.deepEqual(
    [posts.byId(id).show_tell, posts.byId(id).missionaria, posts.byId(id).annotation],
    [1, 1, "Said of it once."],
    "a form that does not ask for these takes none of them away"
  );
  const after = await read(`/p/${id}/edit`, "zak");
  assert.match(after, /<button class="button button--small" type="submit" name="status" value="published">Save<\/button>\s*<a class="compose__cancel"/);
  assert.doesNotMatch(after, /value="draft"|Take back for review|Save as version/);
  const published = await read(`/p/${id}`, "mira");
  assert.match(published, /id="notes"/);
  assert.doesNotMatch(published, /<time|In Progress|Published|Completed/);

  // a piece can be saved as its title alone, as one that has not been started; with neither a title nor a word there is nothing to save
  const bare = Number(sentTo(await post("/write", "zak", { title: "Only a title so far", body: "", status: "draft" })).match(/\d+/)[0]);
  assert.deepEqual([posts.byId(bare).status, posts.byId(bare).stage], ["draft", "not-started"]);
  assert.match(await read(`/p/${bare}`, "zak"), /<p class="post__meta"><span>Not Started<\/span>/);
  sentTo(await revise(bare, { title: "Only a title so far", body: "And now a first line.", status: "draft" }));
  assert.equal(posts.byId(bare).stage, "in-progress", "begun, it is in progress");
  const refused = await post("/write", "zak", { title: " ", body: " ", status: "draft" });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /There is nothing to save yet\./);

  for (const each of [id, bare]) sentTo(await post(`/p/${each}/delete`, "zak"));
});

test("the page the corpus is kept from lists every piece in two tables, the apocrypha with how far along each is", async () => {
  const written = await publish({ title: "Listed among the apocrypha", body: "Written here." });
  const waiting = await publish({ title: "Listed, and not yet out", body: "Written here too.", status: "draft" });
  const work = await addWork({ title: "Listed among the foundations", creator: "Mary Ann Evans", medium: "Essay" });
  const nameless = await addWork({ title: "By nobody in particular", medium: "" });

  const list = await read("/", "zak");
  assert.match(list, /<title>Editorial · Gesserit<\/title>/);
  assert.match(list, /<h1 class="page-title">Editorial<\/h1>/);
  // two tables, the apocrypha and then the foundations, each headed by its name; the apocrypha say how far along they are, and a foundation
  // says nothing in that place: what is said of one is said in its comments. At the end of each line of headings is the way to add to the table
  const tables = [...list.matchAll(/<table class="members ledger ledger--(\w+)">[\s\S]*?<\/table>/g)];
  assert.deepEqual(tables.map((found) => found[1]), ["apocrypha", "foundations"]);
  const heads = (table) => [...table.matchAll(/<th scope="col"[^>]*>\s*(?:<[^>]+>)?([^<]+)/g)].map((found) => found[1]);
  assert.deepEqual(tables.map((found) => heads(found[0])), [
    ["Apocrypha", "Status", "Published", "Missionaria", "New Piece"],
    ["Foundations", "Published", "Missionaria", "Add Foundation"],
  ]);
  assert.doesNotMatch(list, />Note<\/th>|data-note|name="note"/, "the note of a foundation is put away");
  assert.doesNotMatch(list, /Succession|Antecedent/, "neither goes by its old name");
  const [apocrypha, foundations] = tables.map((found) => found[0]);
  for (const id of [written, waiting]) {
    assert.match(apocrypha, new RegExp(`<tr data-id="${id}">`));
    assert.doesNotMatch(foundations, new RegExp(`<tr data-id="${id}">`));
  }
  for (const id of [work, nameless]) {
    assert.match(foundations, new RegExp(`<tr data-id="${id}">`));
    assert.doesNotMatch(apocrypha, new RegExp(`<tr data-id="${id}">`));
  }
  assert.doesNotMatch(foundations, /data-status|<select/, "a foundation has no status to choose, and nothing to choose from");
  // what is written here is its title and nothing else, upright as a foundation's is; a foundation has after its title whose it is, by their last name, and what it is
  const rowIn = (page, id) => page.match(new RegExp(`<tr data-id="${id}"[^>]*>[\\s\\S]*?</tr>`))[0];
  const row = (id) => rowIn(list, id);
  assert.match(row(written), new RegExp(`<strong\\s*><a href="/p/${written}" title="Listed among the apocrypha"\\s*>Listed among the apocrypha</a\\s*></strong\\s*>\\s*<span class="ledger__marks">`));
  assert.match(row(work), new RegExp(`<strong\\s*><a href="/p/${work}" title="Listed among the foundations"\\s*>Listed among the foundations</a\\s*></strong\\s*>\\s*<span class="ledger__more">Evans · Essay</span>\\s*<span class="ledger__marks">`));
  // one with no author or no type said of it says so, softly, after its title: it is listed, and drawn, all the same
  assert.match(row(nameless), new RegExp(`>By nobody in particular</a\\s*></strong\\s*>\\s*<span class="ledger__warn" title="[^"]*">No author or type</span>\\s*<span class="ledger__marks">`));
  assert.doesNotMatch(row(work), /ledger__warn/);
  assert.doesNotMatch(row(written), /ledger__warn/, "nothing is wanting of a piece written here");
  assert.doesNotMatch(list, /<cite>/, "no title is in italics");
  // each says how far along it is, in a list of the five there are, and leads to the form it is changed with
  const chosen = (id) => row(id).match(/<option value="([^"]+)" selected>([^<]+)<\/option>/).slice(1);
  assert.deepEqual(chosen(written), ["finished", "Completed"]);
  assert.deepEqual(chosen(waiting), ["in-progress", "In Progress"]);
  assert.equal(posts.byId(work).stage, "finished", "what is said of a foundation is kept, and not asked");
  assert.deepEqual(
    [...row(written).matchAll(/<option value="[^"]+"[^>]*>([^<]+)<\/option>/g)].map((found) => found[1]),
    ["Not Started", "In Progress", "Drafted", "Needs Review", "Completed"]
  );
  assert.match(row(waiting), new RegExp(`<form id="status-${waiting}-form" method="post" action="/p/${waiting}/status" data-status>`));
  assert.match(row(waiting), new RegExp(`<a class="link" href="/p/${waiting}/edit">Edit</a>`));
  // beside it are two boxes: whether it is published, and whether it is Missionaria; each is a form of its own, saved as it is ticked
  assert.match(
    row(waiting),
    new RegExp(
      `<form method="post" action="/p/${waiting}/published" data-tick>[\\s\\S]*?<input type="hidden" name="published" value="0" />[\\s\\S]*?<input type="checkbox" id="published-${waiting}" name="published" value="1"\\s*/>`
    )
  );
  assert.match(row(written), new RegExp(`id="published-${written}" name="published" value="1" checked />`));
  assert.match(row(written), new RegExp(`<form method="post" action="/p/${written}/missionaria" data-tick>[\\s\\S]*?id="missionaria-${written}" name="missionaria" value="1"\\s*/>`));
  // nothing says when a piece was written, whose it is, or sorts them by how far along they are
  assert.doesNotMatch(list, /<time|Yours|From Zak|Show:|show=reviewing|show=published|Reviewing|class="tag|Add an antecedent|Add a foundation/);
  // in the line of each table's headings, at its right, is the way to add to it: a piece to the apocrypha, a work to the foundations
  // (and over the table again, for a narrow page, where the headings are put away)
  assert.match(apocrypha, /<th scope="col" class="members__actions">\s*<a class="button button--small ledger__add" href="\/write">New Piece<\/a>\s*<\/th>/);
  assert.match(foundations, /<th scope="col" class="members__actions">\s*<a class="button button--small ledger__add" href="\/submit">Add Foundation<\/a>\s*<\/th>/);
  assert.match(list, /ledger__add--narrow"><a class="button button--small" href="\/write">New Piece<\/a><\/p>\s*<table class="members ledger ledger--apocrypha">/);
  assert.match(list, /ledger__add--narrow"><a class="button button--small" href="\/submit">Add Foundation<\/a><\/p>\s*<table class="members ledger ledger--foundations">/);
  assert.match(list, /<script src="\/static\/scribe\.js\?v=\w+" defer><\/script>/);

  // how far along a piece is, is said from the list, and says nothing of whether it can be read: that is the box beside it
  const say = (id, status, who = "zak") => post(`/p/${id}/status`, who, { status });
  for (const stage of ["not-started", "drafted", "finished", "in-progress"]) {
    assert.equal(sentTo(await say(waiting, stage)), "/");
    assert.deepEqual([posts.byId(waiting).status, posts.byId(waiting).stage], ["draft", stage]);
  }
  assert.equal((await get(`/p/${waiting}`, "mira")).status, 404);
  assert.match(await read(`/p/${waiting}`, "zak"), /<p class="post__meta"><span>In Progress<\/span>/);
  assert.equal(sentTo(await say(written, "drafted")), "/");
  assert.deepEqual([posts.byId(written).status, posts.byId(written).stage], ["published", "drafted"], "what is published stays so, whatever is said of how far along it is");
  sentTo(await say(written, "finished"));

  // the box publishes a piece, which puts it on the corpus, and changes nothing else of it. As a browser sends it,
  // the box ticked is "0" and then "1", and the box left empty is "0" alone
  const tick = (id, name, on, who = "zak", how) => post(`/p/${id}/${name}`, who, on ? [[name, "0"], [name, "1"]] : [[name, "0"]], how);
  assert.equal(sentTo(await tick(waiting, "published", true)), "/");
  assert.deepEqual([posts.byId(waiting).status, posts.byId(waiting).stage], ["published", "in-progress"]);
  assert.equal((await get(`/p/${waiting}`, "mira")).status, 200);
  assert.match(await read("/corpus", "mira"), /Listed, and not yet out/);
  // and left empty, takes it back out of the corpus
  assert.equal(sentTo(await tick(written, "published", false)), "/");
  assert.deepEqual([posts.byId(written).status, posts.byId(written).stage], ["draft", "finished"]);
  assert.equal((await get(`/p/${written}`, "mira")).status, 404);
  assert.doesNotMatch(await read("/corpus", "mira"), /Listed among the apocrypha/);
  // (a page left open from when Published was one of the statuses can still choose it)
  sentTo(await say(written, "published"));
  assert.deepEqual([posts.byId(written).status, posts.byId(written).stage], ["published", "finished"]);
  // the other box says a piece is Missionaria, and that alone
  assert.equal(sentTo(await tick(written, "missionaria", true)), "/");
  assert.deepEqual([posts.byId(written).missionaria, posts.byId(written).status], [1, "published"]);
  assert.match(rowIn(await read("/", "zak"), written), new RegExp(`id="missionaria-${written}" name="missionaria" value="1" checked />`));
  sentTo(await tick(written, "missionaria", false));
  assert.equal(posts.byId(written).missionaria, 0);
  // to the script that says either as soon as it is chosen, the answer is a word and not a page
  const quietly = (path, fields) =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
      body: new URLSearchParams([["_csrf", people.zak.csrf], ...fields]),
    });
  const quiet = await quietly(`/p/${work}/status`, [["status", "not-started"]]);
  assert.equal(quiet.status, 200);
  assert.deepEqual(await quiet.json(), { ok: true });
  assert.deepEqual([posts.byId(work).status, posts.byId(work).stage], ["published", "not-started"]);
  const unticked = await quietly(`/p/${work}/published`, [["published", "0"]]);
  assert.deepEqual([unticked.status, await unticked.json()], [200, { ok: true }]);
  assert.equal(posts.byId(work).status, "draft");
  sentTo(await tick(work, "published", true));
  sentTo(await say(work, "finished"));

  // each is said by those who keep the corpus, of what there is, in one of the words there are, with the page's token
  assert.equal((await say(written, "published", "mira")).status, 403);
  assert.equal((await tick(written, "published", false, "mira")).status, 403);
  assert.equal((await tick(written, "missionaria", true, "mira")).status, 403);
  assert.equal((await tick(written, "published", false, "zak", { csrf: false })).status, 403);
  assert.equal((await tick(999999, "missionaria", true)).status, 404);
  assert.deepEqual([posts.byId(written).status, posts.byId(written).missionaria], ["published", 0]);
  for (const gone of ["reviewing", "nonsense"]) assert.equal((await say(written, gone)).status, 400, gone);
  assert.equal((await say(written, "")).status, 400);
  assert.equal((await say(999999, "published")).status, 404);
  assert.equal((await post(`/p/${written}/status`, "zak", { status: "in-progress" }, { csrf: false })).status, 403);
  assert.equal(posts.byId(written).status, "published");

  for (const id of [written, waiting, work, nameless]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("the pieces of each table stand in the order their keeper puts them in, the newest last until then", async () => {
  const first = await publish({ title: "Ordered: the first written", body: "One." });
  const second = await publish({ title: "Ordered: the second written", body: "Two." });
  const third = await publish({ title: "Ordered: the third written", body: "Three.", status: "draft" });
  const work = await addWork({ title: "Ordered: a work" });
  const order = async () => {
    const list = await read("/", "zak");
    return [...list.matchAll(/<tr data-id="(\d+)"/g)].map((found) => Number(found[1])).filter((id) => [first, second, third, work].includes(id));
  };
  // a new piece comes in at the foot of its table, under what is there already
  assert.deepEqual(await order(), [first, second, third, work]);

  // those who edit are given a handle on each row and the form the order is sent with; it is the script that shows the handles
  const list = await read("/", "zak");
  assert.match(list, /<tbody data-order>/);
  assert.match(list, new RegExp(`<tr data-id="${first}">\\s*<td class="ledger__move">\\s*<button class="ledger__grip" type="button" data-grip aria-label="Move Ordered: the first written: drag it, or use the arrow keys" hidden>`));
  assert.match(list, /<form method="post" action="\/order" data-order-form hidden>/);

  const arrange = (ids, who = "zak", how) => post("/order", who, { ids: ids.join(" ") }, how);
  assert.equal(sentTo(await arrange([first, third, second])), "/");
  assert.deepEqual(await order(), [first, third, second, work]);
  // the order holds whatever is said of a piece afterwards, and a newer piece still comes in at the foot
  sentTo(await post(`/p/${third}/status`, "zak", { status: "drafted" }));
  sentTo(await revise(second, { title: "Ordered: the second written", body: "Two, reworded." }));
  assert.deepEqual(await order(), [first, third, second, work]);
  const fourth = await publish({ title: "Ordered: the fourth written", body: "Four." });
  const apocrypha = (await read("/", "zak")).split('<table class="members ledger ledger--foundations">')[0];
  assert.equal([...apocrypha.matchAll(/<tr data-id="(\d+)"/g)].at(-1)[1], String(fourth));
  // and so does a work, in the table of the foundations
  const later = await addWork({ title: "Ordered: a later work" });
  assert.equal([...(await read("/", "zak")).matchAll(/<tr data-id="(\d+)"/g)].at(-1)[1], String(later));
  sentTo(await post(`/p/${later}/delete`, "zak"));

  // it is for those who edit, and takes the ids of pieces and nothing else
  await publishing("mira", async () => {
    assert.equal((await arrange([second, first], "mira")).status, 403);
    assert.doesNotMatch(await read("/", "mira"), /data-grip|data-order|action="\/order"/);
  });
  assert.equal((await arrange([second, first], "zak", { csrf: false })).status, 403);
  for (const ids of [[], ["x"], [first, first], ["1;drop"], ["-1"]]) assert.equal((await arrange(ids)).status, 400, String(ids));
  assert.deepEqual(await order(), [first, third, second, work]);

  for (const id of [first, second, third, fourth, work]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("the members are listed for admins alone, where those who are invited are, and nobody is added from the list", async () => {
  assert.equal((await get("/members", "mira")).status, 403);
  assert.equal((await get("/invitations", "mira")).status, 404);
  // a member is added from the server itself, or invited: the list has no form for it, and takes none
  for (const who of ["mira", "zak"]) assert.equal((await post("/members", who, { name: "A Friend", username: "friend" })).status, 405, who);
  assert.equal(users.byUsername("friend"), undefined);
  // where the members used to be listed leads to where they are
  assert.equal(sentTo(await get("/members", "zak")), "/invitations");
  const list = await read("/invitations", "zak");
  assert.match(list, /<title>Member Log · Gesserit<\/title>/);
  assert.match(list, /<h1 class="page-title page-title--log">Member Log<\/h1>/);
  assert.doesNotMatch(list, /Add a member|action="\/members"|<input[^>]*\sname="username"/);
  // it is a table of who is here: each by the name they go by, then their screen name, their number and their role
  assert.deepEqual(
    [...list.match(/<table class="members members--roles members--log">[\s\S]*?<\/thead>/)[0].matchAll(/<th scope="col"[^>]*>(?:<span class="visually-hidden">)?([^<]+)/g)].map((found) => found[1]),
    ["Name", "Screen name", "Phone", "Role", "Edit", "Actions"]
  );
  // a screen name is a cell that is typed over where it stands, and says where what is typed is sent
  assert.match(
    list,
    /<strong><a href="\/m\/mira">Mira Okafor<\/a><\/strong\s*>\s*<\/td>\s*<td class="members__username">\s*<span\s+class="cell"\s+data-cell\s+data-action="\/members\/\d+\/username"\s+data-name="username"\s+data-value="mira"\s+data-label="Screen name of Mira Okafor"\s*>mira<\/span\s*>\s*<\/td>/
  );
  assert.match(list, /<script src="\/static\/log\.js\?v=\w+" defer><\/script>/);
  // nothing says whose the canon is, or when anyone was last here; an admin is said to be one, beside their role
  assert.doesNotMatch(list, /Main admin|tag--canon|Last signed in|class="rubric"/);
  assert.match(list, /<span class="members__can">Admin<\/span>/);
  // every member's row leads to where their line is changed, the main admin's and one's own among them: in a column of its own, so
  // that it stands in the same place in every row
  for (const who of ["zak", "mira", "tomas"]) assert.match(list, new RegExp(`<td class="members__edit"><a class="link" href="/members/${people[who].id}/edit">Edit</a></td>`), who);
  // an admin gives a new password from that page, not from the row; nobody gives one to themselves there
  assert.doesNotMatch(list, /New password|\/password"/);
  const line = await read(`/members/${people.tomas.id}/edit`, "zak");
  assert.match(line, new RegExp(`<form class="sheet-form__more" method="post" action="/members/${people.tomas.id}/password">[\\s\\S]*?New password\\s*</button>`));
  assert.doesNotMatch(await read(`/members/${people.zak.id}/edit`, "zak"), /New password|\/password"/);
  assert.equal((await post(`/members/${people.tomas.id}/remove`, "mira")).status, 403);
  assert.equal((await get("/corpus", "tomas")).status, 200, "tomas is still a member");

  // it is in the menu of those it is for, and of nobody else
  assert.match(await read("/", "zak"), /<a href="\/invitations"\s*>Member Log<\/a>/);
  assert.doesNotMatch(await read("/corpus", "mira"), /href="\/members"|href="\/invitations"/);
});

test("what is not published is seen by those who edit, and by no other member", async () => {
  const id = await publish({ title: "Not ready yet", body: "Half a thought.", status: "draft" });

  assert.equal((await get(`/p/${id}`, "zak")).status, 200);
  assert.match(await read("/", "zak"), /Not ready yet/);

  assert.equal((await get(`/p/${id}`, "mira")).status, 404);
  assert.doesNotMatch(await read("/corpus", "mira"), /Not ready yet/);
  assert.equal((await post(`/p/${id}/notes`, "mira", { body: "I can see this." })).status, 404);
});

test("members add margin notes and reply to each other", async () => {
  const id = await publish({ title: "A talking point", body: "Something worth an argument." });
  const path = `/p/${id}/notes`;

  const note = noteId(sentTo(await post(path, "mira", { body: "I am not sure this holds." })));
  const reply = noteId(sentTo(await post(path, "tomas", { body: "It holds on Thursdays.", parent: String(note) })));
  assert.equal(notes.byId(reply).parent_id, note);

  // a reply to a reply joins the same thread
  const second = noteId(sentTo(await post(path, "mira", { body: "Then see you Thursday.", parent: String(reply) })));
  assert.equal(notes.byId(second).parent_id, note);

  const [thread] = notes.threads(id);
  assert.equal(thread.id, note);
  assert.deepEqual(thread.replies.map((each) => each.id), [reply, second]);

  const page = await (await get(`/p/${id}`, "zak")).text();
  const inOrder = ["I am not sure this holds.", "It holds on Thursdays.", "Then see you Thursday."].map((words) =>
    page.indexOf(words)
  );
  assert.ok(inOrder.every((at) => at > 0), "all three are on the page");
  assert.deepEqual(inOrder, [...inOrder].sort((a, b) => a - b), "in the order they were written");
  assert.match(await read("/canon", "zak"), /1 margin note · 2 replies/);
});

test("a reply needs words, a living note to hang from, and the form it was sent with", async () => {
  const id = await publish({ title: "Rules of the margin", body: "Short and to the point." });
  const elsewhere = await publish({ title: "Another page", body: "With its own margin." });
  const path = `/p/${id}/notes`;
  const note = noteId(sentTo(await post(path, "mira", { body: "A note to hang replies from." })));
  const count = () => notes.threads(id).reduce((sum, thread) => sum + 1 + thread.replies.length, 0);

  const empty = await post(path, "tomas", { body: "   ", parent: String(note) });
  assert.equal(empty.status, 422);
  assert.match(await empty.text(), /A reply needs some words\./);

  assert.equal((await post(path, "tomas", { body: "x".repeat(5001), parent: String(note) })).status, 422);
  assert.equal((await post(path, "tomas", { body: "Hello?", parent: "999999" })).status, 404);
  assert.equal((await post(path, "tomas", { body: "Hello?", parent: "nonsense" })).status, 404);
  assert.equal((await post(`/p/${elsewhere}/notes`, "tomas", { body: "Wrong page.", parent: String(note) })).status, 404);
  assert.equal((await post(path, "tomas", { body: "No token.", parent: String(note) }, { csrf: false })).status, 403);

  assert.equal(count(), 1, "none of those were kept");
  assert.equal(notes.threads(elsewhere).length, 0);
});

test("a note is removed by its author or an admin, and no one else", async () => {
  const id = await publish({ title: "Second thoughts", body: "Some things are better unsaid." });
  const path = `/p/${id}/notes`;
  const note = noteId(sentTo(await post(path, "mira", { body: "Mira regrets this one." })));
  const reply = noteId(sentTo(await post(path, "tomas", { body: "Tomas answered it anyway.", parent: String(note) })));
  const lone = noteId(sentTo(await post(path, "tomas", { body: "Tomas thinks aloud." })));

  assert.equal((await post(`/notes/${note}/remove`, "tomas")).status, 403);
  assert.equal((await post(`/notes/${note}/remove`, "mira", {}, { csrf: false })).status, 403);
  assert.match(await (await get(`/p/${id}`, "zak")).text(), /Mira regrets this one\./);

  // her own note goes, but the answer to it is left standing under a placeholder
  assert.equal(sentTo(await post(`/notes/${note}/remove`, "mira")), `/p/${id}#notes`);
  let page = await (await get(`/p/${id}`, "zak")).text();
  assert.doesNotMatch(page, /Mira regrets this one\./);
  assert.match(page, /This note was removed\./);
  assert.match(page, /Tomas answered it anyway\./);

  // a thread whose note is gone takes no more replies
  assert.equal((await post(path, "zak", { body: "Too late.", parent: String(note) })).status, 404);
  assert.equal((await post(path, "zak", { body: "Too late.", parent: String(reply) })).status, 404);

  // an admin may remove anyone's; once nothing is left the thread disappears
  assert.equal(sentTo(await post(`/notes/${reply}/remove`, "zak")), `/p/${id}#notes`);
  assert.equal(sentTo(await post(`/notes/${lone}/remove`, "zak")), `/p/${id}#notes`);
  page = await (await get(`/p/${id}`, "zak")).text();
  assert.doesNotMatch(page, /Tomas answered it anyway\.|Tomas thinks aloud\.|This note was removed\./);
  assert.equal((await post(`/notes/${lone}/remove`, "zak")).status, 404, "it cannot be removed twice");
});

/* ------------------------------------ commentaries, tags, links, the graph */

test("a piece is answered with a commentary by those who publish, and by no other member", async () => {
  const id = await publish({ title: "A piece worth answering", body: "Say what you think." });
  const draft = await publish({ title: "Still being written", body: "Soon.", status: "draft" });

  // a member is not offered a commentary, and is refused one
  assert.equal((await get(`/write?on=${id}`, "mira")).status, 403);
  assert.equal((await post("/write", "mira", { on: String(id), title: "Nope", body: "No." })).status, 403);
  assert.doesNotMatch(await read(`/p/${id}`, "mira"), /href="\/write\?on=|id="commentaries"/);

  const answer = await publishing("mira", async () => {
    // given that she publishes, she has the page for one
    const blank = await get(`/write?on=${id}`, "mira");
    assert.equal(blank.status, 200);
    assert.match(await blank.text(), /Write a commentary[\s\S]*A piece worth answering/);
    assert.match(await read(`/p/${id}`, "mira"), new RegExp(`href="/write\\?on=${id}"`));

    // only what is published and still there can be answered
    for (const on of [String(draft), "999999", "nonsense"]) {
      assert.equal((await get(`/write?on=${on}`, "mira")).status, 404);
      assert.equal((await post("/write", "mira", { on, title: "Nope", body: "No." })).status, 404);
    }

    const made = await publish({ on: String(id), title: "An answer at length", body: "Here is what I think." }, "mira");
    assert.equal(posts.byId(made).parent_id, id);
    assert.equal(posts.byId(made).author_id, people.mira.id);

    // it is an article of its own, shown with what it answers, and listed under that
    assert.match(await read(`/p/${made}`, "tomas"), new RegExp(`A commentary on\\s+<a href="/p/${id}">A piece worth answering</a>`));
    const parent = await read(`/p/${id}`, "tomas");
    assert.match(parent, new RegExp(`id="commentaries"[\\s\\S]*href="/p/${made}">An answer at length</a>`));
    assert.doesNotMatch(parent, /href="\/write\?on=/, "which a member reads, and is not asked to add to");
    assert.match(await read("/canon", "tomas"), /A piece worth answering[\s\S]*?1 commentary/);

    // whoever wrote it and those who edit may change it; no one else
    assert.match(await read(`/p/${made}`, "mira"), new RegExp(`/p/${made}/edit"`));
    assert.doesNotMatch(await read(`/p/${made}`, "tomas"), /\/edit"/);
    assert.equal((await get(`/p/${made}/edit`, "tomas")).status, 403);
    assert.equal((await post(`/p/${made}/edit`, "tomas", { title: "Defaced", body: "Ha." })).status, 403);
    assert.equal((await post(`/p/${made}/delete`, "tomas")).status, 403);
    assert.equal(sentTo(await post(`/p/${made}/edit`, "mira", { title: "An answer, revised", body: "On reflection." })), `/p/${made}`);
    assert.equal(sentTo(await post(`/p/${made}/edit`, "zak", { title: "An answer, corrected", body: "On reflection." })), `/p/${made}`);
    assert.equal(posts.byId(made).title, "An answer, corrected");
    assert.equal(posts.byId(made).parent_id, id, "editing does not detach it");
    return made;
  });

  // once she no longer publishes, what she published is the corpus's, and not hers to change
  assert.equal((await get(`/p/${answer}/edit`, "mira")).status, 403);
  assert.equal((await post(`/p/${answer}/delete`, "mira")).status, 403);
});

test("a commentary that is not published is seen by whoever wrote it and those who edit", async () => {
  const id = await publish({ title: "Open to answers", body: "Go on." });
  await publishing("mira", async () => {
    const draft = await publish({ on: String(id), title: "Half an answer", body: "Not yet.", status: "draft" }, "mira");

    assert.equal((await get(`/p/${draft}`, "mira")).status, 200);
    assert.equal((await get(`/p/${draft}`, "zak")).status, 200);
    assert.equal((await get(`/p/${draft}`, "tomas")).status, 404);
    assert.equal((await get(`/p/${draft}/edit`, "tomas")).status, 404);

    // each of them has it in the list of every piece, which for her is her own and what is published
    assert.match(await read("/", "mira"), /Half an answer/);
    assert.match(await read("/", "zak"), /Half an answer/);
    assert.doesNotMatch(await read("/corpus", "tomas"), /Half an answer/);
    assert.doesNotMatch(await read(`/p/${id}`, "tomas"), /Half an answer/);

    // published, everyone has it; deleted by its author, they are sent back to what it answered
    await post(`/p/${draft}/edit`, "mira", { title: "A whole answer", body: "Now." });
    assert.match(await read(`/p/${id}`, "tomas"), /A whole answer/);
    assert.equal(sentTo(await post(`/p/${draft}/delete`, "mira")), `/p/${id}#commentaries`);
    assert.equal((await get(`/p/${draft}`, "mira")).status, 404);
  });
});

test("a sub-admin who publishes sees in the list what is published and their own, not what others have unfinished", async () => {
  const others = await publish({ title: "The keeper's unfinished piece", body: "Not for showing.", status: "draft" });
  const out = await publish({ title: "The keeper's finished piece", body: "For showing." });
  await publishing("mira", async () => {
    const own = await publish({ title: "Mira's unfinished piece", body: "Hers.", status: "draft" }, "mira");
    const list = await read("/", "mira");
    assert.match(list, /<h1 class="page-title">Editorial<\/h1>/);
    assert.match(list, /Mira(&#39;|’)s unfinished piece/);
    assert.match(list, /The keeper(&#39;|’)s finished piece/);
    assert.doesNotMatch(list, /The keeper(&#39;|’)s unfinished piece/);
    assert.equal((await get(`/p/${others}`, "mira")).status, 404);
    // what is hers she says the status of, and changes; what is another's she reads
    const row = (id) => list.match(new RegExp(`<tr data-id="${id}"[^>]*>[\\s\\S]*?</tr>`))[0];
    assert.match(row(own), new RegExp(`action="/p/${own}/status"[\\s\\S]*action="/p/${own}/published"[\\s\\S]*href="/p/${own}/edit">Edit</a>`));
    assert.match(row(out), /<td class="ledger__status">\s*Completed\s*<\/td>\s*<td class="ledger__tick">\s*<span class="ledger__yes" title="Published">/);
    assert.doesNotMatch(row(out), /<select|<input|\/edit"/);
    // whether a piece is Missionaria, and which is pinned, are for those who edit to say
    assert.doesNotMatch(list, /\/missionaria"|\/pin"/);
    assert.equal((await post(`/p/${out}/status`, "mira", { status: "in-progress" })).status, 403);
    assert.equal((await post(`/p/${out}/published`, "mira", { published: "0" })).status, 403);
    assert.equal((await post(`/p/${own}/missionaria`, "mira", { missionaria: "1" })).status, 403);
    assert.equal((await post(`/p/${own}/pin`, "mira")).status, 403);
    assert.equal((await post(`/p/${others}/status`, "mira", { status: "published" })).status, 404);
    assert.equal(posts.byId(own).stage, "in-progress");
    assert.equal(sentTo(await post(`/p/${own}/status`, "mira", { status: "not-started" })), "/");
    assert.equal(posts.byId(own).stage, "not-started");
    assert.equal(sentTo(await post(`/p/${own}/edit`, "mira", { title: "Mira's finished piece", body: "Hers.", status: "published" })), `/p/${own}`);
    assert.equal(posts.byId(own).status, "published");
    assert.equal((await get(`/p/${own}/edit`, "mira")).status, 200);
    await post(`/p/${own}/delete`, "mira");
  });
  await post(`/p/${others}/delete`, "zak");
  await post(`/p/${out}/delete`, "zak");
});

test("a commentary outlives the post it answered", async () => {
  const id = await publish({ title: "Soon to be withdrawn", body: "Briefly here." });
  const answer = await publishing("tomas", () =>
    publish({ on: String(id), title: "An answer left standing", body: "Still here." }, "tomas")
  );

  assert.equal(sentTo(await post(`/p/${id}/delete`, "zak")), "/");
  const page = await get(`/p/${answer}`, "mira");
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /A commentary on/);
  assert.equal(posts.byId(answer).parent_id, null);
});

test("members tag one another with @name, and where each was tagged is kept", async () => {
  const id = await publish({ title: "Something to point at", body: "Look here." });
  const path = `/p/${id}/notes`;
  // no page lists where a member was tagged now; what is kept is what a page would list
  const tagged = (who) => mentions.forUser(people[who].id).filter((tag) => tag.post_id === id);

  const note = noteId(sentTo(await post(path, "tomas", { body: "@mira, you will want to see this. So will @tomas and @nobody." })));
  const page = await read(`/p/${id}`, "zak");
  assert.match(page, /<a class="mention" href="\/m\/mira">@Mira Okafor<\/a>, you will want/);
  assert.match(page, /and @nobody\./, "a name no member has stays as it was typed");

  assert.deepEqual(tagged("mira").map((tag) => [tag.note_id, tag.by_name]), [[note, "Tomás Lindqvist"]]);
  // tagging yourself tells no one
  assert.deepEqual(tagged("tomas"), []);

  // a reply tags too; a removed note no longer does
  const reply = noteId(sentTo(await post(path, "zak", { body: "And @Mira again.", parent: String(note) })));
  assert.deepEqual(tagged("mira").map((tag) => tag.note_id), [reply, note]);
  await post(`/notes/${reply}/remove`, "zak");
  assert.deepEqual(tagged("mira").map((tag) => tag.note_id), [note]);

  // nothing in the menu counts them, and Preferences does not list them
  assert.doesNotMatch(await read("/corpus", "mira"), /class="badge"/);
  assert.doesNotMatch(await read("/account", "mira"), /tagged you|Something to point at/);
});

test("a post tags the members it names once it is published", async () => {
  const tagged = () => mentions.forUser(people.tomas.id).filter((tag) => tag.post_title === "With thanks");
  const id = await publish({ title: "With thanks", body: "This began with something @tomas said.", status: "draft" });
  assert.deepEqual(tagged(), [], "what is not published tags no one");

  await post(`/p/${id}/edit`, "zak", { title: "With thanks", body: "This began with something @tomas said." });
  assert.deepEqual(tagged().map((tag) => [tag.post_id, tag.note_id, tag.by_name]), [[id, null, "Zak Hurst"]]);
  assert.match(await read(`/p/${id}`, "mira"), /<a class="mention" href="\/m\/tomas">@Tomás Lindqvist<\/a>/);

  // saving it again does not tag him a second time; taking his name out withdraws the tag
  const first = tagged()[0].id;
  await post(`/p/${id}/edit`, "zak", { title: "With thanks", body: "This began with something @tomas said. Revised." });
  assert.deepEqual(tagged().map((tag) => tag.id), [first]);
  await post(`/p/${id}/edit`, "zak", { title: "With thanks", body: "This began with something somebody said." });
  assert.deepEqual(tagged(), []);
});

test("articles link to one another by title, and each lists what links to it", async () => {
  const first = await publish({ title: "The first of a pair", body: "To be pointed at." });
  const second = await publish({
    title: "The second of a pair",
    body: `See [[the first of a pair]], or [by its address](/p/${first}), and [[One not written yet]].`,
  });

  const page = await read(`/p/${second}`, "mira");
  assert.match(page, new RegExp(`<a class="wikilink" href="/p/${first}">The first of a pair</a>`));
  assert.match(page, /wikilink--missing[^>]*>One not written yet</);
  assert.match(await read(`/p/${first}`, "mira"), new RegExp(`id="linked-from"[\\s\\S]*href="/p/${second}">The second of a pair</a>`));
  assert.doesNotMatch(await read(`/p/${second}`, "mira"), /id="linked-from"/);

  // a name written before its article exists begins to lead there once it does
  const third = await publish({ title: "One not written yet", body: "Now written." });
  assert.match(await read(`/p/${second}`, "mira"), new RegExp(`<a class="wikilink" href="/p/${third}">One not written yet</a>`));
  assert.match(await read(`/p/${third}`, "mira"), new RegExp(`id="linked-from"[\\s\\S]*href="/p/${second}"`));

  // a draft is not led to, and what links to a post goes when the linking post does
  await post(`/p/${third}/edit`, "zak", { title: "One not written yet", body: "Withdrawn.", status: "draft" });
  assert.match(await read(`/p/${second}`, "mira"), /wikilink--missing[^>]*>One not written yet</);
  await post(`/p/${second}/delete`, "zak");
  assert.doesNotMatch(await read(`/p/${first}`, "mira"), /id="linked-from"/);
});

test("the corpus draws the foundations as their titles, on a map, and lists what is written here; what touches a piece is drawn around it, with a thin line wherever one piece leads to another", async () => {
  const article = await publish({ title: "A node in the graph", body: "At the centre." });
  const answer = await publishing("mira", () =>
    publish({ on: String(article), title: "A node beside it", body: "See [[A node in the graph]]." }, "mira")
  );
  await post(`/p/${article}/notes`, "tomas", { body: "Noted." });
  const hidden = await publish({ title: "Not on the graph", body: "A draft.", status: "draft" });
  await addWork({ title: "A work to be drawn", creator: "Someone Else", medium: "Essay" });

  assert.equal(sentTo(await get("/corpus")), "/login?next=%2Fcorpus");
  const response = await get("/corpus", "tomas");
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(page, /<a href="\/corpus" aria-current="page">Corpus<\/a>/);
  assert.match(page, /<script src="\/static\/corpus\.js\?v=\w+" defer><\/script>/);
  const has = (pattern) => assert.match(page, pattern);

  // what is written here is of the apocrypha, which are not drawn but listed, whoever wrote it: each a row that is its title and,
  // under that, how its text opens, in plain words, on one line
  const feed = page.match(/<table class="members ledger ledger--apocrypha ledger--read"[^>]*>[\s\S]*?<\/table>/)[0];
  for (const [id, title, opening] of [[article, "A node in the graph", "At the centre."], [answer, "A node beside it", "See A node in the graph."]]) {
    assert.match(
      feed,
      new RegExp(`<tr id="p${id}" class="">\\s*<td class="ledger__title">\\s*<strong\\s*><a href="/p/${id}"\\s*>${title}</a\\s*></strong\\s*>\\s*<span class="feed__excerpt">${opening}</span>\\s*</td>\\s*</tr>`)
    );
    assert.doesNotMatch(page, new RegExp(`data-id="p${id}"`), "and is not drawn among the foundations");
  }
  assert.doesNotMatch(feed, /<thead|<th\b|<sup/, "the list has no headings of its own, and no letter is set after a title");
  // of a piece that goes on past its first sentence, the list has that sentence and (…) after it, and nothing of the rest
  const longer = await publish({ title: "A piece that goes on", body: "It opens with *this* sentence. And then it says a good deal more.\n\nIn a second paragraph, too." });
  const listed = (await (await get("/corpus", "tomas")).text()).match(new RegExp(`<tr id="p${longer}"[\\s\\S]*?</tr>`))[0];
  assert.match(listed, /<span class="feed__excerpt">It opens with this sentence\. \(…\)<\/span>/);
  assert.doesNotMatch(listed, /a good deal more|second paragraph/);
  // the sections are each under a name, set alike, in their order; nothing says whom it is all for, nothing chooses what is
  // shown, and there are no buttons to zoom the drawing or to arrange it with
  assert.deepEqual(
    [...page.matchAll(/<h2 class="corpus__layer-name" id="(\w+)-title">([^<]+)<\/h2>/g)].map((found) => found[2]).filter((name) => name !== "Claims"),
    ["Foundations", "Apocrypha"]
  );
  assert.doesNotMatch(page, /For future humans|keystone|Show:|[?;]layer=|data-graph-tools|data-zoom|>Fit<|>Arrange<|arrange=1/);
  assert.doesNotMatch(page, new RegExp(`id="p${hidden}"`), "what is not published is neither drawn nor listed");
  assert.doesNotMatch(page, /Not on the graph/);
  // the whole of it is titles on a sheet of paper, with its grain, which the page names for the stylesheet
  has(/<div\s+class="graph graph--whole"\s+data-graph\s+data-layer="foundations"\s+data-origin="[\d.]+ [\d.]+"\s+style="--grain:url\(\/static\/grain\.png\?v=\w+\)"\s*>/);
  // the page's title stands by itself, with no compass before it; and the lie of the land is drawn faintly
  // behind the titles: contour lines, every fourth a little firmer. They are drawn once for the whole corpus, behind both of
  // its sections, and stay where they are as the figure does
  has(/<h1 class="page-title page-title--corpus">Corpus<\/h1>/);
  assert.doesNotMatch(page, /page-title__compass|class="rose|rose__case/);
  const contours = page.match(/<div class="corpus__land" aria-hidden="true">\s*<svg class="corpus__contours graph__contours"[^>]*>([\s\S]*?)<\/svg>/)[1];
  assert.equal(page.match(/graph__contours/g).length, 1);
  assert.ok((contours.match(/<path /g) || []).length >= 8, "there are contour lines");
  assert.match(contours, /<path class="is-index" d="M[^"]+Z" \/>/);
  // there are no arrowheads, no rings and no members, whatever is asked for
  for (const whole of [page, await read("/corpus?show=people", "tomas")])
    assert.doesNotMatch(whole, /edge--wrote|edge--note|edge--descent|edge--address|<marker|marker-end|class="ring|node--person|node--lineage|show=people/);
  assert.doesNotMatch(page, /a commentary by|an article by/);

  // around one piece, what touches it is drawn with the lines between them, which have no arrowheads; and, asked for, who had a hand in it.
  // The page is headed as the whole corpus is
  const near = await read(`/corpus?around=p${article}&show=people`, "tomas");
  assert.match(near, /<div class="corpus__head">\s*<div class="corpus__lead">\s*<h1 class="page-title page-title--corpus">Corpus<\/h1>/);
  assert.match(page, /<div class="corpus__head">\s*<div class="corpus__lead">\s*<h1 class="page-title page-title--corpus">Corpus<\/h1>/);
  assert.match(near, /<div\s+class="graph"\s+data-graph\s+style="--grain:[^"]+"\s*>/);
  // there what is written here is lettered in green, whoever wrote it
  assert.match(near, new RegExp(`class="node node--article node--leaf is-centre"\\s+href="/p/${article}"\\s+data-id="p${article}"`));
  assert.match(near, new RegExp(`class="node node--commentary node--leaf"\\s+href="/p/${answer}"`));
  // the lines are from a piece to one it links to or answers, each thin and bowed, with a dot where it ends at each title
  assert.match(near, new RegExp(`<g class="edge edge--link" data-from="p${answer}" data-to="p${article}">\\s*<path d="M[\\d.-]+ [\\d.-]+Q[\\d.-]+ [\\d.-]+ [\\d.-]+ [\\d.-]+" />\\s*<circle [^>]*r="1.9" /><circle [^>]*r="1.9" />\\s*</g>`));
  // a piece is drawn as its title, and its author is not named
  assert.match(near, new RegExp(`data-id="p${answer}"\\s+data-name="A node beside it"[\\s\\S]*?<rect class="node__plate"[^>]*/>\\s*<text[^>]*><tspan class="node__title"[^>]*>A node beside it</tspan></text>`));
  assert.match(near, new RegExp(`data-id="p${answer}"[\\s\\S]*?aria-label="A node beside it — a commentary[ ·"]`));
  assert.doesNotMatch(near, /a commentary by|an article by/);
  for (const pattern of [
    new RegExp(`class="node node--person"\\s+href="/m/tomas"\\s+data-id="u${people.tomas.id}"`),
    new RegExp(`class="edge edge--commentary"\\s+data-from="p${answer}"\\s+data-to="p${article}"`),
    new RegExp(`class="edge edge--link"\\s+data-from="p${answer}"\\s+data-to="p${article}"`),
    new RegExp(`class="edge edge--wrote"\\s+data-from="u${people.zak.id}"\\s+data-to="p${article}"`),
    new RegExp(`class="edge edge--note"\\s+data-from="u${people.tomas.id}"\\s+data-to="p${article}"`),
  ])
    assert.match(near, pattern);
  assert.doesNotMatch(near, /<marker|marker-end|class="ring/);
  assert.doesNotMatch(await read(`/corpus?around=p${article}`, "tomas"), /node--person|edge--wrote|edge--note/, "the members are left out unless they are asked for");

  // it was the graph, and is still found where the graph was
  assert.equal(sentTo(await get("/graph", "tomas")), "/corpus");
  assert.equal(sentTo(await get(`/graph?around=p${article}&show=articles`, "tomas")), `/corpus?around=p${article}`);
  assert.equal(sentTo(await get("/graph")), "/login?next=%2Fgraph");
});

test("each member has a page of what they have written", async () => {
  const id = await publish({ title: "Something Mira answered", body: "An opening." });
  await publishing("mira", () => publish({ on: String(id), title: "A reply at length from Mira", body: "At length." }, "mira"));
  await post(`/p/${id}/notes`, "mira", { body: "And a note in the margin as well." });

  assert.equal(sentTo(await get("/m/mira")), "/login?next=%2Fm%2Fmira");
  const page = await read("/m/MIRA", "tomas");
  assert.match(page, /<h1 class="page-title page-title--member">Mira Okafor<\/h1>/);
  assert.match(page, /A reply at length from Mira/);
  assert.match(page, /And a note in the margin as well\./);
  assert.match(page, /<code>@mira<\/code>/);
  assert.equal((await get("/m/nobody", "tomas")).status, 404);

  // the name beside a note leads here; a piece names no author over it
  const piece = await read(`/p/${id}`, "tomas");
  assert.match(piece, /<a href="\/m\/mira">Mira Okafor<\/a>/);
  assert.doesNotMatch(piece, /href="\/m\/zak"/);
});

test("names are offered while writing, to members only", async () => {
  await publish({ title: "A title to be offered", body: "By name." });
  assert.equal(sentTo(await get("/suggest.json")), "/login?next=%2Fsuggest.json");

  const response = await get("/suggest.json", "mira");
  assert.match(response.headers.get("content-type"), /^application\/json/);
  const offered = await response.json();
  assert.deepEqual(offered.people.map((person) => person.username).sort(), ["tomas", "zak"], "everyone but herself");
  assert.deepEqual(Object.keys(offered.people[0]).sort(), ["name", "username"], "and nothing else about them");
  assert.ok(offered.articles.includes("A title to be offered"));
  assert.ok(!offered.articles.includes("Not on the graph"), "drafts are not offered");
});

/* --------------------------------------------- versions of what is posted */

test("every wording a post is published with is kept as a version", async () => {
  const id = await publish({ title: "On second thoughts", body: "The first wording, set down in haste." });
  const numbers = () => revisions.list(id).map((version) => version.n);
  assert.deepEqual(numbers(), [1], "publishing makes the first");
  assert.doesNotMatch(await read(`/p/${id}`, "mira"), new RegExp(`/p/${id}/history`), "with one version there is no history to offer");

  // a save that changes the text makes another, with the line saying what changed
  sentTo(await revise(id, { title: "On second thoughts", body: "The second wording, set down at leisure.", summary: "  Slowed   down " }));
  assert.deepEqual(numbers(), [2, 1]);
  const [second, first] = revisions.list(id);
  assert.equal(second.summary, "Slowed down");
  assert.equal(second.editor_username, "zak");
  assert.deepEqual([second.added, second.removed], [3, 3]);
  assert.equal(first.body, "The first wording, set down in haste.");
  assert.equal(posts.byId(id).version, 2);

  // one that changes nothing makes none, and neither does a change to the line about it
  sentTo(await revise(id, { title: "On second thoughts", body: "The second wording, set down at leisure.", summary: "Nothing, really" }));
  assert.deepEqual(numbers(), [2, 1]);

  // a new title alone is a new version
  sentTo(await revise(id, { title: "On third thoughts", body: "The second wording, set down at leisure." }));
  assert.deepEqual(numbers(), [3, 2, 1]);

  // any member can see that it was revised, read each version as it stood, and see what changed
  const page = await read(`/p/${id}`, "mira");
  assert.match(page, new RegExp(`<a href="/p/${id}/history">Version 3</a>, revised`));

  const history = await read(`/p/${id}/history`, "mira");
  assert.match(history, /Version 3<\/a>\s*<span class="tag">Current<\/span>/);
  assert.match(history, /<p class="version__summary">Slowed down<\/p>/);
  assert.match(history, /Title changed to “On third thoughts”/);
  assert.match(history, /3 words added, 3 removed/);
  assert.doesNotMatch(history, /Restore this version/, "which is not for a member to do");
  assert.match(await read(`/p/${id}/history`, "zak"), /Restore this version/);

  const old = await read(`/p/${id}/v/1`, "mira");
  assert.match(old, /This is <strong>version 1<\/strong> of 3/);
  assert.match(old, /<h1 class="post__title">On second thoughts<\/h1>/);
  assert.match(old, /he first wording, set down in haste\./);
  assert.doesNotMatch(old, /at leisure/);
  assert.match(await read(`/p/${id}/v/3`, "mira"), /This is <strong>version 3<\/strong>, the current one/);

  const changed = await read(`/p/${id}/changes?from=1&to=2`, "mira");
  assert.match(changed, /The <del>first<\/del>\s*<ins>second<\/ins> wording, set down <del>in haste<\/del>\s*<ins>at leisure<\/ins>\./);
  // with nothing asked for, it is what the latest version changed: here, the title
  const latest = await read(`/p/${id}/changes`, "mira");
  assert.match(latest, /<del>On second thoughts<\/del>\s*<ins>On third thoughts<\/ins>/);
  assert.doesNotMatch(latest, /class="diff"/);

  for (const path of [`/p/${id}/v/4`, `/p/${id}/v/0`, `/p/${id}/v/x`, `/p/${id}/changes?from=1&to=9`, `/p/${id}/changes?to=1`, "/p/999999/history"]) {
    assert.equal((await get(path, "mira")).status, 404, path);
  }
  for (const path of [`/p/${id}/history`, `/p/${id}/v/1`, `/p/${id}/changes`]) {
    assert.equal(sentTo(await get(path)), `/login?next=${encodeURIComponent(path)}`, "and none of it without signing in");
  }
});

test("a draft leaves no versions until it is published, and keeps them if it is withdrawn", async () => {
  const id = await publish({ title: "Still in the drawer", body: "A first try.", status: "draft" });
  await revise(id, { title: "Still in the drawer", body: "A second try.", status: "draft" });
  assert.equal(revisions.list(id).length, 0);
  assert.match(await read(`/p/${id}/history`, "zak"), /This has not been published yet\./);
  assert.equal((await get(`/p/${id}/history`, "mira")).status, 404, "a draft's history is as private as the draft");

  await revise(id, { title: "Out of the drawer", body: "A third try." });
  assert.deepEqual(
    revisions.list(id).map((version) => [version.n, version.body]),
    [[1, "A third try."]],
    "what it said as a draft is nobody's business"
  );

  await revise(id, { title: "Out of the drawer", body: "A fourth try, not shown yet.", status: "draft" });
  assert.equal(revisions.list(id).length, 1);
  assert.equal((await get(`/p/${id}/v/1`, "mira")).status, 404);
  assert.match(await read(`/p/${id}/history`, "zak"), /This is unpublished at present\./);

  await revise(id, { title: "Out of the drawer", body: "A fourth try, not shown yet." });
  assert.deepEqual(revisions.list(id).map((version) => version.n), [2, 1]);
});

test("an earlier version is put back as a new one, by those who may edit the post", async () => {
  const id = await publish({ title: "Back and forth", body: "As it first was." });
  await revise(id, { title: "Back and forth, revised", body: "As it was changed to be.", summary: "Changed" });

  assert.equal((await post(`/p/${id}/restore`, "mira", { n: "1" })).status, 403);
  assert.equal((await post(`/p/${id}/restore`, "zak", { n: "1" }, { csrf: false })).status, 403);
  for (const n of ["7", "0", "", "1 OR 1=1"]) assert.equal((await post(`/p/${id}/restore`, "zak", { n })).status, 404, n);
  assert.equal(posts.byId(id).body, "As it was changed to be.");
  assert.equal(revisions.list(id).length, 2);

  assert.equal(sentTo(await post(`/p/${id}/restore`, "zak", { n: "1" })), `/p/${id}`);
  const [third, second] = revisions.list(id);
  assert.deepEqual([third.n, third.title, third.body, third.summary], [3, "Back and forth", "As it first was.", "Restored version 1"]);
  assert.equal(second.body, "As it was changed to be.", "and what it replaced is still there to be read");
  assert.equal(posts.byId(id).title, "Back and forth");
  assert.match(await read(`/p/${id}/v/2`, "tomas"), /s it was changed to be\./);

  // what a sub-admin who publishes has written is theirs to restore, though they are no admin
  await publishing("mira", async () => {
    const answer = await publish({ on: String(id), title: "A member's answer", body: "First." }, "mira");
    await revise(answer, { title: "A member's answer", body: "Second." }, "mira");
    assert.equal((await post(`/p/${answer}/restore`, "tomas", { n: "1" })).status, 403);
    assert.equal(sentTo(await post(`/p/${answer}/restore`, "mira", { n: "1" })), `/p/${answer}`);
    assert.equal(posts.byId(answer).body, "First.");
  });
});

test("a save begun from an older wording does not silently replace a newer one", async () => {
  const id = await publish({ title: "Two hands at once", body: "As both of them found it." });
  const baseOf = (page) => page.match(/name="base" value="([^"]+)"/)[1];
  const begun = baseOf(await read(`/p/${id}/edit`, "zak"));

  // someone else saves while the form is open
  await new Promise((done) => setTimeout(done, 5));
  sentTo(await revise(id, { title: "Two hands at once", body: "As the first to save left it." }));

  const late = await revise(id, { title: "Two hands at once", body: "As the second meant to leave it.", base: begun });
  assert.equal(late.status, 409);
  const page = await late.text();
  assert.match(page, /This was changed while you were writing\./);
  assert.match(page, /As the second meant to leave it\./, "what was written is still in the form");
  assert.equal(posts.byId(id).body, "As the first to save left it.");

  // sent again from that page, knowingly, it goes through
  sentTo(await revise(id, { title: "Two hands at once", body: "As the second meant to leave it.", base: baseOf(page) }));
  assert.equal(posts.byId(id).body, "As the second meant to leave it.");
  assert.deepEqual(revisions.list(id).map((version) => version.n), [3, 2, 1]);
});

test("a note is reworded by its author alone, and what it said before is kept", async () => {
  const id = await publish({ title: "Words to take back", body: "Something to be hasty about." });
  const path = `/p/${id}/notes`;
  const note = noteId(sentTo(await post(path, "mira", { body: "This is plainly wrong." })));
  const reply = noteId(sentTo(await post(path, "tomas", { body: "Is it?", parent: String(note) })));

  assert.equal((await post(`/notes/${note}/edit`, "tomas", { body: "I agree with everything." })).status, 403);
  assert.equal((await post(`/notes/${note}/edit`, "zak", { body: "I agree with everything." })).status, 403, "not even an admin puts words in her mouth");
  assert.equal((await post(`/notes/${note}/edit`, "mira", { body: "Without the token." }, { csrf: false })).status, 403);
  assert.equal((await post("/notes/999999/edit", "mira", { body: "To nothing." })).status, 404);
  const empty = await post(`/notes/${note}/edit`, "mira", { body: "   " });
  assert.equal(empty.status, 422);
  assert.match(await empty.text(), /A note needs some words\./);
  assert.equal(notes.byId(note).body, "This is plainly wrong.");
  assert.equal(notes.byId(note).edited_at, null);
  assert.doesNotMatch(await read(`/p/${id}`, "mira"), /class="fold was"/);

  // only the author is offered it
  assert.match(await read(`/p/${id}`, "mira"), new RegExp(`action="/notes/${note}/edit"`));
  assert.doesNotMatch(await read(`/p/${id}`, "zak"), new RegExp(`action="/notes/${note}/edit"`));

  assert.equal(sentTo(await post(`/notes/${note}/edit`, "mira", { body: "I am not sure this is right." })), `/p/${id}#note-${note}`);
  assert.equal(sentTo(await post(`/notes/${reply}/edit`, "tomas", { body: "Is it, though?" })), `/p/${id}#note-${reply}`);
  // saved again with nothing changed, it is not counted as reworded twice
  sentTo(await post(`/notes/${note}/edit`, "mira", { body: "I am not sure this is right." }));

  const [thread] = notes.threads(id);
  assert.equal(thread.body, "I am not sure this is right.");
  assert.deepEqual(thread.earlier.map((wording) => wording.body), ["This is plainly wrong."]);
  assert.deepEqual(thread.replies[0].earlier.map((wording) => wording.body), ["Is it?"]);
  assert.ok(notes.byId(note).edited_at);

  const page = await read(`/p/${id}`, "zak");
  assert.match(page, /I am not sure this is right\./);
  assert.match(page, /class="note__edited">edited/);
  assert.match(page, /<summary>Earlier wording<\/summary>[\s\S]*This is plainly wrong\./);

  // a removed note is past rewording
  await post(`/notes/${reply}/remove`, "tomas");
  assert.equal((await post(`/notes/${reply}/edit`, "tomas", { body: "One more thing." })).status, 404);
});

test("rewording a note tags whoever it now names, and no longer those it does not", async () => {
  const id = await publish({ title: "A change of address", body: "Who is this for?" });
  const tagged = (who) => mentions.forUser(people[who].id).filter((tag) => tag.post_id === id).map((tag) => [tag.note_id, tag.by_name]);

  const note = noteId(sentTo(await post(`/p/${id}/notes`, "mira", { body: "One for @tomas." })));
  assert.deepEqual(tagged("tomas"), [[note, "Mira Okafor"]]);
  sentTo(await post(`/notes/${note}/edit`, "mira", { body: "One for @zak, rather." }));
  assert.deepEqual(tagged("tomas"), []);
  assert.deepEqual(tagged("zak"), [[note, "Mira Okafor"]]);
});

test("a note remembers which version of the post it was written on", async () => {
  const id = await publish({ title: "A moving target", body: "The passage as first written." });
  const early = noteId(sentTo(await post(`/p/${id}/notes`, "mira", { body: "On this.", quote: "as first written", pos: "12" })));
  await revise(id, { title: "A moving target", body: "The passage as it now stands." });
  const late = noteId(sentTo(await post(`/p/${id}/notes`, "tomas", { body: "And on this." })));

  assert.equal(notes.byId(early).version, 1);
  assert.equal(notes.byId(late).version, 2);
  // the page says so, for the script that leads a reader back to the passage as it was
  const page = await read(`/p/${id}`, "zak");
  assert.match(page, new RegExp(`id="note-${early}"[^>]*data-version="1"`));
  assert.match(page, new RegExp(`data-article data-post="${id}" data-version="2"`));
});

/* ----------------------------------------- pictures, formulas, diagrams */

test("members upload pictures, which are kept as what their bytes say they are", async () => {
  const response = await upload("mira", DOT);
  assert.equal(response.status, 201);
  const { url } = await response.json();
  assert.match(url, /^\/media\/[a-z0-9]+\.png$/);
  const kept = media.byName(url.slice("/media/".length));
  assert.deepEqual([kept.type, kept.bytes, kept.user_id, kept.original], ["image/png", DOT.length, people.mira.id, "a picture.png"]);

  // shown to members, never to anyone else, and never as anything that could run
  const shown = await get(url, "tomas");
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get("content-type"), "image/png");
  assert.equal(shown.headers.get("x-content-type-options"), "nosniff");
  assert.match(shown.headers.get("content-security-policy"), /default-src 'none'.*sandbox/);
  // the picture is as it was uploaded, to the last dot; the file has had written into it who fetched it
  const sent = Buffer.from(await shown.arrayBuffer());
  assert.equal(Number(shown.headers.get("content-length")), sent.length);
  const note = sent.subarray(33, sent.length - (DOT.length - 33));
  assert.deepEqual(Buffer.concat([sent.subarray(0, 33), sent.subarray(33 + note.length)]), DOT);
  assert.match(note.toString("latin1"), /^.{4}tEXtComment\0Gesserit: fetched by tomas on \d{4}-\d\d-\d\d \(sign-in \d+\).{4}$/s);
  assert.doesNotMatch((await get(url, "mira").then((hers) => hers.arrayBuffer()).then((bytes) => Buffer.from(bytes))).toString("latin1"), /tomas/);
  assert.equal(sentTo(await get(url)), `/login?next=${encodeURIComponent(url)}`);

  // opened by itself, as a browser does from "open image in new tab", it is shown on a page of the forum
  const alone = await opened(url, "tomas");
  assert.match(alone.type, /^text\/html/);
  const page = alone.text;
  assert.match(page, new RegExp(`<figure class="alone">\\s*<img src="${url}" alt="" />`));
  assert.match(page, /<div class="mark" aria-hidden="true" style="background-image:url\(\/mark\/\d+-\d+-paper\.svg\?v=\d+\)"><\/div>/);
  assert.equal((await opened("/media/nothing.png", "tomas")).status, 404);
  // so it is in a frame or an app's own window, which are gone to as a tab is; set in a page it is the picture
  assert.match((await opened(url, "tomas", { "Sec-Fetch-Dest": "iframe", "Sec-Fetch-Mode": "navigate" })).type, /^text\/html/);
  assert.equal((await opened(url, "tomas", { "Sec-Fetch-Dest": "image", "Sec-Fetch-Mode": "no-cors" })).type, "image/png");

  // an SVG is a picture too, and one with a script in it is served so that the script cannot run
  const drawing = await upload("tomas", Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
  assert.equal(drawing.status, 201);
  const vector = await get((await drawing.json()).url, "mira");
  assert.equal(vector.headers.get("content-type"), "image/svg+xml");
  assert.match(vector.headers.get("content-security-policy"), /default-src 'none'.*sandbox/);
});

test("an upload needs a member, their token, and something that is a picture", async () => {
  const count = () => media.count();

  const before = count();
  const signedOut = await upload(null, DOT);
  assert.equal(signedOut.status, 401);
  assert.match((await signedOut.json()).error, /signed out/);

  const noToken = await upload("mira", DOT, { csrf: false });
  assert.equal(noToken.status, 403);
  assert.match((await noToken.json()).error, /out of date/);

  for (const [bytes, status, says] of [
    [Buffer.from("<html><script>alert(1)</script></html>"), 415, /not a picture/],
    [Buffer.from("%PDF-1.7 and so on"), 415, /not a picture/],
    [Buffer.from("PNG in name only"), 415, /not a picture/],
    [Buffer.alloc(0), 400, /empty/],
  ]) {
    const refused = await upload("mira", bytes);
    assert.equal(refused.status, status);
    assert.match((await refused.json()).error, says);
  }
  assert.equal(count(), before, "none of those were kept");

  for (const path of ["/media/nothing.png", "/media/..%2Fgesserit.db", "/media/GESSERIT.DB", "/media/gesserit.db"]) {
    assert.equal((await get(path, "mira")).status, 404, path);
  }
});

test("a post shows its pictures as figures, its formulas typeset, and its diagrams", async () => {
  const { url } = await (await upload("zak", DOT)).json();
  const square = "\\begin{tikzcd}\n  A \\arrow[r] & B\n\\end{tikzcd}";
  const id = await publish({
    title: "Shown, not told",
    body: [
      "Euler wrote $e^{i\\pi} + 1 = 0$ and it cost $5 to print, or $10 bound.",
      `![A dot](${url} "A dot, much enlarged")`,
      "$$\n\\int_0^1 x^2 \\, dx\n$$",
      `\`\`\`tikz Half a square.\n${square}\n\`\`\``,
    ].join("\n\n"),
  });

  const page = await read(`/p/${id}`, "mira");
  assert.match(page, new RegExp(`<figure class="figure"><img src="${url}" alt="A dot"[^>]*><figcaption>A dot, much enlarged</figcaption></figure>`));
  assert.equal(page.match(/<span class="katex">/g)?.length, 2, "one formula in the line and one set apart");
  assert.match(page, /<div class="math"><span class="katex-display">/);
  assert.match(page, /cost \$5 to print, or \$10 bound\./);
  assert.match(page, /href="\/katex\/katex\.min\.css/, "and the page brings the stylesheet that sets them");
  // this server was started without LaTeX, so the diagram is shown as its source, with the reason
  assert.match(page, /<figure class="figure figure--undrawn"><pre><code>\\begin\{tikzcd\}/);
  assert.match(page, /This diagram could not be drawn\. LaTeX is not installed on this server\./);
  // a work that keeps its text here shows what that text draws as a piece does, and says why where it cannot be drawn
  // (that it is drawn when its page is asked for can only be seen where LaTeX is installed)
  const work = await addWork({ title: "A work with a diagram in it", text: `Before it.\n\n\`\`\`tikz\n\\draw (0,0) -- (2,1);\n\`\`\`` });
  const kept = await read(`/p/${work}`, "mira");
  assert.match(kept, /<figure class="figure figure--undrawn"><pre><code>\\draw \(0,0\)/);
  assert.match(kept, /This diagram could not be drawn\. LaTeX is not installed on this server\./);
  assert.doesNotMatch(kept, /has not been drawn yet/);
  sentTo(await post(`/p/${work}/delete`, "zak"));

  // a page with no formula does without the stylesheet
  const plain = await publish({ title: "Told, not shown", body: "Only words." });
  assert.doesNotMatch(await read(`/p/${plain}`, "mira"), /katex/);

  // where its opening lines are quoted in a list, the formula is as typed and the picture is left out
  const listed = await read("/canon", "mira");
  assert.match(listed, /Euler wrote e\^\{i\\pi\} \+ 1 = 0 and it cost/);

  const sheet = await get("/katex/katex.min.css");
  assert.equal(sheet.status, 200);
  assert.match(sheet.headers.get("content-type"), /^text\/css/);
  assert.equal((await get("/katex/fonts/KaTeX_Main-Regular.woff2")).status, 200);
  assert.equal((await get("/katex/fonts/..%2Fkatex.min.css")).status, 404);
  for (const path of [`/tex/${"0".repeat(32)}.svg`, "/tex/nonsense.svg", `/tex/${"0".repeat(32)}`]) {
    assert.equal((await get(path, "mira")).status, 404, path);
  }
});

test("the preview shows a text as it would be published, and saves nothing", async () => {
  const before = posts.ledger().length;
  const preview = (who, fields, options) =>
    fetch(base + "/preview", {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Accept: "application/json", ...(who ? { Cookie: people[who].cookie } : {}) },
      body: new URLSearchParams({ ...(who && options?.csrf !== false ? { _csrf: people[who].csrf } : {}), ...fields }),
    });

  const response = await preview("mira", {
    title: "A title",
    body: "Gardens are **made**, and $x^2$ grows.\r\n\r\n<script>alert(1)</script>\r\n\r\n- one\r\n- two",
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^application\/json/);
  const { html } = await response.json();
  // a piece opens on no capital larger than the rest: its first line is a line like any other
  assert.match(html, /^<p>Gardens are <strong>made<\/strong>, and <span class="katex">/);
  assert.doesNotMatch(html, /class="opens"|class="initial"/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /<ul>\s*<li>one<\/li>\s*<li>two<\/li>\s*<\/ul>/);
  // without a title it is a short post, which opens on no capital
  assert.doesNotMatch((await (await preview("mira", { body: "Gardens are made." })).json()).html, /initial/);

  const noToken = await preview("mira", { body: "Words." }, { csrf: false });
  assert.equal(noToken.status, 403);
  assert.ok((await noToken.json()).error);
  assert.equal((await preview(null, { body: "Words." })).status, 401);
  assert.equal(posts.ledger().length, before);
});

/* ----------------------------------------------------- parts of the corpus */

test("the corpus can be narrowed to what surrounds one post or one member", async () => {
  const centre = await publish({ title: "The middle of things", body: "Where it starts." });
  const beside = await publishing("mira", () => publish({ on: String(centre), title: "One step away", body: "An answer." }, "mira"));
  const beyond = await publishing("tomas", () =>
    publish({ on: String(beside), title: "Two steps away", body: "An answer to the answer." }, "tomas")
  );
  const apart = await publish({ title: "Nothing to do with it", body: "Off by itself." });
  const node = (id) => new RegExp(`data-id="p${id}"`);
  /* in the whole corpus what is written here is not drawn but listed */
  const listed = (id) => new RegExp(`<tr id="p${id}" class="">`);

  // the members are not drawn unless asked for, so being by the same hand does not make two posts neighbours
  const near = await read(`/corpus?around=p${centre}`, "mira");
  assert.match(near, node(centre));
  assert.match(near, node(beside));
  assert.doesNotMatch(near, node(beyond));
  assert.doesNotMatch(near, node(apart));
  assert.match(near, new RegExp(`class="node node--article node--leaf is-centre"\\s+href="/p/${centre}"`));
  assert.match(near, /Around <a[^>]*><strong>The middle of things<\/strong><\/a/);
  assert.match(near, /2 of \d+ shown/);

  const further = await read(`/corpus?around=p${centre}&reach=2`, "mira");
  assert.match(further, node(beyond));
  assert.doesNotMatch(further, node(apart));
  const connected = await read(`/corpus?around=p${centre}&reach=all`, "mira");
  assert.match(connected, node(beyond));
  assert.doesNotMatch(connected, node(apart));
  // a reach that makes no sense is the nearest one
  assert.doesNotMatch(await read(`/corpus?around=p${centre}&reach=lots`, "mira"), node(beyond));

  // around a member: what they wrote, and the members are shown without being asked for
  const hers = await read(`/corpus?around=u${people.mira.id}`, "tomas");
  assert.match(hers, new RegExp(`class="node node--person is-centre"\\s+href="/m/mira"`));
  assert.match(hers, node(beside));
  assert.doesNotMatch(hers, node(apart));

  // something that is not in the corpus: all of it is shown, with a word to say so
  for (const around of ["p999999", `u999999`]) {
    const whole = await read(`/corpus?around=${around}`, "mira");
    assert.match(whole, /That is not in the corpus/);
    assert.match(whole, listed(apart));
  }
  const nonsense = await read("/corpus?around=%3Cscript%3E", "mira");
  assert.doesNotMatch(nonsense, /That is not in the corpus|is-centre/);
  assert.match(nonsense, listed(apart));

  // the post's page leads to its place on the corpus, which is its row in the list, and the member's page to the corpus with what they wrote lit
  assert.match(await read(`/p/${centre}`, "mira"), new RegExp(`href="/corpus#p${centre}">Find in Corpus</a>`));
  assert.match(await read("/corpus", "mira"), listed(centre));
  assert.match(await read("/m/mira", "tomas"), /href="\/corpus\?by=mira#apocrypha">In the corpus<\/a>/);
});

/* ------------------------------------------------------- the foundations */

/** adds a work as the form does, as one who keeps the corpus, and gives back its id */
async function addWork(fields, who = "zak") {
  const to = sentTo(await post("/submit", who, { medium: "Book (whole)", ...fields }));
  return Number(to.match(/^\/p\/(\d+)$/)[1]);
}

test("a foundation is added by those who keep the corpus, is published as it is added, and has a page of what is said of it", async () => {
  assert.equal(sentTo(await get("/submit")), "/login?next=%2Fsubmit");
  assert.equal(sentTo(await get("/works/new", "zak")), "/submit", "where a work was added from, before");
  const form = await read("/submit", "zak");
  assert.match(form, /<title>Add a Foundation · Gesserit<\/title>/);
  assert.match(form, /<h1 class="page-title page-title--form">Add a Foundation<\/h1>/);
  assert.doesNotMatch(form, />Submit</);
  assert.match(form, /<form\s+class="form compose compose--work"\s+method="post"\s+action="\/submit"\s+data-editor="work"\s*>/);
  // what is asked of it, each by a word: its title, whose it is and what it is, where it is, and what is said of it; not when it was made
  assert.deepEqual(
    [...form.matchAll(/<label for="\w+"[^>]*>([^<]+)<\/label>/g)].map((found) => found[1]),
    ["Title", "Author", "Type", "Link", "Notes", "Text"]
  );
  // whose it is, is one box to begin with, and the way to another is the script's and is not there without it
  assert.match(form, /<div class="authors" data-authors>\s*<label for="creator">Author<\/label>\s*<input id="creator" name="creator" value="" maxlength="160" autocomplete="off" list="creators" \/>\s*<button class="link link--quiet form__more" type="button" data-author-add hidden>Add author<\/button>/);
  assert.equal(form.match(/name="creator"/g).length, 1);
  // its notes are a small box, and under it is the box a piece is written in, for a work that is kept here whole. Over the
  // notes is what makes words bold or italic, and the page they are then written on as they will look: both are the script's
  assert.match(
    form,
    /<label for="body" id="body-label">Notes<\/label>\s*<div class="rich" data-rich>\s*<div class="rich__bar" role="toolbar" aria-label="Formatting" hidden>\s*<button class="tool" type="button" data-rich-do="bold" title="Bold" aria-label="Bold" aria-pressed="false"><b>B<\/b><\/button>\s*<button class="tool" type="button" data-rich-do="italic" title="Italic" aria-label="Italic" aria-pressed="false"><i>I<\/i><\/button>\s*<\/div>\s*<div class="rich__page" data-rich-page role="textbox" aria-multiline="true" aria-labelledby="body-label" spellcheck="true" hidden><\/div>\s*<textarea id="body" name="body" rows="3" maxlength="20000" data-suggest="people articles"><\/textarea>\s*<\/div>/
  );
  assert.match(form, /<label for="text">Text<\/label>[\s\S]*?<textarea[^>]*\sid="text"[^>]*\sname="text"[^>]*>/);
  assert.match(form, /<script src="\/static\/editor\.js\?v=\w+" defer><\/script>/);
  // at the end of the link's line is the way to send up a PDF in its place, which is the script's and is not there without it;
  // between them, put away until a PDF is kept, is where one stands in the link's place by the name others see it by
  assert.match(form, /<div class="paper-line" data-paper data-most="\d+">\s*<input id="link" name="link" type="text" inputmode="url" value=""[^>]*\/>\s*<div class="paper-kept" data-paper-kept hidden>[\s\S]*?<input\s+class="paper-kept__name"\s+name="paper_name"\s+value=""\s+maxlength="120"[^>]*placeholder="Name others see"[^>]*data-paper-name\s*\/>[\s\S]*?<\/div>\s*<button class="button button--small paper-line__pick" type="button" data-paper-pick hidden>Upload PDF<\/button>\s*<input type="file" accept="application\/pdf,\.pdf" hidden data-paper-file \/>\s*<\/div>/);
  // (that it is a PDF is said after its name, not before)
  assert.match(form, /data-paper-name\s*\/>\s*<span class="paper-kept__mark" aria-hidden="true">PDF<\/span>\s*<a class="paper-kept__act"/);
  // (nothing is said under the line until there is something to say)
  assert.match(form, /<p class="hint paper-line__said" data-paper-said role="status" hidden><\/p>/);
  // under the link is a line for another, and the way to more of them, which is the script's
  assert.match(form, /<div class="links" data-links>\s*<input class="links__more" name="more_link" type="text" inputmode="url" value="" maxlength="600"[^>]*aria-label="Another link" data-link-spare \/>\s*<button class="link link--quiet form__more" type="button" data-link-add hidden>Add another link<\/button>\s*<\/div>/);
  assert.doesNotMatch(form, /A PDF is kept here/);
  assert.match(form, /<script src="\/static\/work\.js\?v=\w+" defer><\/script>/);
  assert.doesNotMatch(form, /name="year"|Annotation/);
  // (a work need not be said to be any type of thing: the first of the list is none, and a work that is added begins at the first type there is)
  assert.match(form, /<select id="medium" name="medium">\s*<option value=""\s*>None<\/option>\s*<option value="Book \(whole\)" selected>Book \(whole\)<\/option>/);
  assert.deepEqual(
    [...form.match(/<select id="medium" name="medium">([\s\S]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)"[^>]*>([^<]+)</g)].map((found) => [found[1], found[2]]),
    ["Book (whole)", "Book (part)", "Essay", "Paper", "Passage", "Poem", "Speech", "Site", "Film", "Video", "Image"].map((type) => [type, type])
  );
  assert.match(
    form,
    /<div class="checks">\s*<label class="check"><input type="checkbox" name="show_tell" value="1"\s*\/> <span>Show and Tell<\/span><\/label>\s*<label class="check"><input type="checkbox" name="missionaria" value="1"\s*\/> <span>Missionaria<\/span><\/label>\s*<input type="hidden" name="foundational_asked" value="1" \/>\s*<label class="check" title="[^"]+"\s*><input type="checkbox" name="foundational" value="1"\s*\/> <span>Foundational<\/span><\/label\s*>\s*<label class="check check--number" title="[^"]+"\s*><span>Reading order<\/span> <input type="text" name="reading" value="" inputmode="numeric" maxlength="2" size="2" autocomplete="off" aria-describedby="reading-said" \/>\s*<span class="check__said" id="reading-said">of a founding text: 1 is read first<\/span><\/label\s*>\s*<\/div>/
  );
  // there is one thing to press, which publishes it; nothing is explained, and nothing is asked that was asked before
  assert.match(form, /<button class="button button--small" type="submit">Publish<\/button>\s*<a class="compose__cancel" href="\/corpus">Cancel<\/a>/);
  assert.doesNotMatch(form, /name="lineage"|name="annotation"|name="status"|class="hint"|class="rubric"|Existing media|to Selection|On the corpus|<fieldset|<legend|Save for review/);

  // it must have a title, a link must be one, and it is not taken without the page's token
  const before = posts.ledger().length;
  for (const [fields, said] of [
    [{ title: " " }, /A work needs its title\./],
    [{ title: "Leviathan", link: "javascript:alert(1)" }, /web address/],
  ]) {
    const refused = await post("/submit", "zak", { medium: "Essay", ...fields });
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), said);
  }
  assert.equal((await post("/submit", "zak", { title: "Leviathan" }, { csrf: false })).status, 403);
  assert.equal(posts.ledger().length, before);

  const fields = {
    title: "Leviathan",
    creator: "Thomas Hobbes",
    year: "1651",
    medium: "Scroll",
    link: "https://example.org/leviathan",
    body: "Where the sovereign is *made*.",
    show_tell: "1",
  };
  const id = await addWork({ ...fields, status: "draft", lineage: "The social contract", annotation: "Said twice." });
  let work = posts.byId(id);
  assert.equal(work.kind, "work");
  assert.equal(work.status, "published", "there is nothing to review: it is on the corpus as it is added");
  assert.ok(!work.medium, "a kind of thing that is not offered is no kind in particular");
  assert.deepEqual([work.show_tell, work.missionaria, work.annotation, work.lineage], [1, 0, null, null]);
  assert.match(await read("/corpus", "tomas"), /Leviathan/);
  sentTo(await post(`/p/${id}/edit`, "zak", { ...fields, medium: "Book (part)" }));

  // its page is its title, upright as the title of a piece written here is; whose it is and what it is; and what is said of it:
  // no date, nobody's name, no margin
  const page = await read(`/p/${id}`, "tomas");
  assert.match(page, /<h1 class="post__title post__title--text post__title--work">\s*<a href="https:\/\/example\.org\/leviathan" rel="noopener noreferrer" title="Where it is to be found">Leviathan<\/a>\s*<\/h1>/);
  assert.doesNotMatch(page, /<cite>/, "no title is in italics");
  assert.match(page, new RegExp(`<p class="work__acts">\\s*<a href="/corpus#p${id}">Find in Corpus</a>\\s*</p>`));
  // whose it is and what it is stand across from the title and not under it, over the ways on from the page
  assert.match(page, new RegExp(`</h1>\\s*<div class="work__side">\\s*<p class="work__by">Thomas Hobbes · Book \\(part\\)</p>\\s*<p class="work__acts">\\s*<a href="/corpus#p${id}">Find in Corpus</a>\\s*</p>\\s*</div>\\s*</div>`));
  // what is said of it stands in the body of the page, under its title: not folded away, and with no word over it
  assert.doesNotMatch(page, /<details class="fold annotation">|<summary>Annotation<\/summary>/);
  assert.match(page, /<\/div>\s*<\/div>\s*<div class="prose annotation__text annotation__text--open">[\s\S]*Where the sovereign is <em>made<\/em>\./);
  // nothing of the work is kept here: where a PDF of it would be is a faint box that holds its place, which says so
  assert.match(page, /<p class="paper-place"><span>No PDF yet<\/span><\/p>\s*<\/article>/);
  assert.doesNotMatch(page, /class="paper"|<iframe|Add a PDF|class="work__links"/);
  assert.match(page, /<a href="\/corpus" aria-current="true">Corpus<\/a>/, "it stands under the corpus in the menu");
  assert.doesNotMatch(
    page,
    /1651|<time|Recommended by|Zak Hurst|class="rubric|class="flourish|id="notes"|Margin notes|id="commentaries"|\/notes"|In the corpus|Annotations|Claims|tag--canon|\/edit"|post__centre|href="\/write\?on=/
  );
  // those who keep the corpus have the way to change it before the way to its place, and the box is the way to add a PDF
  const keepers = await read(`/p/${id}`, "zak");
  assert.match(keepers, new RegExp(`<p class="work__acts">\\s*<a href="/p/${id}/edit">Edit</a>\\s*<a href="/corpus#p${id}">Find in Corpus</a>`));
  assert.match(keepers, new RegExp(`<a class="paper-place" href="/p/${id}/edit"><span>Add a PDF</span></a>\\s*</article>`));
  // a work with no link is its title and no more
  const mine = await addWork({ title: "De Cive", creator: "thomas hobbes", year: "1642" });
  assert.match(await read(`/p/${mine}`, "mira"), /<h1 class="post__title post__title--text post__title--work">\s*De Cive\s*<\/h1>/);
  // it has no margin to write in
  assert.equal((await post(`/p/${id}/notes`, "tomas", { body: "A note in the margin of a book." })).status, 403);

  // it is not writing: listed among the foundations, and not in the canon whoever added it
  assert.match(await read("/", "zak"), new RegExp(`href="/p/${mine}" title="De Cive"\\s*>De Cive</a\\s*></strong\\s*>\\s*<span class="ledger__more">hobbes · Book \\(whole\\)</span>`));
  assert.doesNotMatch(await read("/canon", "mira"), /De Cive/);
  // but it is found by searching, by its title or by whose it is
  assert.match(await read("/search?q=leviathan", "tomas"), new RegExp(`href="/p/${id}"`));
  assert.match(await read("/search?q=hobbes", "tomas"), new RegExp(`href="/p/${mine}"`));
  // an author who is there already is offered when another of theirs is added, once, as first written
  const offered = await read("/submit", "zak");
  assert.equal(offered.match(/<option value="Thomas Hobbes"><\/option>/g)?.length, 1);
  assert.doesNotMatch(offered, /<option value="thomas hobbes">/);

  // it is changed by those who edit, with the form it was added with, and by nobody else
  for (const who of ["mira", "tomas"]) {
    assert.equal((await get(`/p/${id}/edit`, who)).status, 403);
    assert.equal((await post(`/p/${id}/edit`, who, { title: "Mine now" })).status, 403);
    assert.equal((await post(`/p/${id}/delete`, who)).status, 403);
  }
  const edit = await read(`/p/${id}/edit`, "zak");
  assert.match(edit, /<h1 class="page-title page-title--form">Edit<\/h1>/);
  assert.match(edit, new RegExp(`<form\\s+class="form compose compose--work"\\s+method="post"\\s+action="/p/${id}/edit"\\s+data-editor="w${id}"\\s*>`));
  assert.match(edit, /<input id="creator" name="creator" value="Thomas Hobbes"/);
  assert.match(edit, /<option value="Book \(part\)" selected>Book \(part\)<\/option>/);
  assert.match(edit, /name="show_tell" value="1" checked \/>/);
  assert.match(edit, /<button class="button button--small" type="submit">Save<\/button>/);
  assert.match(edit, /data-confirm="Delete this post for good\?">Delete this post<\/button>/);
  assert.equal((await post(`/p/${id}/edit`, "zak", { title: "" })).status, 422);
  assert.equal(sentTo(await post(`/p/${id}/edit`, "zak", { title: "Leviathan", creator: "Hobbes", year: "1651", medium: "Book (whole)" })), `/p/${id}`);
  work = posts.byId(id);
  assert.deepEqual([work.creator, work.medium, work.link, work.kind, work.status], ["Hobbes", "Book (whole)", null, "work", "published"]);

  // there are no lineages any more, and their pages are not there
  for (const path of ["/lineages", "/lineages?renamed=x"]) assert.equal((await get(path, "zak")).status, 404, path);
  assert.equal((await post("/lineages/rename", "zak", { from: "a", to: "b" })).status, 404);

  // deleted, it is gone
  assert.equal(sentTo(await post(`/p/${mine}/delete`, "zak")), "/");
  assert.equal(sentTo(await post(`/p/${id}/delete`, "zak")), "/");
  assert.equal((await get(`/p/${id}`, "mira")).status, 404);
});

test("the corpus is three sections on one page: the claims, which are the bullets of the piece pinned in Editorial, the foundations drawn, and the apocrypha listed", async () => {
  const essay = await publish({ title: "The essay of essays", body: "What everything here answers." });
  const beside = await publishing("mira", () => publish({ on: String(essay), title: "Beside the essay", body: "An answer." }, "mira"));
  const old = await addWork({ title: "An old book", creator: "Someone long dead", year: "1200" });
  const older = await addWork({ title: "An older book", year: "c. 400 BC", medium: "Book (part)" });
  const loose = await addWork({ title: "A film apart", medium: "Video" });
  await publishing("tomas", () => publish({ on: String(old), title: "On an old book", body: "A commentary on a work." }, "tomas"));

  // the essay the corpus is drawn around is the piece that is pinned in the list of every piece: the two are one thing, which
  // those who edit say there. Nothing on a piece's own page offers it, and the way it used to be chosen is gone
  const other = await publish({ title: "Another essay, never the centre", body: "Beside the point." });
  const untitled = await publish({ title: "", body: "No title yet.", status: "draft" });
  const offer = /class="post__centre"|\/centre"|Set this at the centre/;
  for (const who of ["mira", "zak"]) assert.doesNotMatch(await read(`/p/${essay}`, who), offer);
  assert.equal((await post(`/p/${essay}/centre`, "zak")).status, 404);
  const was = posts.pinned()?.id ?? null;
  const pin = (id, who = "zak", fields = {}, how) => post(`/p/${id}/pin`, who, fields, how);
  assert.equal((await pin(essay, "mira")).status, 403);
  assert.equal((await pin(beside)).status, 422, "a commentary answers something else");
  assert.equal((await pin(old)).status, 422, "a work was not written here");
  assert.equal((await pin(untitled)).status, 422, "a piece with no title has nothing to be drawn by");
  assert.equal((await pin(999999)).status, 404);
  assert.equal((await pin(essay, "zak", {}, { csrf: false })).status, 403);
  const earlier = posts.centre();
  assert.ok(earlier && earlier.id !== essay, "until one is pinned it is the earliest of the canon");
  assert.equal(sentTo(await pin(essay)), "/");
  assert.equal(posts.pinned().id, essay);
  assert.equal(posts.centre().id, essay);
  // in the list it is the Claims: a table of its own, the first, of one row, with a pin where the others have a handle, since it is
  // not moved. It has everything a row of the apocrypha has but the way to the foundations, and nothing there unpins it
  const list = await read("/", "zak");
  const tables = [...list.matchAll(/<table class="members ledger ledger--(\w+)">[\s\S]*?<\/table>/g)];
  assert.deepEqual(tables.map((found) => found[1]), ["claims", "apocrypha", "foundations"]);
  const [claimsTable, apocryphaTable] = tables.map((found) => found[0]);
  assert.match(
    claimsTable,
    /<th scope="col">Claims<\/th>\s*<th scope="col" class="ledger__status">Status<\/th>\s*<th scope="col" class="ledger__tick">Published<\/th>\s*<th scope="col" class="ledger__tick">Missionaria<\/th>\s*<th scope="col" class="members__actions">\s*<span class="visually-hidden">Actions<\/span>\s*<\/th>/
  );
  assert.match(claimsTable, new RegExp(`<tbody class="ledger__pinned"><tr data-id="${essay}" class="is-pinned">`));
  assert.equal(claimsTable.match(/<tr data-id=/g).length, 1, "it is one row");
  assert.equal(list.match(/class="is-pinned"/g).length, 1);
  assert.equal(list.match(/<tr data-id="(\d+)"/)[1], String(essay), "it stands first");
  assert.doesNotMatch(apocryphaTable, new RegExp(`<tr data-id="${essay}"`), "and is not among the apocrypha");
  const pinned = list.match(new RegExp(`<tr data-id="${essay}" class="is-pinned">[\\s\\S]*?</tr>`))[0];
  assert.match(pinned, /<span class="ledger__pin" title="[^"]+">[\s\S]*?<span class="visually-hidden">Pinned[^<]*<\/span>/);
  assert.doesNotMatch(pinned, /data-grip|Unpin|\/pin"|\/move"|Move to Foundations/);
  for (const part of [
    `action="/p/${essay}/status" data-status`,
    `action="/p/${essay}/mark" data-mark="struck"`,
    `action="/p/${essay}/mark" data-mark="highlit"`,
    `<details class="flag" data-flag>`,
    `action="/p/${essay}/published" data-tick`,
    `action="/p/${essay}/missionaria" data-tick`,
    `<a class="link" href="/p/${essay}/edit">Edit</a>`,
  ])
    assert.ok(pinned.includes(part), part);
  // no row offers to be pinned, and none to be unpinned
  assert.doesNotMatch(list, /\/pin"|>Pin<\/button>|>Unpin</);
  assert.match(list, new RegExp(`<a href="/p/${untitled}" title="\\[Untitled\\]"\\s*><span class="ledger__untitled">\\[Untitled\\]</span></a`), "a piece with no title is listed as untitled");
  // one piece is pinned at a time: pinning another, which the list no longer offers, would take its place
  sentTo(await pin(other));
  assert.equal(posts.pinned().id, other);
  assert.equal(posts.centre().id, other);
  // unpinning a piece that is not pinned changes nothing; unpinning the one that is leaves none, and the corpus finds its own centre
  sentTo(await pin(essay, "zak", { off: "1" }));
  assert.equal(posts.pinned().id, other);
  sentTo(await pin(other, "zak", { off: "1" }));
  assert.equal(posts.pinned(), null);
  assert.equal(posts.centre().id, earlier.id);
  const unpinned = await read("/", "zak");
  assert.doesNotMatch(unpinned, /is-pinned|ledger__pinned|>Unpin<|ledger--claims|>Claims</, "with none pinned there is no such table");
  // with none pinned, the piece the corpus is drawn around for want of one is the only row that offers it
  assert.match(unpinned, new RegExp(`<form method="post" action="/p/${earlier.id}/pin">[\\s\\S]*?<button class="link" type="submit">Pin</button>`));
  assert.equal(unpinned.match(/\/pin">/g).length, 1);
  sentTo(await pin(essay));
  for (const id of [other, untitled]) sentTo(await post(`/p/${id}/delete`, "zak"));
  const chosen = await read(`/p/${essay}`, "zak");
  // nothing on its page says that it is: it is where it stands on the corpus that says so
  assert.doesNotMatch(chosen, /At the centre of the corpus/);
  assert.doesNotMatch(chosen, offer);

  // its claims are the bullets of its text, wherever in the text they stand
  const text = "What everything here answers.\n\n- The first claim, *plainly*\n- The second, with [a link](https://example.org/claim)\n  - and one under it\n\nAnd more is said after.";
  sentTo(await revise(essay, { title: "The essay of essays", body: text }));
  const corpus = await read("/corpus", "mira");
  const node = (id) => new RegExp(`data-id="p${id}"`);
  // the whole corpus is three sections on one page, each under its name, and the names are set alike: the claims; the foundations,
  // over a drawing of their own; and the apocrypha, which are a list as Editorial's is
  const sections = [...corpus.matchAll(/<section class="corpus__section corpus__section--(\w+)(?: corpus__section--feed)?" id="\1" aria-labelledby="\1-title">([\s\S]*?)<\/section>/g)];
  assert.deepEqual(sections.map((found) => found[1]), ["claims", "foundations", "apocrypha"]);
  const [claims, foundations, apocrypha] = sections.map((found) => found[2]);
  for (const [section, key, name] of [[claims, "claims", "Claims"], [foundations, "foundations", "Foundations"], [apocrypha, "apocrypha", "Apocrypha"]])
    assert.match(section, new RegExp(`^\\s*<div class="corpus__section-head">\\s*<div class="corpus__layer">\\s*<h2 class="corpus__layer-name" id="${key}-title">${name}</h2>\\s*</div>\\s*</div>`));
  // the claims are a list of plain words, one set under another where the text sets it so: nothing in them leads anywhere or opens,
  // and under the list is the way to the whole of the text
  assert.match(
    claims,
    new RegExp(
      `<div class="claims__read" id="p${essay}">\\s*<ul class="claims">\\s*<li>The first claim, plainly</li>\\s*<li>The second, with a link<ul class="claims__under">\\s*<li>and one under it</li>\\s*</ul></li>\\s*</ul>\\s*<p class="claims__more"><a href="/p/${essay}">Read the full text</a></p>\\s*</div>`
    )
  );
  assert.doesNotMatch(claims, /<details|<summary|<em>|example\.org|<form|<textarea|What everything here answers|And more is said/);
  // the piece itself is neither drawn nor listed, and nothing says whom it is all for
  assert.doesNotMatch(corpus, /\sdata-main\s/);
  assert.doesNotMatch(corpus, node(essay));
  assert.doesNotMatch(apocrypha, new RegExp(`/p/${essay}"`));
  assert.equal(corpus.match(new RegExp(`href="/p/${essay}"`, "g")).length, 1);
  assert.doesNotMatch(corpus, /keystone|For future humans|Claims ▾/);
  assert.match(apocrypha, /<table class="members ledger ledger--apocrypha ledger--read" aria-labelledby="apocrypha-title">\s*<tbody>/);
  // (a piece's own page leads to its place on the corpus, which for the Claims is where its claims stand)
  assert.match(await read(`/p/${essay}`, "mira"), new RegExp(`href="/corpus#p${essay}">Find in Corpus</a>`));
  // the works stand about where the essay stood, which is still the middle of their sheet
  {
    const [, width, height] = foundations.match(/<svg\s+class="graph__sheet"\s+viewBox="0 0 (\d+) (\d+)"/).map(Number);
    const at = foundations.match(/data-graph\s+data-layer="foundations"\s+data-origin="([\d.-]+) ([\d.-]+)"/).slice(1).map(Number);
    assert.ok(Math.hypot(at[0] - width / 2, at[1] - height / 2) < 1, "the foundations are set out about the middle of their sheet");
  }
  assert.doesNotMatch(apocrypha, /data-graph|<svg/, "the apocrypha are not drawn");
  for (const id of [old, older, loose]) {
    assert.match(foundations, node(id), "a work is among the foundations");
    assert.doesNotMatch(apocrypha, new RegExp(`/p/${id}"`));
  }
  // what is written here and published is among the apocrypha, each a row that is its title and leads to it: nothing of how far
  // along it is, nothing to tick, nothing to change it with
  assert.match(
    apocrypha,
    new RegExp(`<tr id="p${beside}" class="">\\s*<td class="ledger__title">\\s*<strong\\s*><a href="/p/${beside}"\\s*>Beside the essay</a\\s*></strong\\s*>\\s*<span class="feed__excerpt">An answer\\.</span>\\s*</td>\\s*</tr>`)
  );
  assert.doesNotMatch(foundations, node(beside));
  assert.doesNotMatch(apocrypha, /<form|<select|<input|data-grip|ledger__status|ledger__check|ledger__acts|\/edit"|Status|Published|Missionaria/);
  // titles nobody has put anywhere stand all the way round the essay, on both sides of it
  const [, width] = foundations.match(/<svg\s+class="graph__sheet"\s+viewBox="0 0 (\d+) (\d+)"/).map(Number);
  const across = [old, older, loose].map((id) => Number(foundations.match(new RegExp(`data-id="p${id}"[^>]*transform="translate\\(([\\d.-]+) `))[1]));
  assert.ok(across.some((x) => x < width / 2) && across.some((x) => x > width / 2), "the works stand on both sides of the essay");
  // a work is its title in one of the teals and turquoises of the foundations, with a glow, and under it what kind of thing it is. A whole book has
  // a small open book drawn over its title, which is set in spaced capitals: nothing is drawn about the title, and nothing filled
  assert.match(
    corpus,
    new RegExp(
      `class="node node--work node--found node--found-\\d"\\s+href="/p/${old}"[\\s\\S]*?<rect class="node__plate"[^>]*/>\\s*<path class="node__book" transform="translate\\(0 -[\\d.]+\\)" d="M[^"]+" />\\s*<text[^>]*filter="url\\(#glow\\)"[^>]*><tspan class="node__title node__title--caps"[^>]*>An old book</tspan><tspan class="node__extent" x="0" dy="[\\d.]+"[^>]*>Book \\(whole\\)</tspan></text>`
    )
  );
  // a part of a book has the capitals and not the open book; what is not a book has neither
  const drawn = (id) => corpus.match(new RegExp(`data-id="p${id}"[\\s\\S]*?</a>`))[0];
  assert.match(drawn(older), /<tspan class="node__title node__title--caps"[^>]*>An older book<\/tspan><tspan class="node__extent" x="0" dy="[\d.]+"[^>]*>Book \(part\)<\/tspan>/);
  assert.doesNotMatch(drawn(older), /node__book|node__region/);
  assert.match(drawn(loose), /<tspan class="node__title"[^>]*>A film apart<\/tspan><tspan class="node__extent" x="0" dy="[\d.]+"[^>]*>Video<\/tspan>/);
  assert.doesNotMatch(drawn(loose), /node__book|node__region|node__title--caps/);
  assert.equal(corpus.match(/class="node__book"/g).length, 1);
  assert.doesNotMatch(corpus, /class="node__region"/, "no book is drawn as a territory unless the forum is told to draw them so");
  // the open book stands in room of its own over the title, inside what is pressed: the plate reaches further above the title's place than below it
  const [, plateTop, plateTall] = drawn(old).match(/<rect class="node__plate" x="[^"]+" y="(-[\d.]+)" width="[^"]+" height="([\d.]+)"/).map(Number);
  assert.ok(-plateTop > plateTall / 2 + 5, "a whole book has room over its title for the open book");
  const [, partTop, partTall] = drawn(older).match(/<rect class="node__plate" x="[^"]+" y="(-[\d.]+)" width="[^"]+" height="([\d.]+)"/).map(Number);
  assert.ok(Math.abs(-partTop - partTall / 2) < 0.2, "and a title with nothing over it stands at the middle of its plate");
  // the figure the corpus is kept by is behind the drawing, in its frame, with the lie of the land about her; no compass stands over any title
  assert.match(
    foundations,
    /<div class="graph-frame">\s*<div class="corpus__land" aria-hidden="true">\s*<svg class="corpus__contours graph__contours"[\s\S]*?<\/svg>\s*<\/div>\s*<img class="corpus__figure" src="\/static\/figure\.webp\?v=\w+"[^>]*aria-hidden="true" data-corpus-figure \/>\s*<div\s+class="graph graph--whole"/
  );
  assert.equal(corpus.match(/figure\.webp/g).length, 1);
  assert.doesNotMatch(corpus, /graph__figure|<image/);
  assert.doesNotMatch(corpus, /node__cartouche/);
  assert.doesNotMatch(corpus, /node__rose/);
  // while the essay waits for its title, which is written between brackets until then, it is marked out with a dashed line where it is drawn
  sentTo(await revise(essay, { title: "[Title tbd]", body: text }));
  assert.match(await read(`/corpus?around=p${essay}`, "mira"), new RegExp(`data-id="p${essay}"[\\s\\S]*?<rect class="node__cartouche"[^>]*rx="[\\d.]+" />[\\s\\S]*?\\[Title tbd\\]`));
  sentTo(await revise(essay, { title: "The essay of essays", body: text }));
  assert.doesNotMatch(corpus, /\(entire book\)|\(film\)|node__dot/);
  // it says whose it is and what it is, and not who put it here nor when it was made
  assert.match(corpus, new RegExp(`href="/p/${old}"\\s+data-id="p${old}"\\s+data-name="An old book"\\s+data-by="Someone long dead · Book \\(whole\\)"`));
  assert.match(corpus, /aria-label="An old book — Someone long dead · Book \(whole\)"/);
  assert.doesNotMatch(corpus, /· 1200|>1200<|400 BC|In the lineage/);
  // nothing joins a work to the essay, and nothing rings them
  assert.doesNotMatch(corpus, /edge--descent|edge--commentary|<marker|marker-end|class="ring|node--lineage/);
  // at the head of the page, at the left, is its name, the same on every view of the corpus; a member is offered nothing to add to it
  // or to change it by, and is not shown that there is an Editor Mode. Nothing chooses what is shown, and nothing is explained
  assert.match(corpus, /<div class="corpus corpus--whole" data-corpus\s*>\s*<div class="corpus__head">\s*<div class="corpus__lead">\s*<h1 class="page-title page-title--corpus">Corpus<\/h1>/);
  assert.doesNotMatch(corpus, /Centre all/);
  assert.doesNotMatch(corpus, /class="page-head__acts"|class="graph__arranges"|class="switch|Editor Mode|data-editing|data-arrange|data-graph-edit|graph__foot/);
  // what is chosen opens at the foot of the drawing, to the right; there are no buttons to zoom it with, and none to arrange it
  assert.match(corpus, /<div class="graph__corner">\s*<div class="graph__card" data-graph-card aria-live="polite" hidden><\/div>\s*<\/div>/);
  assert.doesNotMatch(corpus, /graph__tools|data-zoom|>Fit<|>Arrange<|Show:/);
  assert.doesNotMatch(corpus, /href="\/write"|href="\/submit"|Submit to Selection|arrange=1|data-edit=|Everything here|class="lede"|class="key"|graph__tally|graph__how|in the canon/);
  // an admin's corpus is the same page, with the switch that turns Editor Mode on: nothing is added to or changed from here
  const kept = await read("/corpus", "zak");
  assert.match(
    kept,
    /<a class="switch" role="switch" aria-checked="false" href="\/corpus\?edit=1"\s*><span class="switch__track" aria-hidden="true"><span class="switch__knob"><\/span><\/span><span class="switch__name">Editor Mode<\/span><\/a\s*>/
  );
  assert.doesNotMatch(kept, /href="\/write"|href="\/submit"|data-editing|data-arrange|data-graph-edit|<textarea|graph__foot/);
  const body = (page) => page.slice(page.indexOf('<div class="corpus '), page.indexOf("</main>")).replace(/<a class="switch"[\s\S]*?<\/a\s*>/, "").replace(/\s+/g, " ");
  assert.ok(body(corpus).length > 2000);
  assert.equal(body(kept), body(corpus), "and is otherwise what everyone reads");

  // nothing shows a layer by itself any more: whatever is asked for, the page is the whole of it
  assert.doesNotMatch(corpus, /Antecedent|Succession|node--bark/, "neither layer goes by its old name");
  for (const layer of ["apocrypha", "foundations", "nonsense", "succession"]) {
    const asked = await read(`/corpus?layer=${layer}`, "mira");
    for (const id of ["claims", "foundations", "apocrypha"]) assert.match(asked, new RegExp(`<section class="corpus__section[^"]*" id="${id}"`), `${layer}: ${id}`);
    assert.doesNotMatch(asked, /Show:|<strong>Apocrypha<\/strong>|<strong>Foundations<\/strong>/);
  }
  // what is not published is not on it, and nor is the letter set after a title in Editorial
  const unseen = await publish({ title: "Not yet for anyone", body: "A draft.", status: "draft" });
  const lettered = await publish({ title: "Lettered in Editorial", body: "With a letter after its title.", hand: "b" });
  const hidden = await addWork({ title: "A work held back", creator: "Nobody Yet" });
  sentTo(await post(`/p/${hidden}/published`, "zak", [["published", "0"]]));
  const read2 = await read("/corpus", "mira");
  assert.doesNotMatch(read2, /Not yet for anyone|A work held back|<sup|class="hand"/);
  assert.match(read2, new RegExp(`<a href="/p/${lettered}"\\s*>Lettered in Editorial</a`));
  assert.doesNotMatch(await read("/corpus", "zak"), /Not yet for anyone|A work held back|<sup|class="hand"/, "nor on an admin's, outside Editor Mode");
  for (const id of [unseen, lettered, hidden]) sentTo(await post(`/p/${id}/delete`, "zak"));

  // around a work: the essay it leads in to, and what was written on it, with the lines between
  const around = await read(`/corpus?around=p${old}`, "mira");
  assert.match(around, new RegExp(`class="node node--work node--found node--found-\\d is-centre"\\s+href="/p/${old}"`));
  assert.match(around, new RegExp(`class="edge edge--descent"\\s+data-from="p${old}"\\s+data-to="p${essay}"`));
  assert.match(around, /On an old book/);
  assert.doesNotMatch(around, node(loose));

  // without the works there is nothing outside what is written
  for (const id of [old, older, loose]) sentTo(await post(`/p/${id}/delete`, "zak"));
  // and the centre, unpublished, gives way to the one before
  sentTo(await revise(essay, { title: "The essay of essays", body: "Withdrawn.", status: "draft" }));
  assert.equal(posts.centre().id, earlier.id);
  sentTo(await revise(essay, { title: "The essay of essays", body: "Back again." }));
  assert.equal(posts.centre().id, essay);
  // (the piece the corpus was drawn around before this is pinned, as it is on a forum that had pieces before there was pinning)
  posts.pin(was ?? earlier.id);
  assert.equal(posts.centre().id, was ?? earlier.id);
});

test("in Editor Mode the admins arrange the corpus by hand, and a title stays where it was put and as it was shaped once that is saved", async () => {
  const work = await addWork({ title: "Placed by hand" });
  const written = await publish({ title: "Left to find its own place", body: "Unplaced." });
  const unseen = await publish({ title: "Not there to be placed", body: "Unpublished.", status: "draft" });
  const placesFor = async (who = "mira") => {
    const corpus = await read("/corpus", who);
    const origin = corpus.match(/data-origin="([\d.]+) ([\d.]+)"/).slice(1).map(Number);
    const place = (id) => corpus.match(new RegExp(`data-id="p${id}"[^>]*transform="translate\\(([\\d.-]+) ([\\d.-]+)\\)"`)).slice(1).map(Number);
    return (id) => place(id).map((n, i) => Math.round((n - origin[i]) * 10) / 10);
  };
  const before = await placesFor();

  // Editor Mode is turned on by a switch at the head of the corpus, which the admins have and nobody else is shown; asked for
  // by anyone else, the corpus is as everyone reads it, and nothing of it is theirs to do
  assert.match(await read("/corpus", "zak"), /<a class="switch" role="switch" aria-checked="false" href="\/corpus\?edit=1"/);
  for (const path of ["/corpus", "/corpus?edit=1", "/corpus?arrange=1"])
    assert.doesNotMatch(await read(path, "mira"), /data-arrange|\/corpus\/arrange|Reset all|data-editing|Editor Mode|class="switch|data-graph-edit|\/corpus\/node|\/corpus\/claims/, path);
  assert.equal((await post("/corpus/arrange", "mira", { places: `p${work}:-300,120` })).status, 403);
  await publishing("mira", async () => {
    assert.equal((await post("/corpus/arrange", "mira", { places: `p${work}:-300,120` })).status, 403);
    assert.doesNotMatch(await read("/corpus?edit=1", "mira"), /data-arrange|data-editing|Editor Mode/, "nor is it a sub-admin's");
  });
  const arranging = await read("/corpus?edit=1&layer=apocrypha&mark=show-tell", "zak");
  // the switch is on, and leads back to the corpus as everyone reads it
  assert.match(arranging, /<div class="corpus corpus--whole corpus--editing" data-corpus data-editing>/);
  assert.match(arranging, /<a class="switch is-on" role="switch" aria-checked="true" href="\/corpus"/);
  // it is the same page, of the same sections: the foundations are there to be arranged, and the apocrypha are listed under them
  assert.equal(arranging.match(/<div\s+class="graph graph--whole"\s+data-graph\s+data-layer="foundations"\s+data-arrange\s+data-origin="[\d.]+ [\d.]+"\s+style="[^"]+"\s*>/g).length, 1);
  assert.match(arranging, /id="apocrypha"[\s\S]*Left to find its own place/);
  // (it is still found where the corpus was arranged from before)
  assert.match(await read("/corpus?arrange=1", "zak"), /data-corpus data-editing>/);
  // what the layout is saved with stands at the foot of the drawing, to the right, the saving of it a small button as every
  // page's is; where each title is put and how each is shaped go together. What forgets every place is not the saving of
  // them, and says so. There are no buttons to zoom with
  assert.match(
    arranging,
    /<div class="graph__foot">\s*<div class="graph__arrange">\s*<form method="post" action="\/corpus\/arrange" data-arrange-form>[\s\S]*?<input type="hidden" name="places" value="" \/>\s*<input type="hidden" name="shapes" value="" \/>\s*<button class="button button--small" type="submit" title="[^"]*">Save<\/button>\s*<\/form>[\s\S]*?title="Forget every saved place and shape[^"]*"[\s\S]*?Reset all\s*<\/button>\s*<\/form>\s*<\/div>\s*<\/div>\s*<\/div>/
  );
  assert.doesNotMatch(arranging, /graph__tools|data-zoom|>Fit</);
  // the ways to add to the corpus are here and nowhere else on it: each at the end of the line its section is named on
  assert.match(arranging, /id="foundations-title">Foundations<\/h2>\s*<\/div>\s*<p class="page-head__acts"><a class="button button--small" href="\/submit">Add Foundation<\/a><\/p>/);
  assert.match(arranging, /id="apocrypha-title">Apocrypha<\/h2>\s*<\/div>\s*<p class="page-head__acts"><a class="button button--small" href="\/write">New Piece<\/a><\/p>/);
  // nothing is written over the drawing to say how it is done
  assert.doesNotMatch(arranging, /class="graph__arranges"|graph__how|data-arrange-how|Click titles to select them|Start again/);
  assert.match(arranging, new RegExp(`data-id="p${work}"`), "every title is there to be moved");
  // none says how it is shaped until someone shapes it
  assert.doesNotMatch(arranging, /data-wrap=/);
  assert.doesNotMatch(arranging, /Show:|node__star/);

  // where each is put is said from the essay at the centre; what cannot be read is refused, and nothing is moved by it
  for (const places of ["p1", `p${work}:1`, `p${work}:1e3,2`, `u${people.mira.id}:1,2`, `p${work}:1,2;`, `p${work}:123456,2`])
    assert.equal((await post("/corpus/arrange", "zak", { places })).status, 400, places);
  assert.equal((await post("/corpus/arrange", "zak", { places: `p${work}:-300,120` }, { csrf: false })).status, 403);
  assert.deepEqual((await placesFor())(work), before(work));

  // until it is saved the corpus everyone reads is as it was; saved, it is as it was set, and Editor Mode says so and stays on
  assert.equal(sentTo(await post("/corpus/arrange", "zak", { places: `p${work}:-300.5,120 p${unseen}:10,10 p999999:1,1` })), "/corpus?edit=1&saved=1");
  assert.match(await read("/corpus?edit=1&saved=1", "zak"), /<p class="notice[^"]*"[^>]*>Saved\. The corpus is now as you have set it\.<\/p>/);
  assert.doesNotMatch(await read("/corpus?saved=1", "zak"), /The corpus is now as you have set it/);
  let now = await placesFor();
  assert.deepEqual(now(work), [-300.5, 120]);
  assert.deepEqual([posts.byId(unseen).corpus_x, posts.byId(unseen).corpus_y], [null, null], "what is not on the corpus has no place on it");
  // it stays there when the corpus grows, and can be put on either side
  const later = await addWork({ title: "Added after the arranging" });
  assert.deepEqual((await placesFor())(work), [-300.5, 120]);
  sentTo(await post("/corpus/arrange", "zak", { places: `p${work}:420,-64.25` }));
  assert.ok((await placesFor())(work)[0] > 0, "it is where it was put");
  assert.deepEqual([posts.byId(work).corpus_x, posts.byId(work).corpus_y], [420, -64.25]);
  // and no further off than the sheet could be read at
  sentTo(await post("/corpus/arrange", "zak", { places: `p${work}:-99999,99999` }));
  assert.deepEqual([posts.byId(work).corpus_x, posts.byId(work).corpus_y], [-4000, 4000]);

  // a title is shaped by how many letters go to a line of it. By itself a long one is broken as the drawing sees fit
  const long = await addWork({ title: "A title long enough to be broken over several lines of the map", medium: "Essay" });
  const linesOf = async (id, who = "mira") =>
    [...(await read("/corpus", who)).match(new RegExp(`data-id="p${id}"[\\s\\S]*?</a>`))[0].matchAll(/<tspan class="node__title[^"]*"[^>]*>([^<]+)<\/tspan>/g)].map((found) => found[1]);
  const byItself = await linesOf(long);
  assert.ok(byItself.length > 1, "it is broken by itself");
  // the page asks how a title would be drawn at a width before anything is kept, and is told its lines and the room they take
  const shape = async (query, who = "zak") => get(`/corpus/shape?${query}`, who);
  const narrow = await (await shape(`id=p${long}&w=12`)).json();
  assert.deepEqual(Object.keys(narrow), ["w", "longest", "hw", "up", "down", "drawn"]);
  assert.equal(narrow.w, 12);
  assert.ok(narrow.longest <= 12, "no line is longer than was asked");
  const narrowLines = [...narrow.drawn.matchAll(/<tspan class="node__title[^"]*"[^>]*>([^<]+)<\/tspan>/g)].map((found) => found[1]);
  assert.ok(narrowLines.length > byItself.length, "narrower, it takes more lines");
  assert.equal(narrowLines.join(" "), "A title long enough to be broken over several lines of the map", "and loses no word of itself");
  const wide = await (await shape(`id=p${long}&w=60`)).json();
  assert.ok(wide.hw > narrow.hw && wide.down < narrow.down, "wider, it is broader and less tall");
  // a step is the next width at which its lines come out differently, either way; and 0 is as it would be by itself
  const stepped = await (await shape(`id=p${long}&w=12&step=1`)).json();
  assert.ok(stepped.w > 12 && stepped.drawn !== narrow.drawn);
  assert.ok((await (await shape(`id=p${long}&w=12&step=-1`)).json()).w < 12);
  assert.equal((await (await shape(`id=p${long}&w=0`)).json()).w, 0);
  // asking keeps nothing; it is for those who edit, of a title that is there, at a width that is a number
  assert.equal(posts.byId(long).corpus_w, null);
  assert.equal((await shape(`id=p${long}&w=12`, "mira")).status, 403);
  for (const query of [`id=p${long}`, `id=p${long}&w=x`, `id=p${long}&w=1e2`, "id=p999999&w=12", `id=u${people.mira.id}&w=12`, `id=p${unseen}&w=12`])
    assert.equal((await shape(query)).status, 400, query);
  assert.equal((await (await shape(`id=p${long}&w=1`)).json()).w, 4, "no narrower than a short word");
  assert.equal((await (await shape(`id=p${long}&w=999`)).json()).w, 60, "and no wider than a line of the page");

  // shapes are saved with places, and a title is drawn as it was shaped from then on, for everyone
  for (const shapes of ["p1", `p${long}:x`, `p${long}:12;`, `u${people.mira.id}:12`, `p${long}:1234`])
    assert.equal((await post("/corpus/arrange", "zak", { places: "", shapes })).status, 400, shapes);
  // (what cannot be read keeps nothing, of either)
  assert.equal((await post("/corpus/arrange", "zak", { places: `p${long}:50,50`, shapes: "nonsense" })).status, 400);
  assert.deepEqual([posts.byId(long).corpus_x, posts.byId(long).corpus_w], [null, null]);
  assert.equal((await post("/corpus/arrange", "mira", { shapes: `p${long}:12` })).status, 403);
  assert.equal(sentTo(await post("/corpus/arrange", "zak", { places: `p${long}:-250,-90`, shapes: `p${long}:12 p${unseen}:9 p999999:9` })), "/corpus?edit=1&saved=1");
  assert.deepEqual([posts.byId(long).corpus_x, posts.byId(long).corpus_y, posts.byId(long).corpus_w], [-250, -90, 12]);
  assert.equal(posts.byId(unseen).corpus_w, null);
  assert.deepEqual(await linesOf(long), narrowLines);
  assert.match(await read("/corpus?arrange=1", "zak"), new RegExp(`data-id="p${long}"[^>]*data-wrap="12"`));
  // a place saved without a shape leaves the shape, and a shape of 0 lets the title go back to how it is broken by itself
  sentTo(await post("/corpus/arrange", "zak", { places: `p${long}:-260,-90` }));
  assert.equal(posts.byId(long).corpus_w, 12);
  sentTo(await post("/corpus/arrange", "zak", { places: "", shapes: `p${long}:0` }));
  assert.equal(posts.byId(long).corpus_w, null);
  assert.deepEqual(await linesOf(long), byItself);
  sentTo(await post("/corpus/arrange", "zak", { shapes: `p${long}:20` }));

  // begun again, every title goes back to where it would stand by itself, and to its own shape
  assert.equal(sentTo(await post("/corpus/arrange", "zak", { reset: "1" })), "/corpus?edit=1");
  assert.deepEqual([posts.byId(work).corpus_x, posts.byId(work).corpus_y], [null, null]);
  assert.deepEqual([posts.byId(long).corpus_x, posts.byId(long).corpus_w], [null, null]);
  now = await placesFor();
  assert.notDeepEqual(now(work), [-4000, 4000], "it is found a place again, about the essay");
  assert.ok(Math.hypot(...now(work)) < 1500);

  for (const id of [work, written, unseen, later, long]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("in Editor Mode a work is changed from its panel where it stands, the works that are not published are drawn, and the claims are typed over", async () => {
  const work = await addWork({ title: "Changed from its panel", creator: "Mary Ann Evans", medium: "Essay", link: "https://example.org/panel", body: "What was *noted* first.", text: "Its own text, kept whole." });
  const bare = await addWork({ title: "With nothing noted of it", creator: "Someone", medium: "Poem" });
  const held = await addWork({ title: "Held back from the map", creator: "Nobody Yet" });
  sentTo(await post(`/p/${held}/published`, "zak", [["published", "0"]]));
  const written = await publish({ title: "Not a work at all", body: "Written here." });
  const drawn = (page, id) => page.match(new RegExp(`<a\\s+class="node [^"]*"\\s+href="/p/${id}"[\\s\\S]*?</a>`))?.[0];

  // as everyone reads it, a title that is chosen says what it is in a panel, with the way to read it (the script's); what the page
  // keeps for that panel is the work's notes, under the word Notes, and only where it has any. The title says so too, after its type
  const reading = await read("/corpus", "mira");
  assert.match(
    reading,
    new RegExp(`<template data-graph-note="p${work}">\\s*<details class="fold annotation">\\s*<summary>Notes</summary>\\s*<div class="prose annotation__text">[\\s\\S]*?What was <em>noted</em> first\\.[\\s\\S]*?</div>\\s*</details>\\s*</template>`)
  );
  assert.match(drawn(reading, work), /<tspan class="node__extent"[^>]*>Essay<\/tspan><tspan class="node__fold"[^>]*>Notes ▾<\/tspan>/);
  assert.doesNotMatch(reading, new RegExp(`data-graph-note="p${bare}"`));
  assert.doesNotMatch(drawn(reading, bare), /node__fold|Notes/);
  assert.doesNotMatch(reading, /data-graph-edit|data-node-form|\/corpus\/node|Held back from the map|Annotation|is-draft/);
  assert.match(await read("/static/corpus.js", "mira"), /"Read piece"/);

  // in Editor Mode the panel of a work is a form: its title, its type, whether it is published, and its notes as they were typed
  const editing = await read("/corpus?edit=1", "zak");
  const panel = (page, id) => page.match(new RegExp(`<template data-graph-edit="p${id}">([\\s\\S]*?)</template>`))?.[1];
  const form = panel(editing, work);
  assert.match(form, /^<form class="graph__edit" method="post" action="\/corpus\/node" data-node-form>/);
  assert.match(form, new RegExp(`<input type="hidden" name="id" value="${work}" />`));
  assert.deepEqual([...form.matchAll(/<label[^>]*>(?:<input[^>]*> <span>)?([^<]+)</g)].map((found) => found[1]), ["Title", "Type", "Published", "Notes"]);
  assert.match(form, /<input id="node-title-\d+" name="title" value="Changed from its panel" maxlength="200" autocomplete="off" required \/>/);
  assert.match(form, /<select id="node-type-\d+" name="medium">\s*<option value=""\s*>None<\/option>[\s\S]*?<option value="Essay" selected>Essay<\/option>/);
  assert.match(form, /<input type="hidden" name="published" value="0" \/>\s*<label class="check graph__edit-check"><input type="checkbox" name="published" value="1" checked \/> <span>Published<\/span><\/label>/);
  assert.match(form, /<textarea id="node-notes-\d+" name="body" rows="4" maxlength="20000">What was \*noted\* first\.<\/textarea>/);
  assert.match(form, new RegExp(`<a href="/p/${work}/edit"[^>]*>More</a>\\s*<button class="link link--quiet" type="button" data-node-close hidden>Close</button>\\s*<button class="button button--small" type="submit">Save</button>`));
  assert.doesNotMatch(editing, /data-graph-note=/, "the panel is the form, and not the notes folded");
  assert.equal(panel(editing, written), undefined, "a piece written here has no such panel: it is not drawn");
  // a work that is not published is drawn there, faintly, with its box unticked; nobody else is shown it
  assert.match(drawn(editing, held), /^<a\s+class="node node--work[^"]* is-draft"/);
  assert.doesNotMatch(drawn(editing, work), /is-draft/);
  assert.match(panel(editing, held), /<input type="checkbox" name="published" value="1"\s*\/>/);
  assert.equal(drawn(await read("/corpus", "zak"), held), undefined, "not even an admin, outside Editor Mode");

  // it is the admins' to save, of a work that is there, with a title
  const before = posts.byId(work);
  const said = { id: String(work), title: "Changed where it stands", medium: "Paper", body: "Noted **again**." };
  const ticked = (fields, on) => [...Object.entries(fields), ["published", "0"], ...(on ? [["published", "1"]] : [])];
  assert.equal((await post("/corpus/node", "mira", ticked(said, true))).status, 403);
  await publishing("mira", async () => assert.equal((await post("/corpus/node", "mira", ticked(said, true))).status, 403));
  assert.equal((await post("/corpus/node", "zak", ticked(said, true), { csrf: false })).status, 403);
  assert.equal((await post("/corpus/node", "zak", ticked({ ...said, id: String(written) }, true))).status, 404);
  assert.equal((await post("/corpus/node", "zak", ticked({ ...said, id: "999999" }, true))).status, 404);
  assert.equal((await post("/corpus/node", "zak", ticked({ ...said, title: " " }, true))).status, 422);
  assert.deepEqual(posts.byId(work), before, "nothing was kept of any of those");
  assert.deepEqual(posts.byId(written).title, "Not a work at all");

  // saved without the script, it comes back to Editor Mode; what the panel does not ask stays as it is kept
  assert.equal(sentTo(await post("/corpus/node", "zak", ticked(said, true))), "/corpus?edit=1");
  let now = posts.byId(work);
  assert.deepEqual([now.title, now.medium, now.body, now.status], ["Changed where it stands", "Paper", "Noted **again**.", "published"]);
  const untouched = ({ title: _title, medium: _medium, body: _body, updated_at: _at, revised_at: _revised, version: _version, ...rest }) => rest;
  assert.deepEqual(untouched(now), untouched(before), "its author, its links, its text, its place and everything else are as they were");
  assert.deepEqual([now.creator, now.link, now.work_text], ["Mary Ann Evans", "https://example.org/panel", "Its own text, kept whole."]);

  // as the script sends it, the answer is the work as it now is: what its title says of it, and its panel again
  const quietly = (fields) =>
    fetch(base + "/corpus/node", {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
      body: new URLSearchParams([["_csrf", people.zak.csrf], ...fields]),
    });
  const answered = await quietly(ticked({ ...said, title: "Untyped and held back", medium: "", body: "" }, false));
  assert.equal(answered.status, 200);
  const answer = await answered.json();
  assert.deepEqual(Object.keys(answer), ["name", "by", "detail", "draft", "wrap", "form"]);
  assert.deepEqual([answer.name, answer.draft, answer.wrap], ["Untyped and held back", true, 0]);
  assert.match(answer.form, /^<form class="graph__edit"[\s\S]*name="title" value="Untyped and held back"[\s\S]*<option value="" selected>None<\/option>[\s\S]*name="published" value="1"\s*\/>/);
  now = posts.byId(work);
  assert.deepEqual([now.title, now.medium, now.body, now.status, now.creator, now.link], ["Untyped and held back", null, "", "draft", "Mary Ann Evans", "https://example.org/panel"]);
  const refused = await quietly(ticked({ ...said, title: "" }, true));
  assert.equal(refused.status, 422);
  assert.ok((await refused.json()).error);
  // taken off the corpus from its panel, it is no longer on the one everyone reads; and the script can ask how it is now drawn
  assert.equal(drawn(await read("/corpus", "mira"), work), undefined);
  const shape = await get(`/corpus/shape?id=p${work}&w=0`, "zak");
  assert.equal(shape.status, 200);
  assert.match((await shape.json()).drawn.replace(/<[^>]+>/g, " "), /Untyped\s+and\s+held\s+back/);
  // with no type said, a work is drawn as its title and nothing under it; it is on the corpus all the same once it is published
  sentTo(await post("/corpus/node", "zak", ticked({ ...said, title: "Untyped, and on the map", medium: "", body: "" }, true)));
  const plain = drawn(await read("/corpus", "mira"), work);
  assert.match(plain, /<tspan class="node__title"[^>]*>[^<]+<\/tspan>(?:<tspan class="node__title"[^>]*>[^<]+<\/tspan>)*<\/text>/);
  assert.doesNotMatch(plain, /node__extent|node__fold/);
  // where it has notes and no type, the word that says so stands under the title by itself
  sentTo(await post("/corpus/node", "zak", ticked({ ...said, title: "Untyped, and on the map", medium: "", body: "Noted." }, true)));
  assert.match(drawn(await read("/corpus", "mira"), work), /<tspan class="node__fold" x="0"[^>]*>Notes ▾<\/tspan><\/text>/);

  // the claims: in Editor Mode the bullets of the Claims piece's text are typed over where they stand
  const was = posts.pinned()?.id ?? null;
  const claimed = await publish({ title: "What is claimed here", body: "An opening line.\n\n- One thing\n- Another\n\nBetween the two.\n\n* A last thing\n\nThe end." });
  posts.pin(claimed);
  const claims = (page) => page.match(/<section class="corpus__section corpus__section--claims" id="claims"[^>]*>([\s\S]*?)<\/section>/)[1];
  const typing = claims(await read("/corpus?edit=1", "zak"));
  assert.match(typing, new RegExp(`<form class="claims__form" id="p${claimed}" method="post" action="/corpus/claims" data-claims-form>`));
  assert.deepEqual([...typing.matchAll(/<textarea id="claims-\d+" name="claims"[^>]*data-claims>([^<]*)<\/textarea>/g)].map((found) => found[1]), ["- One thing\n- Another", "* A last thing"]);
  assert.match(typing, new RegExp(`<button class="button button--small" type="submit">Save claims</button>\\s*<a href="/p/${claimed}">Read the full text</a>`));
  const base0 = typing.match(/<input type="hidden" name="base" value="([^"]*)" \/>/)[1];
  assert.equal(base0, posts.byId(claimed).updated_at);
  // everyone else reads them as a list, and has nothing to type them in
  const listed = claims(await read("/corpus", "mira"));
  assert.match(listed, /<ul class="claims">\s*<li>One thing<\/li>\s*<li>Another<\/li>\s*<li>A last thing<\/li>\s*<\/ul>/);
  assert.doesNotMatch(listed, /<form|<textarea|claims__form/);

  const typed = (first, last, at = posts.byId(claimed).updated_at) => [["base", at], ["claims", first], ["claims", last]];
  assert.equal((await post("/corpus/claims", "mira", typed("- Mine", "- Now"))).status, 403);
  await publishing("mira", async () => assert.equal((await post("/corpus/claims", "mira", typed("- Mine", "- Now"))).status, 403));
  assert.equal((await post("/corpus/claims", "zak", typed("- Mine", "- Now"), { csrf: false })).status, 403);
  // what was typed against a text that has changed since is not laid over it
  assert.equal((await post("/corpus/claims", "zak", typed("- Late", "- Late", "2001-01-01T00:00:00.000Z"))).status, 409);
  assert.equal((await post("/corpus/claims", "zak", [["base", posts.byId(claimed).updated_at], ["claims", "- Only one of the two"]])).status, 409);
  assert.equal(posts.byId(claimed).body, "An opening line.\n\n- One thing\n- Another\n\nBetween the two.\n\n* A last thing\n\nThe end.");
  // saved, those lines of the text are changed and no others; a line with no dash before it is given one
  const versions = revisions.list(claimed).length;
  assert.equal(sentTo(await post("/corpus/claims", "zak", typed("- One thing, *reworded*\r\n  - and one under it\r\nA third, typed bare", "* A last thing"))), "/corpus?edit=1#claims");
  assert.equal(
    posts.byId(claimed).body,
    "An opening line.\n\n- One thing, *reworded*\n  - and one under it\n- A third, typed bare\n\nBetween the two.\n\n* A last thing\n\nThe end."
  );
  assert.equal(revisions.list(claimed).length, versions + 1, "it is a wording of the piece as any other is, and is kept as one");
  assert.match(
    claims(await read("/corpus", "mira")),
    /<ul class="claims">\s*<li>One thing, reworded<ul class="claims__under">\s*<li>and one under it<\/li>\s*<\/ul><\/li>\s*<li>A third, typed bare<\/li>\s*<li>A last thing<\/li>\s*<\/ul>/
  );
  // saved again as it stands, nothing is changed and no wording is kept
  const kept = posts.byId(claimed);
  sentTo(await post("/corpus/claims", "zak", typed("- One thing, *reworded*\n  - and one under it\n- A third, typed bare", "* A last thing")));
  assert.deepEqual(posts.byId(claimed), kept);
  // a run that is emptied is taken out of the text, and the rest of the text stays
  sentTo(await post("/corpus/claims", "zak", typed("- One thing, *reworded*", "")));
  assert.equal(posts.byId(claimed).body, "An opening line.\n\n- One thing, *reworded*\n\nBetween the two.\n\nThe end.");
  // the piece's own page and form have no box of claims: they are edited in its text
  for (const path of [`/p/${claimed}`, `/p/${claimed}/edit`]) assert.doesNotMatch(await read(path, "zak"), /name="annotation"|<summary>Claims<\/summary>|post__claims/, path);

  // a text with no bullets has no claims to list; what was once kept as its claims, in a box of their own, stands in for them
  // until they are saved into the text, and is still kept after
  sentTo(await revise(claimed, { title: "What is claimed here", body: "No bullets in it at all." }));
  assert.match(claims(await read("/corpus", "mira")), /<ul class="claims">\s*<\/ul>/);
  posts.curate(claimed, { annotation: "The first, as it was kept\n- The second" });
  assert.match(claims(await read("/corpus", "mira")), /<ul class="claims">\s*<li>The first, as it was kept<\/li>\s*<li>The second<\/li>\s*<\/ul>/);
  const borrowed = claims(await read("/corpus?edit=1", "zak"));
  assert.match(borrowed, /data-claims>- The first, as it was kept\n- The second<\/textarea>/);
  assert.match(borrowed, /Saving puts them into its text/);
  sentTo(await post("/corpus/claims", "zak", [["base", posts.byId(claimed).updated_at], ["claims", "- The first, as it was kept\n- The second"]]));
  assert.equal(posts.byId(claimed).body, "No bullets in it at all.\n\n- The first, as it was kept\n- The second\n");
  assert.equal(posts.byId(claimed).annotation, "The first, as it was kept\n- The second", "what was kept is not taken away");
  assert.doesNotMatch(claims(await read("/corpus?edit=1", "zak")), /Saving puts them into its text/);

  // while the Claims piece is not published nobody is shown its claims but the admins in Editor Mode, who are told why;
  // and with none pinned there is nothing to type over
  sentTo(await post(`/p/${claimed}/published`, "zak", [["published", "0"]]));
  assert.doesNotMatch(await read("/corpus", "mira"), /id="claims"/);
  assert.doesNotMatch(await read("/corpus", "zak"), /id="claims"/);
  assert.match(claims(await read("/corpus?edit=1", "zak")), /The Claims piece is not published, so nobody else is shown these yet\./);
  posts.pin(null);
  assert.equal((await post("/corpus/claims", "zak", [["base", ""], ["claims", "- Nothing to hold it"]])).status, 404);
  assert.match(claims(await read("/corpus?edit=1", "zak")), /No piece is pinned as the Claims yet/);

  if (was) posts.pin(was);
  for (const id of [work, bare, held, written, claimed]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a piece written here is of the apocrypha until it is moved to the foundations, which is one way, asked about where it leaves anything behind, and loses nothing that is kept", async () => {
  // the form a piece is written with asks which category it is of, of those who edit: a Foundation, or of the Apocrypha, which
  // a new piece is. Said to be a Foundation before it is begun, it is a work to be added to them, and the page's script goes to
  // the form for that; and so does the form itself, sent without the script
  const blank = await read("/write", "zak");
  assert.match(
    blank,
    /<label for="layer">Category<\/label>\s*<select id="layer" name="layer" data-leads="\/submit">\s*<option value="foundations"\s*>Foundation<\/option>\s*<option value="apocrypha" selected>Apocrypha<\/option>\s*<\/select>/
  );
  assert.doesNotMatch(blank, />Layer</);
  // which takes the title that was typed with it, and nothing else
  assert.match(await read("/submit?title=Typed%20before%20the%20layer%20was%20chosen", "zak"), /<input id="title" name="title" value="Typed before the layer was chosen" maxlength="200"/);
  assert.match(await read("/submit?title=%3Cb%3E%22quoted%22", "zak"), /<input id="title" name="title" value="&lt;b&gt;&quot;quoted&quot;" maxlength="200"/);
  assert.match(await read(`/submit?title=${"x".repeat(900)}`, "zak"), new RegExp(`<input id="title" name="title" value="x{200}" maxlength="200"`), "and no more of it than a title may be");
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM posts").get().n;
  const rowIn = (page, id) => page.match(new RegExp(`<tr data-id="${id}"[^>]*>[\\s\\S]*?</tr>`))[0];
  const before = count();
  assert.equal(sentTo(await post("/write", "zak", { status: "published", title: "Begun as a Foundation", body: "Typed first.", layer: "foundations" })), "/submit?title=Begun%20as%20a%20Foundation");
  assert.equal(sentTo(await post("/write", "zak", { status: "published", title: "", body: "", layer: "foundations" })), "/submit");
  assert.equal(count(), before, "nothing is kept of a piece that was never one");

  const piece = await publish({ title: "A large piece that joins the foundations", body: "Written here, and stood among what it descends from.", hand: "b" });
  const other = await publish({ title: "A piece that stays where it is", body: "Of the apocrypha." });
  const work = await addWork({ title: "A work is always of the foundations" });
  assert.deepEqual([piece, other, work].map((id) => posts.byId(id).layer), ["apocrypha", "apocrypha", "foundations"]);

  const tableOf = async (id) => {
    const list = await read("/", "zak");
    return [...list.matchAll(/<table class="members ledger ledger--(\w+)">[\s\S]*?<\/table>/g)].find((found) => found[0].includes(`<tr data-id="${id}"`))?.[1];
  };
  /* the sections of the corpus a title is in: drawn among the foundations, or listed among the apocrypha */
  const sectionsOf = async (id) =>
    [...(await read("/corpus", "mira")).matchAll(/<section class="corpus__section corpus__section--(\w+)(?: corpus__section--feed)?"[\s\S]*?<\/section>/g)]
      .filter((found) => found[0].includes(`data-id="p${id}"`) || found[0].includes(`<tr id="p${id}"`))
      .map((found) => found[1]);
  assert.equal(await tableOf(piece), "apocrypha");
  assert.deepEqual(await sectionsOf(piece), ["apocrypha"], "among the apocrypha, with what is written here");

  // each row of the Apocrypha has the way to move it, for those who edit: a form of its own, which says what the move would
  // leave behind so that the script can ask first. A work has none, and nor has anyone who only writes
  let list = await read("/", "zak");
  assert.match(
    rowIn(list, piece),
    new RegExp(`<form class="ledger__moves" method="post" action="/p/${piece}/move" data-move data-name="A large piece that joins the foundations" data-leaves="its text and its superscript">[\\s\\S]*?<button class="link" type="submit" title="[^"]*It cannot be moved back\\.">Move to Foundations</button>\\s*</form>\\s*<a class="link" href="/p/${piece}/edit">Edit</a>`)
  );
  assert.match(rowIn(list, other), /data-leaves="its text">/);
  assert.doesNotMatch(rowIn(list, work), /Move to Foundations|\/move"/);
  await publishing("mira", async () => {
    const mine = await publish({ title: "A writer's own piece", body: "Theirs." }, "mira");
    assert.doesNotMatch(await read("/", "mira"), /Move to Foundations|\/move"/);
    assert.equal((await post(`/p/${mine}/move`, "mira", { sure: "1" })).status, 403);
    assert.equal((await get(`/p/${mine}/move`, "mira")).status, 403);
    assert.equal(posts.byId(mine).kind, "writing");
    sentTo(await post(`/p/${mine}/delete`, "zak"));
  });
  assert.equal((await post(`/p/${piece}/move`, "mira", { sure: "1" })).status, 403);
  assert.equal((await post(`/p/${piece}/move`, "zak", { sure: "1" }, { csrf: false })).status, 403);
  assert.match(await read("/static/scribe.js", "zak"), /data-move/);

  // only a piece of the Apocrypha is moved: not a work, not a commentary, not the Claims, and not what is not there
  const answer = sentTo(await post("/write", "zak", { status: "published", on: String(other), body: "An answer to it." }));
  const commentary = Number(answer.match(/(\d+)$/)[1]);
  const pinnedBefore = posts.pinned()?.id ?? null;
  posts.pin(other);
  for (const id of [work, commentary, other]) {
    assert.equal((await post(`/p/${id}/move`, "zak", { sure: "1" })).status, 422, String(id));
    assert.equal((await get(`/p/${id}/move`, "zak")).status, 422, String(id));
  }
  assert.doesNotMatch(rowIn(await read("/", "zak"), other), /Move to Foundations/, "the Claims are not offered it");
  // (nor from its form: what was typed is not lost by asking)
  const refused = await revise(other, { title: "A piece that stays where it is", body: "Of the apocrypha, still.", layer: "foundations" });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /The Claims piece stays where it is[\s\S]*Of the apocrypha, still\./);
  assert.deepEqual([posts.byId(other).kind, posts.byId(other).layer, posts.byId(other).body], ["writing", "apocrypha", "Of the apocrypha."]);
  posts.pin(pinnedBefore);
  assert.equal((await post("/p/999999/move", "zak", { sure: "1" })).status, 404);

  // a piece with a text or a superscript is asked about first. Without the script that is a page, which says what is left
  // behind and that there is no way back; nothing is moved by asking
  const was = posts.byId(piece);
  const asked = await post(`/p/${piece}/move`, "zak");
  assert.equal(asked.status, 200);
  const asking = await asked.text();
  assert.match(asking, /<h1 class="page-title page-title--form">Move to Foundations<\/h1>/);
  assert.match(asking, new RegExp(`<form class="form" method="post" action="/p/${piece}/move">[\\s\\S]*?<input type="hidden" name="sure" value="1" />`));
  assert.match(asking, /Moving <strong>A large piece that joins the foundations<\/strong> to the Foundations discards its text and its superscript: Foundations hold a PDF or a link, not text\.[\s\S]*It cannot be moved back to Apocrypha\./);
  assert.match(asking, /<button class="button button--small" type="submit">Move to Foundations<\/button>\s*<a class="compose__cancel" href="\/">Cancel<\/a>/);
  assert.match(await read(`/p/${piece}/move`, "zak"), /discards its text and its superscript/);
  assert.deepEqual(posts.byId(piece), was);

  // moved, it is a Foundation: a work, at the end of their table, with nothing yet said of whose it is, what type of thing, its
  // notes or where it is found
  const last = Math.max(...db.prepare("SELECT position FROM posts").all().map((each) => each.position));
  assert.equal(sentTo(await post(`/p/${piece}/move`, "zak", { sure: "1" })), "/");
  let now = posts.byId(piece);
  assert.deepEqual([now.kind, now.layer, now.position], ["work", "foundations", last + 1]);
  assert.deepEqual([now.creator, now.medium, now.link, now.more_links, now.body, now.work_text], [null, null, null, null, "", null]);
  assert.ok(now.moved_at);
  // nothing that was kept of it is lost: its text is put by, whole, and its superscript stays where it was kept; neither is shown
  assert.equal(now.text_before, "Written here, and stood among what it descends from.");
  assert.equal(now.hand, "b");
  assert.deepEqual([now.title, now.status, now.stage, now.author_id, now.created_at, now.published_at], [was.title, was.status, was.stage, was.author_id, was.created_at, was.published_at]);
  assert.ok(revisions.list(piece).some((version) => version.body === "Written here, and stood among what it descends from."), "and every wording it had is still kept");
  list = await read("/", "zak");
  assert.equal(await tableOf(piece), "foundations");
  const foundations = list.match(/<table class="members ledger ledger--foundations">[\s\S]*?<\/table>/)[0];
  assert.equal([...foundations.matchAll(/<tr data-id="(\d+)"/g)].at(-1)[1], String(piece), "the last of them");
  // with no author or type it says so, softly, and is on the corpus all the same, as its title and nothing more
  assert.match(rowIn(list, piece), /<span class="ledger__warn" title="[^"]*">No author or type<\/span>/);
  assert.doesNotMatch(rowIn(list, piece), /Move to Foundations|class="hand"/, "there is no way back, and no superscript");
  assert.equal(await tableOf(other), "apocrypha");
  assert.deepEqual(await sectionsOf(piece), ["foundations"], "among the foundations, with the works");
  const corpus = await read("/corpus", "mira");
  const drawn = corpus.match(new RegExp(`<a\\s+class="node [^"]*"\\s+href="/p/${piece}"[\\s\\S]*?</a>`))[0];
  assert.match(drawn, /class="node node--work[^"]* node--found node--found-\d/);
  assert.doesNotMatch(drawn, /node__extent|node__fold|class="hand"|<sup/);
  assert.doesNotMatch(corpus, /stood among what it descends from/);
  // its page is a work's, and its form the one a work is changed with, which begins blank but for the title
  const page = await read(`/p/${piece}`, "mira");
  assert.match(page, /post__title--work/);
  assert.doesNotMatch(page, /stood among what it descends from|class="hand"/);
  const form = await read(`/p/${piece}/edit`, "zak");
  assert.match(form, /class="form compose compose--work"[\s\S]*?data-editor="w\d+"/);
  assert.match(form, /<input id="title" name="title" value="A large piece that joins the foundations"/);
  assert.match(form, /<input id="creator" name="creator" value=""/);
  assert.doesNotMatch(form, /stood among what it descends from|name="layer"/);
  // it is not moved again, nor back: a work stays where works are, whatever is sent with it
  assert.equal((await post(`/p/${piece}/move`, "zak", { sure: "1" })).status, 422);
  sentTo(await post(`/p/${piece}/edit`, "zak", { title: "A large piece that joins the foundations", layer: "apocrypha" }));
  assert.deepEqual([posts.byId(piece).kind, posts.byId(piece).layer], ["work", "foundations"]);
  // what is said of it afterwards does not touch what was put by
  sentTo(await post(`/p/${piece}/edit`, "zak", { title: "A large piece that joins the foundations", creator: "Its Author", medium: "Essay", body: "Notes on it." }));
  now = posts.byId(piece);
  assert.deepEqual([now.creator, now.medium, now.body, now.text_before, now.hand], ["Its Author", "Essay", "Notes on it.", "Written here, and stood among what it descends from.", "b"]);
  assert.doesNotMatch(rowIn(await read("/", "zak"), piece), /ledger__warn/);

  // a piece with nothing to leave behind is moved without being asked about
  const empty = await publish({ title: "Only a title so far", body: "x", status: "draft" });
  db.prepare("UPDATE posts SET body = '' WHERE id = ?").run(empty);
  assert.match(rowIn(await read("/", "zak"), empty), /data-leaves="">/);
  assert.equal(sentTo(await post(`/p/${empty}/move`, "zak")), "/");
  assert.deepEqual([posts.byId(empty).kind, posts.byId(empty).layer, posts.byId(empty).status, posts.byId(empty).text_before], ["work", "foundations", "draft", ""]);
  // (asked for by its address, it is asked about all the same, and told nothing is left behind)
  const quiet = await publish({ title: "Another with only a title", body: "x", status: "draft" });
  db.prepare("UPDATE posts SET body = '' WHERE id = ?").run(quiet);
  assert.match(await read(`/p/${quiet}/move`, "zak"), /discards nothing/);

  // from the form a piece is changed with: saying it is a Foundation saves what was typed as it stands, then asks about the
  // move, and goes on to the form the work is changed with; cancelled, it is the piece it was, with what was typed
  const editing = await read(`/p/${other}/edit`, "zak");
  assert.match(editing, /<label for="layer">Category<\/label>\s*<select id="layer" name="layer"\s*>\s*<option value="foundations"\s*>Foundation<\/option>\s*<option value="apocrypha" selected>Apocrypha<\/option>/);
  assert.equal(sentTo(await revise(other, { title: "A piece that stays where it is", body: "Reworded before the move.", layer: "foundations" })), `/p/${other}/move?to=edit`);
  assert.deepEqual([posts.byId(other).kind, posts.byId(other).layer, posts.byId(other).body], ["writing", "apocrypha", "Reworded before the move."]);
  const from = await read(`/p/${other}/move?to=edit`, "zak");
  assert.match(from, new RegExp(`<input type="hidden" name="to" value="edit" />[\\s\\S]*discards its text:[\\s\\S]*<a class="compose__cancel" href="/p/${other}/edit">Cancel</a>`));
  // a form that says nothing of the category leaves it, and so does a word that is not one
  sentTo(await revise(other, { title: "A piece that stays where it is", body: "Reworded." }));
  sentTo(await revise(other, { title: "A piece that stays where it is", body: "Reworded.", layer: "nonsense" }));
  sentTo(await revise(other, { title: "A piece that stays where it is", body: "Reworded.", layer: "apocrypha" }));
  assert.deepEqual([posts.byId(other).kind, posts.byId(other).layer], ["writing", "apocrypha"]);
  assert.equal(sentTo(await post(`/p/${other}/move`, "zak", { sure: "1", to: "edit" })), `/p/${other}/edit`);
  assert.deepEqual([posts.byId(other).kind, posts.byId(other).text_before], ["work", "Reworded."]);
  assert.equal(posts.byId(commentary).parent_id, other, "what answered it still does");

  // a piece that had joined the foundations as it was, before there was any moving, is still drawn among them as a piece, and
  // may still be said to be of the apocrypha again; changing the category by itself clears nothing else that is kept
  const old = await publish({ title: "Joined as it was, before", body: "Still a piece, with its text.", hand: "c" });
  posts.curate(old, { layer: "foundations" });
  assert.equal(await tableOf(old), "foundations");
  assert.match(await read("/corpus", "mira"), new RegExp(`class="node node--article[^"]* node--found node--found-\\d[^"]*"\\s+href="/p/${old}"`));
  assert.match(await read(`/p/${old}/edit`, "zak"), /<option value="foundations" selected>Foundation<\/option>/);
  const kept = posts.byId(old);
  sentTo(await revise(old, { title: "Joined as it was, before", body: "Still a piece, with its text.", hand: "c", layer: "apocrypha" }));
  const back = posts.byId(old);
  assert.deepEqual([back.layer, back.kind, back.body, back.hand, back.status, back.position], ["apocrypha", "writing", kept.body, "c", kept.status, kept.position]);
  assert.equal(await tableOf(old), "apocrypha");

  for (const id of [commentary, piece, other, work, empty, quiet, old]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

/* ---------------------------------------------------------------- the canon */

const CANON_TAG = /<a class="tag tag--canon" href="\/canon">Canon<\/a>/;

test("what the main admin publishes is the canon, which has a page of its own", async () => {
  const article = await publish({ title: "A text of the canon", body: "Set down by the main admin." });
  const short = await publish({ body: "A short remark that is canon all the same." });
  const draft = await publish({ title: "Not canon until it is published", body: "Waiting.", status: "draft" });
  const answer = await publishing("mira", () =>
    publish({ on: String(article), title: "An answer from outside the canon", body: "By Mira." }, "mira")
  );
  const gloss = await publish({ on: String(answer), title: "The canon answers back", body: "By the main admin." });

  assert.equal(users.main().id, people.zak.id, "the first admin is the main one until another is named");
  assert.equal(sentTo(await get("/canon")), "/login?next=%2Fcanon");

  // the page: for every member, with everything the main admin published and nothing else
  const response = await get("/canon", "mira");
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(page, /<a href="\/corpus" aria-current="true">Corpus<\/a>/, "it stands under the corpus in the menu");
  assert.match(page, /<a href="\/m\/zak">Zak Hurst<\/a>/);
  for (const id of [article, short, gloss]) assert.match(page, new RegExp(`href="/p/${id}"`));
  assert.doesNotMatch(page, new RegExp(`href="/p/${draft}"`), "a draft is not in the canon");
  assert.doesNotMatch(page, /Not canon until it is published/);
  assert.doesNotMatch(page, new RegExp(`href="/p/${answer}"`), "nor is what someone else wrote");
  assert.match(page, />Articles<[\s\S]*>Commentaries<[\s\S]*>Short posts</);
  assert.ok(page.indexOf(`href="/p/${article}"`) < page.indexOf(`href="/p/${gloss}"`), "articles come before commentaries");

  // a piece of the canon says so under its title
  assert.match(await read(`/p/${article}`, "mira"), CANON_TAG);
  assert.match(await read(`/p/${gloss}`, "mira"), CANON_TAG);
  assert.doesNotMatch(await read(`/p/${answer}`, "mira"), /tag--canon/);
  assert.doesNotMatch(await read(`/p/${draft}`, "zak"), /tag--canon/);

  // what the main admin puts here for someone else, with a letter after its title to say so, is not the main admin's own
  const theirs = await publish({ title: "Put here for another", body: "By Bryce.", hand: "b" });
  // (the letter is for those who edit: nobody else is shown it)
  const lettered = await read(`/p/${theirs}`, "mira");
  assert.match(lettered, /<h1 class="post__title post__title--text">Put here for another<\/h1>/);
  assert.doesNotMatch(lettered, /class="hand"/);
  assert.match(await read(`/p/${theirs}`, "zak"), /<h1 class="post__title post__title--text">Put here for another<sup class="hand">b<\/sup><\/h1>/);
  assert.doesNotMatch(lettered, /tag--canon|Zak Hurst/);
  assert.doesNotMatch(await read("/canon", "mira"), /Put here for another/);
  assert.doesNotMatch(await read("/m/zak", "mira"), /Put here for another/);
  assert.match(await read("/m/zak", "mira"), /A text of the canon/);

  // on the corpus the canon is not set apart: what is written here is one list, whoever wrote it
  const graph = await read("/corpus", "tomas");
  for (const id of [article, short, gloss, answer]) assert.match(graph, new RegExp(`<tr id="p${id}" class="">\\s*<td class="ledger__title">\\s*<strong\\s*><a href="/p/${id}"`));
  assert.doesNotMatch(graph, /node--canon|node__halo|In the canon|an article by|tag--canon/);
  // nor where it is drawn, around a piece
  const about = await read(`/corpus?around=p${article}`, "tomas");
  for (const [kind, id] of [["article", article], ["commentary", answer]]) assert.match(about, new RegExp(`class="node node--${kind} node--leaf[^"]*"\\s+href="/p/${id}"`));
  assert.match(about, new RegExp(`aria-label="A text of the canon — an article[ ·"]`));
  assert.doesNotMatch(about, /node--canon|node__halo|In the canon|an article by/);
  // where the members are drawn, around a piece, the main admin is said to be that
  assert.match(await read(`/corpus?around=p${article}&show=people`, "tomas"), /aria-label="Zak Hurst · Main admin, whose writing is the canon/);

  // a member's own page says who they are and what they wrote, and nothing of what they are here: not even of the main admin
  assert.doesNotMatch(await read("/m/zak", "mira"), /Main admin/);
  assert.doesNotMatch(await read("/m/mira", "zak"), /Main admin/);
});

test("there is one main admin, who alone can hand the canon on, and only to another admin", async () => {
  const id = users.create({
    username: "ines",
    name: "Inés Marchetti",
    role: "admin",
    passwordHash: await auth.hashPassword("ines-password"),
  });
  const token = auth.createSession(id);
  people.ines = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  const hers = await publish({ title: "Written by the second admin", body: "Not canon yet." }, "ines");
  const his = await publish({ title: "Canon for the time being", body: "By the first admin." });
  const main = `/members/${people.ines.id}/main`;

  // another admin's writing is not canon, however much of an admin they are
  assert.doesNotMatch(await read(`/p/${hers}`, "mira"), /tag--canon/);
  assert.doesNotMatch(await read("/canon", "mira"), /Written by the second admin/);
  assert.equal(users.all().filter((each) => each.main).length, 1, "exactly one");

  // the handing on is not offered where the members are listed, to the main admin or to anyone: it is done on purpose, from the
  // server or by asking for it outright. The list does not say who the main admin is
  const list = await read("/invitations", "zak");
  assert.doesNotMatch(list, /Main admin|Make main admin|tag--canon|\/main"/);
  assert.doesNotMatch(await read("/invitations", "ines"), /\/main"/);

  // nobody else can do it, to anyone
  assert.equal((await post(main, "mira")).status, 403);
  assert.equal((await post(main, "ines")).status, 403);
  assert.equal((await post(`/members/${people.zak.id}/main`, "ines")).status, 403);
  assert.equal((await post(main, "zak", {}, { csrf: false })).status, 403);
  // and it goes to an admin or to no one
  assert.equal((await post(`/members/${people.mira.id}/main`, "zak")).status, 400);
  assert.equal((await post("/members/999999/main", "zak")).status, 404);
  assert.equal(users.main().id, people.zak.id);

  // another admin cannot take the place by way of the main admin's password: the page the main admin's line is changed on does not offer it
  assert.doesNotMatch(await read("/invitations", "ines"), new RegExp(`action="/members/${people.zak.id}/password"`));
  assert.doesNotMatch(await read(`/members/${people.zak.id}/edit`, "ines"), /New password|\/password"/);
  assert.match(await read(`/members/${people.mira.id}/edit`, "ines"), new RegExp(`action="/members/${people.mira.id}/password"`));
  assert.equal((await post(`/members/${people.zak.id}/password`, "ines")).status, 400);
  assert.equal((await get("/", "zak")).status, 200, "zak is still signed in");

  // handed on: the canon is now what the new main admin wrote
  assert.equal(sentTo(await post(main, "zak")), "/invitations");
  assert.equal(users.main().id, people.ines.id);
  const canon = await read("/canon", "mira");
  assert.match(canon, /Written by the second admin/);
  assert.match(canon, /<a href="\/m\/ines">Inés Marchetti<\/a>/);
  assert.doesNotMatch(canon, /Canon for the time being/);
  assert.match(await read(`/p/${hers}`, "mira"), CANON_TAG);
  assert.doesNotMatch(await read(`/p/${his}`, "mira"), /tag--canon/);
  assert.match(await read(`/corpus?around=p${hers}&show=people`, "mira"), /aria-label="Inés Marchetti · Main admin, whose writing is the canon/);
  assert.equal(users.all().filter((each) => each.main).length, 1, "still exactly one");

  // the one who handed it on cannot take it back
  assert.equal((await post(`/members/${people.zak.id}/main`, "zak")).status, 403);
  assert.equal(users.main().id, people.ines.id);

  // whoever runs the server can name the main admin from its command line: an admin, and no one else
  const name = (username) =>
    new Promise((done) => {
      const run = spawn(process.execPath, ["bin/add-user.mjs", "--main", username], {
        cwd: SERVER_ROOT,
        env: { ...process.env, DATA_DIR: scratch },
        stdio: "ignore",
      });
      run.once("exit", done);
    });
  assert.equal(await name("mira"), 1);
  assert.equal(await name("nobody"), 1);
  assert.equal(users.main().id, people.ines.id);
  assert.equal(await name("zak"), 0);
  assert.equal(users.main().id, people.zak.id);
  assert.match(await read(`/p/${his}`, "mira"), CANON_TAG);

  // if the one named is no longer an admin, the place falls to the admin who has been here longest
  users.setMain(people.mira.id);
  assert.equal(users.main().id, people.zak.id);
  users.setMain(people.zak.id);
});

/* --------------------------------------------------------------- typography */

test("quotation marks are set curled wherever a text is read, and kept as typed where it is edited", async () => {
  const body = `He called it "the slow art" and it's stuck. Type \`"this"\` to try.`;
  const id = await publish({ title: `On "slowness"`, body });

  const page = await read(`/p/${id}`, "mira");
  assert.match(page, /<title>On “slowness” · Gesserit<\/title>/);
  assert.match(page, /<h1[^>]*>On “slowness”<\/h1>/);
  assert.match(page, /e called it “the slow art” and it’s stuck\./);
  assert.match(page, /<code>&quot;this&quot;<\/code>/);
  // so is its name in the list of every piece, and on the page of what a search finds, which is cut from the text
  assert.match(await read("/", "zak"), /<a href="\/p\/\d+" title="[^"]*"\s*>On “slowness”<\/a/);
  assert.match(await read("/search?q=slow+art", "mira"), /On “slowness”[\s\S]*?e called it “the <mark class="hit">slow<\/mark> <mark class="hit">art<\/mark>” and it’s stuck\./);

  // what is stored is what was typed, and that is what the editing box holds
  assert.equal(posts.byId(id).body, body);
  const editing = await read(`/p/${id}/edit`, "zak");
  assert.match(editing, /value="On &quot;slowness&quot;"/);
  assert.match(editing, /<textarea[^>]*>He called it &quot;the slow art&quot; and it&#39;s stuck\./);

  // a margin note, and the passage it quotes, which is kept in an attribute for finding it again
  await post(`/p/${id}/notes`, "mira", { body: `Isn't "art" too grand?`, quote: `"the slow art"`, pos: "10" });
  const noted = await read(`/p/${id}`, "tomas");
  assert.match(noted, /Isn’t “art” too grand\?/);
  assert.match(noted, /data-quote="&quot;the slow art&quot;"/);

  // what the preview and a conversation send to an open page is set as the page would be
  const preview = await fetch(base + "/preview", {
    method: "POST",
    headers: { Origin: base, Accept: "application/json", Cookie: people.mira.cookie },
    body: new URLSearchParams({ _csrf: people.mira.csrf, body: `She said "wait".` }),
  });
  assert.match((await preview.json()).html, /She said “wait”\./);
});

test("the menu is the corpus and preferences, and for those who keep the corpus the pages it is kept from", async () => {
  const menu = (html) =>
    [...html.match(/<nav class="masthead__nav" aria-label="Site">([\s\S]*?)<\/nav>/)[1].matchAll(/<a href="([^"]+)"[^>]*>\s*(\w+)/g)].map(
      (found) => [found[1], found[2]]
    );
  // preferences are not a place among the others: a wheel at the end of the menu, beside the way out
  const wheel = (html, current = "") =>
    assert.match(
      html.match(/<div class="masthead__you">([\s\S]*?)<\/div>/)[1],
      new RegExp(`<a class="masthead__icon masthead__settings" href="/account" title="Preferences" ${current}\\s*>\\s*<svg[\\s\\S]*?</svg><span class="visually-hidden">Preferences</span></a\\s*>`)
    );
  // a member comes to the corpus first, and has besides it the stream, which everyone reads, the page the outer site is
  // drafted on, which everyone may comment on, what is released to the layers beyond the core, on which everyone of the
  // core is asked, and their preferences
  assert.equal(sentTo(await get("/", "mira")), "/corpus");
  const hers = await read("/corpus", "mira");
  assert.deepEqual(menu(hers), [
    ["/corpus", "Corpus"],
    ["/stream", "Stream"],
    ["/outer", "Outer"],
    ["/releases", "Releases"],
  ]);
  assert.match(hers, /<a href="\/stream"\s*>Stream<\/a>\s*<a href="\/outer"\s*>Outer Site<\/a>\s*<a href="\/releases"\s*>Releases<\/a\s*>\s*<\/nav>/);
  wheel(hers);
  assert.match(hers, /<a href="\/corpus" aria-current="page">Corpus<\/a>/);
  // the mark that leads home is the one letter, illuminated as a piece's first letter is, which is read out as the name
  assert.match(hers, /<a class="masthead__mark" href="\/corpus"><span class="initial" data-letter="G" aria-hidden="true">G<\/span><span class="visually-hidden">Gesserit<\/span><\/a>/);
  assert.doesNotMatch(hers, /mark__rest/);
  // (the door is not a page of the forum, and keeps the plain capital)
  assert.match(await read("/login"), /<span class="mark__cap" aria-hidden="true">G<\/span/);
  // messages go with who is signed in, since they open beside the page and are not a place of their own
  const [, you] = hers.match(/<div class="masthead__you">([\s\S]*?)<\/div>/);
  assert.match(you, /<a\s+class="masthead__icon masthead__messages"\s+href="\/chat"\s+data-messages\s+title="Messages"\s*>\s*<svg[\s\S]*?<\/svg><span class="visually-hidden">Messages<\/span><span data-unread\s*><\/span\s*><\/a\s*>/);
  assert.match(you, /action="\/logout"[\s\S]*<button class="masthead__icon" type="submit" title="Sign out \(Mira Okafor\)">\s*<svg[\s\S]*?<\/svg><span class="visually-hidden">Sign out<\/span>/);
  // and the script that opens them is on every page
  assert.match(hers, /<script src="\/static\/chat\.js\?v=\w+" defer><\/script>/);

  // whoever keeps the corpus has Editorial before those, and comes to it first; the main admin has the page that sends to the
  // chats elsewhere, and an admin the page of who is here and who is invited, each a place of its own
  const his = await read("/", "zak");
  assert.deepEqual(menu(his), [
    ["/", "Editorial"],
    ["/corpus", "Corpus"],
    ["/invitations", "Member"],
    ["/house", "House"],
    ["/stream", "Stream"],
    ["/outer", "Outer"],
    ["/releases", "Releases"],
  ]);
  assert.match(his, /<a href="\/invitations"\s*>Member Log<\/a>\s*<a href="\/house"\s*>House Management<\/a>\s*<a href="\/stream"\s*>Stream<\/a>\s*<a href="\/outer"\s*>Outer Site<\/a>\s*<a href="\/releases"\s*>Releases<\/a\s*>\s*<\/nav>/);
  wheel(his);
  assert.match(his, /<a href="\/" aria-current="page">Editorial<\/a>/);
  assert.match(his, /<a class="masthead__mark" href="\/">/);
  assert.match(his, /<h1 class="page-title">Editorial<\/h1>/);
  assert.doesNotMatch(his, /Ascribe|Scribe|class="views"|href="\/members"|href="\/send"/);
  // the way to a new piece is at the right, at the end of the line the Apocrypha are headed by (and over their table, where a
  // page is too narrow for that line); the way to a new foundation likewise, in theirs
  assert.match(his, /<table class="members ledger ledger--apocrypha">[\s\S]*?<th scope="col" class="members__actions">\s*<a class="button button--small ledger__add" href="\/write">New Piece<\/a>\s*<\/th>/);
  assert.match(his, /<p class="page-head__acts page-head__acts--end ledger__add ledger__add--narrow"><a class="button button--small" href="\/write">New Piece<\/a><\/p>\s*<table class="members ledger ledger--apocrypha">/);
  assert.match(his, /<table class="members ledger ledger--foundations">[\s\S]*?<a class="button button--small ledger__add" href="\/submit">Add Foundation<\/a>\s*<\/th>/);
  assert.doesNotMatch(his.slice(0, his.indexOf("<table")), /New Piece|Add Foundation/, "and nothing between the title and the first table");

  // a page that stands under a place says so, and the place's own page says it is that page
  wheel(await read("/account", "mira"), 'aria-current="page"');
  assert.match(await read("/house", "zak"), /<a href="\/house" aria-current="page">House Management<\/a>/);
  assert.match(await read("/house/map", "zak"), /<a href="\/house" aria-current="true">House Management<\/a>/);
  assert.match(await read("/invitations", "zak"), /<a href="\/invitations" aria-current="page">Member Log<\/a>/);
  assert.match(await read("/stream", "zak"), /<a href="\/stream" aria-current="page">Stream<\/a>/);
  assert.match(await read("/outer", "mira"), /<a href="\/outer" aria-current="page">Outer Site<\/a>/);
  assert.match(await read("/outer/history", "mira"), /<a href="\/outer" aria-current="true">Outer Site<\/a>/);
  assert.match(await read(`/members/${people.mira.id}/permissions`, "zak"), /<a href="\/invitations" aria-current="true">Member Log<\/a>/);
  assert.match(await read("/write", "zak"), /<a href="\/" aria-current="true">Editorial<\/a>/);
  // where the chats were sent to from, before, leads to where they are sent to from now
  assert.equal(sentTo(await get("/send", "zak")), "/stream");
  assert.match(await read("/canon", "mira"), /<a href="\/corpus" aria-current="true">Corpus<\/a>/);
  assert.match(await read("/submit", "zak"), /<a href="\/corpus" aria-current="true">Corpus<\/a>/);

  // every page stands between the vines of the landing page, which are pictures and say nothing
  for (const page of [hers, his, await read("/account", "mira")])
    assert.match(
      page,
      /<div class="leaf[^"]*" style="--vine:url\(\/assets\/vine\.svg\?v=\w+\);--vine-tip:url\(\/assets\/vine-tip\.svg\?v=\w+\)">\s*<div class="vines" aria-hidden="true">\s*<div class="vines__side vines__side--left">[\s\S]*?<div class="vines__side vines__side--right">[\s\S]*?<\/div>\s*<\/div>\s*<main class="column/
    );
  for (const picture of ["/assets/vine.svg", "/assets/vine-tip.svg"]) {
    const drawn = await get(picture, "mira");
    assert.equal(drawn.status, 200, picture);
    assert.match(drawn.headers.get("content-type"), /^image\/svg\+xml/);
  }

  // under every page there is the way back to the public one, and nothing else
  for (const page of [hers, his])
    assert.match(page, /<footer class="footer">\s*<span class="footer__rule" aria-hidden="true"><\/span>\s*<a href="[^"]+">gesserit\.org<\/a>\s*<\/footer>/);
});

/* ---------------------------------------------------------------- the guide */

test("someone who is not signed in is shown nothing of the menu: no Editorial, Member Log, House Management, Stream, preferences or way out, and no page of the forum", async () => {
  const MENU = /masthead|href="\/"[^>]*>Editorial|Member Log|House Management|>Stream<|href="\/stream"|href="\/invitations"|href="\/house"|href="\/account"|action="\/logout"|Sign out|Preferences|Editor Mode|href="\/corpus/;
  // every page of the forum sends them to where it is signed in to, and comes back to what was asked for
  for (const path of ["/", "/corpus", "/corpus?edit=1", "/corpus?around=p1", "/invitations", "/house", "/stream", "/account", "/write", "/submit", "/search?q=a", "/m/zak"])
    assert.equal(sentTo(await get(path)), path === "/" ? "/login" : `/login?next=${encodeURIComponent(path)}`, path);
  // and nothing is done for them
  for (const path of ["/corpus/arrange", "/corpus/node", "/corpus/claims", "/order", "/logout"]) {
    const refused = await post(path, null, { places: "p1:1,1" });
    assert.ok([303, 403].includes(refused.status), `${path}: ${refused.status}`);
    if (refused.status === 303) assert.match(refused.headers.get("location"), /^\/login/, path);
  }
  // the page they sign in on has no menu, and nor has the page that says an address is no page
  const gate = await read("/login");
  assert.match(gate, /<h1 class="rubric gate__title">Sign in<\/h1>/);
  assert.doesNotMatch(gate, MENU);
  const lost = await get("/no-such-page");
  assert.equal(lost.status, 404);
  assert.doesNotMatch(await lost.text(), MENU);
  // signed in, a member who keeps nothing has the corpus, the stream, their preferences and the way out, and none of what the
  // admins keep the forum from
  const hers = await read("/corpus", "mira");
  assert.match(hers, /<header class="masthead">/);
  assert.doesNotMatch(hers.match(/<header class="masthead">[\s\S]*?<\/header>/)[0], />Editorial<|Member Log|House Management|href="\/"/);
});

test("there is no guide: nothing leads to one, and its address is no page", async () => {
  assert.equal((await get("/guide", "mira")).status, 404);
  assert.equal((await get("/guide", "zak")).status, 404);
  for (const [path, who] of [["/corpus", "mira"], ["/account", "mira"], ["/", "zak"], ["/invitations", "zak"], ["/submit", "tomas"]])
    assert.doesNotMatch(await read(path, who), /href="\/guide|>Guide</, path);
});

/* ----------------------------------------------------------------- projects */

/** starts a project as its form would; `who` are the members ticked to work on it */
async function startProject(owner, fields = {}, who = []) {
  const form = [...Object.entries({ title: "A project", open: "0", ...fields }), ...who.map((name) => ["who", String(people[name].id)])];
  const response = await post("/projects", owner, form);
  return Number(sentTo(response).match(/^\/projects\/(\d+)$/)[1]);
}

async function addPage(project, who, fields) {
  const response = await post(`/projects/${project}/pages`, who, fields);
  return Number(sentTo(response).match(/^\/pages\/(\d+)$/)[1]);
}

/** saves a page as its edit form would, from the version the form was opened on */
const savePage = (id, who, fields) => post(`/pages/${id}/edit`, who, { do: "save", ...fields });

const THREE = "The first paragraph.\n\nThe second paragraph.\n\nThe third paragraph.\n";

test("a project is seen by those working on it, and by no other member", async () => {
  const id = await startProject("mira", { title: "On the commons", about: "Notes towards a paper." });
  assert.match(await read(`/projects/${id}`, "mira"), /<a href="\/projects">Projects<\/a> · Private to those working on it/);

  // not there at all for a member who is not on it, by any door
  for (const path of [`/projects/${id}`, `/projects/${id}/log`, `/projects/${id}/settings`, `/projects/${id}/new`, `/projects/${id}/talk`])
    assert.equal((await get(path, "tomas")).status, 404, path);
  assert.equal((await post(`/projects/${id}/pages`, "tomas", { title: "Mine", body: "Words." })).status, 404);
  assert.doesNotMatch(await read("/projects", "tomas"), /On the commons/);
  assert.equal(sentTo(await get(`/projects/${id}`)), `/login?next=%2Fprojects%2F${id}`);

  // an admin sees it, and is told that it is private
  const list = await read("/projects", "zak");
  assert.match(list, /Private projects of others[\s\S]*On the commons/);
  assert.match(await read(`/projects/${id}`, "zak"), /as an admin you can do what its owner can/);

  // its owner lists it as theirs
  assert.match(await read("/projects", "mira"), /Yours[\s\S]*On the commons[\s\S]*Private/);
});

test("the owner chooses who works on a project; they can leave, and only the owner can change that", async () => {
  const id = await startProject("mira", { title: "Chosen company" }, ["tomas"]);
  assert.deepEqual(projects.people(id).map((each) => each.username), ["tomas"]);
  const page = await read(`/projects/${id}`, "tomas");
  assert.match(page, /Chosen company/);
  assert.match(page, /Leave this project/);
  assert.doesNotMatch(page, new RegExp(`/projects/${id}/settings`));

  // someone working on it cannot change its settings, its people, or delete it
  assert.equal((await get(`/projects/${id}/settings`, "tomas")).status, 403);
  assert.equal((await post(`/projects/${id}/settings`, "tomas", { title: "Taken over", open: "1" })).status, 403);
  assert.equal((await post(`/projects/${id}/people`, "tomas", { who: String(people.zak.id) })).status, 403);
  assert.equal((await post(`/projects/${id}/delete`, "tomas")).status, 403);
  assert.equal(projects.byId(id).title, "Chosen company");

  // they can take themselves off it, and then it is no longer theirs to see
  assert.equal(sentTo(await post(`/projects/${id}/people/${people.tomas.id}/remove`, "tomas")), "/projects");
  assert.equal((await get(`/projects/${id}`, "tomas")).status, 404);

  // the owner adds them again, and takes them off
  assert.equal(sentTo(await post(`/projects/${id}/people`, "mira", { who: String(people.tomas.id) })), `/projects/${id}/settings#people`);
  assert.equal((await get(`/projects/${id}`, "tomas")).status, 200);
  assert.equal((await post(`/projects/${id}/people/${people.mira.id}/remove`, "tomas")).status, 403);
  sentTo(await post(`/projects/${id}/people/${people.tomas.id}/remove`, "mira"));
  assert.equal((await get(`/projects/${id}`, "tomas")).status, 404);
  assert.equal((await post(`/projects/${id}/people/${people.tomas.id}/remove`, "mira")).status, 404);

  // a project needs a name, and the form it was sent with
  assert.equal((await post("/projects", "mira", { title: "  ", open: "0" })).status, 422);
  assert.equal((await post("/projects", "mira", { title: "Forged" }, { csrf: false })).status, 403);
  assert.equal(sentTo(await post("/projects", null, { title: "Nobody's" })), "/login");
});

test("every saving of a page is kept as a version, which can be read, compared and put back", async () => {
  const project = await startProject("mira", { title: "Versions" }, ["tomas"]);
  const id = await addPage(project, "mira", { title: "Draft", body: "The first wording." });
  assert.equal(pages.byId(id).version, 1);
  // (a text opens on a capital set apart from the rest of its first word)
  assert.match(await read(`/pages/${id}`, "tomas"), /he first wording\./);

  // a page needs a title and some words
  assert.equal((await post(`/projects/${project}/pages`, "mira", { title: "", body: "Words." })).status, 422);
  assert.equal((await post(`/projects/${project}/pages`, "mira", { title: "Empty", body: " \n" })).status, 422);

  assert.equal(sentTo(await savePage(id, "tomas", { base: "1", title: "Draft", body: "The second wording.", summary: "Said again" })), `/pages/${id}`);
  assert.equal(pages.byId(id).version, 2);
  // saving what it already says saves nothing
  assert.equal(sentTo(await savePage(id, "mira", { base: "2", title: "Draft", body: "The second wording." })), `/pages/${id}?same`);
  assert.equal(pages.byId(id).version, 2);

  const history = await read(`/pages/${id}/history`, "mira");
  assert.match(history, /Version 2[\s\S]*Said again[\s\S]*Version 1/);
  assert.match(history, /Tomás Lindqvist/);
  assert.match(await read(`/pages/${id}/v/1`, "mira"), /he first wording\./);
  assert.equal((await get(`/pages/${id}/v/9`, "mira")).status, 404);
  const changed = await read(`/pages/${id}/changes?from=1&to=2`, "mira");
  assert.match(changed, /<del>first<\/del>\s*<ins>second<\/ins>/);

  // an earlier version is put back as a new one
  sentTo(await post(`/pages/${id}/restore`, "mira", { n: "1" }));
  const now = pages.byId(id);
  assert.equal(now.version, 3);
  assert.equal(now.body, "The first wording.");
  assert.equal(pageVersions.get(id, 3).summary, "Restored version 1");
  assert.equal((await post(`/pages/${id}/restore`, "mira", { n: "7" })).status, 404);

  // the project keeps a record of all of it
  const log = await read(`/projects/${project}/log`, "tomas");
  assert.match(log, /began[\s\S]*Draft/);
  assert.match(log, /Restored version 1/);
  // a save from a version the page never had is refused, not guessed at
  assert.equal((await savePage(id, "mira", { base: "12", title: "Draft", body: "From nowhere." })).status, 400);
});

test("two members who change a page at the same time both keep what they changed", async () => {
  const project = await startProject("mira", { title: "At once" }, ["tomas"]);
  const id = await addPage(project, "mira", { title: "Shared", body: THREE });

  // both open version 1; she changes the first paragraph and saves, he the third
  sentTo(await savePage(id, "mira", { base: "1", title: "Shared", body: THREE.replace("first", "opening") }));
  const his = await savePage(id, "tomas", { base: "1", title: "Shared, with a subtitle", body: THREE.replace("third", "closing") });
  assert.equal(sentTo(his), `/pages/${id}?merged`);

  const now = pages.byId(id);
  assert.equal(now.version, 3);
  assert.equal(now.body, "The opening paragraph.\n\nThe second paragraph.\n\nThe closing paragraph.\n");
  assert.equal(now.title, "Shared, with a subtitle");
  assert.equal(pageVersions.get(id, 3).merged, 1);
  // hers is still there to be read as it stood
  assert.equal(pageVersions.get(id, 2).body, THREE.replace("first", "opening"));
  assert.match(await read(`/pages/${id}?merged`, "tomas"), /what they changed and what you changed are both here/);
  assert.match(await read(`/pages/${id}/history`, "mira"), /joined with what others had changed/);

  // different words of the same paragraph are joined too
  const line = "Alpha beta gamma delta epsilon zeta eta theta.";
  const other = await addPage(project, "mira", { title: "One line", body: line });
  sentTo(await savePage(other, "mira", { base: "1", title: "One line", body: line.replace("beta", "BETA") }));
  assert.equal(sentTo(await savePage(other, "tomas", { base: "1", title: "One line", body: line.replace("eta theta", "eta THETA") })), `/pages/${other}?merged`);
  assert.equal(pages.byId(other).body, "Alpha BETA gamma delta epsilon zeta eta THETA.");
});

test("where two members changed the same words, the one saving chooses between the wordings", async () => {
  const project = await startProject("mira", { title: "Clashing" }, ["tomas"]);
  const id = await addPage(project, "mira", { title: "Shared", body: THREE });
  const hers = THREE.replace("second paragraph", "second paragraph, as Mira has it").replace("first", "opening");
  const his = THREE.replace("second paragraph", "second paragraph, as Tomás has it").replace("third", "closing");
  sentTo(await savePage(id, "mira", { base: "1", title: "Shared", body: hers }));

  const refused = await savePage(id, "tomas", { base: "1", title: "Shared", body: his });
  assert.equal(refused.status, 409);
  const asked = await refused.text();
  assert.match(asked, /Two wordings of the same passage/);
  assert.match(asked, /Mira Okafor saved this page/);
  assert.match(asked, /as Tomás has it/);
  assert.match(asked, /as Mira has it/);
  assert.match(asked, /name="pick-0" value="ours"/);
  assert.match(asked, /name="pick-0" value="theirs"/);
  assert.match(asked, /name="pick-0" value="both"/);
  assert.doesNotMatch(asked, /name="pick-1"/);
  assert.match(asked, /name="against" value="2"/);
  // what each made of the passage is marked in it
  assert.match(asked, /The second paragraph<ins>, as Tomás has it<\/ins>\./);
  assert.match(asked, /The second paragraph<ins>, as Mira has it<\/ins>\./);
  // nothing has been saved, and nobody's words are marked up with anything
  assert.equal(pages.byId(id).version, 2);
  assert.equal(pages.byId(id).body, hers);

  // he can go back to his writing instead, with what he wrote still in the box
  const back = await savePage(id, "tomas", { do: "back", base: "1", against: "2", title: "Shared", body: his });
  assert.equal(back.status, 200);
  const box = await back.text();
  assert.match(box, /<textarea id="body"[^>]*>The first paragraph\.\n\nThe second paragraph, as Tomás has it\./);
  assert.match(box, /name="base" value="1"/);
  assert.match(box, /has been saved by someone else since you began \(it is now at version 2\)/);
  assert.equal(pages.byId(id).version, 2);

  // he keeps his wording of that passage; what else each changed is joined
  const chosen = { base: "1", against: "2", title: "Shared", body: his, "pick-0": "ours" };
  assert.equal(sentTo(await savePage(id, "tomas", chosen)), `/pages/${id}?merged`);
  assert.equal(pages.byId(id).body, "The opening paragraph.\n\nThe second paragraph, as Tomás has it.\n\nThe closing paragraph.\n");
  assert.equal(pageVersions.get(id, 2).body, hers);

  // a choice made against a page that has moved on again is asked for afresh
  const next = await addPage(project, "mira", { title: "Moving", body: "A line.\n" });
  sentTo(await savePage(next, "mira", { base: "1", title: "Moving", body: "A line, hers.\n" }));
  assert.equal((await savePage(next, "tomas", { base: "1", title: "Moving", body: "A line, his.\n" })).status, 409);
  sentTo(await savePage(next, "mira", { base: "2", title: "Moving", body: "A line, hers again.\n" }));
  const stale = await savePage(next, "tomas", { base: "1", against: "2", title: "Moving", body: "A line, his.\n", "pick-0": "ours" });
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /name="against" value="3"/);
  assert.equal(pages.byId(next).body, "A line, hers again.\n");
  // keeping both sets one after the other
  sentTo(await savePage(next, "tomas", { base: "1", against: "3", title: "Moving", body: "A line, his.\n", "pick-0": "both" }));
  assert.equal(pages.byId(next).body, "A line, his.\nA line, hers again.\n");
  // a choice that is not one of the three is not taken for one
  assert.equal(
    (await savePage(next, "mira", { base: "1", against: "4", title: "Moving", body: "A line, another.\n", "pick-0": "mine!" })).status,
    409
  );
});

test("an open project can be read by every member, who can suggest changes but not make them", async () => {
  const project = await startProject("mira", { title: "Open house", open: "1" });
  const id = await addPage(project, "mira", { title: "Welcome", body: THREE });
  assert.match(await read("/projects", "tomas"), /Open to everyone[\s\S]*Open house/);
  const page = await read(`/pages/${id}`, "tomas");
  assert.match(page, /The second paragraph\./);
  assert.match(page, new RegExp(`<a href="/pages/${id}/edit">Suggest a change</a>`));
  assert.match(await read(`/projects/${project}`, "tomas"), /You are reading this as a member/);
  assert.equal((await get(`/pages/${id}/history`, "tomas")).status, 200);

  // none of what those working on it can do
  assert.equal((await get(`/projects/${project}/new`, "tomas")).status, 403);
  assert.equal((await post(`/projects/${project}/pages`, "tomas", { title: "Mine", body: "Words." })).status, 403);
  assert.equal((await post(`/pages/${id}/restore`, "tomas", { n: "1" })).status, 403);
  assert.equal((await post(`/pages/${id}/remove`, "tomas")).status, 403);
  assert.equal((await get(`/projects/${project}/talk`, "tomas")).status, 403);
  assert.equal((await get(`/projects/${project}/settings`, "tomas")).status, 403);

  // a save from a reader is a suggestion, whatever the form says
  const sent = await savePage(id, "tomas", { base: "1", title: "Welcome", body: THREE.replace("third", "last"), summary: "A better word" });
  const where = sentTo(sent);
  assert.match(where, /^\/suggestions\/\d+\?sent$/);
  const suggestion = Number(where.match(/\d+/)[0]);
  assert.equal(pages.byId(id).version, 1);
  assert.equal(pages.byId(id).body, THREE);
  // a suggestion that changes nothing is not one
  assert.equal((await savePage(id, "tomas", { base: "1", title: "Welcome", body: THREE })).status, 422);

  const shown = await read(`/suggestions/${suggestion}`, "mira");
  assert.match(shown, /A better word/);
  assert.match(shown, /<del>third<\/del>\s*<ins>last<\/ins>/);
  assert.match(shown, new RegExp(`action="/suggestions/${suggestion}/accept"`));
  assert.match(await read(`/projects/${project}`, "mira"), /Suggestions awaiting an answer[\s\S]*A better word/);
  // its author can withdraw it but not take it in
  const his = await read(`/suggestions/${suggestion}`, "tomas");
  assert.match(his, /Withdraw it/);
  assert.doesNotMatch(his, /Take it in/);
  assert.equal((await post(`/suggestions/${suggestion}/accept`, "tomas")).status, 403);
  assert.equal((await post(`/suggestions/${suggestion}/decline`, "tomas")).status, 403);

  // meanwhile the page moves on; taking the suggestion in joins it with that
  sentTo(await savePage(id, "mira", { base: "1", title: "Welcome", body: THREE.replace("first", "opening") }));
  assert.equal(sentTo(await post(`/suggestions/${suggestion}/accept`, "mira")), `/pages/${id}`);
  assert.equal(pages.byId(id).body, "The opening paragraph.\n\nThe second paragraph.\n\nThe last paragraph.\n");
  const version = pageVersions.get(id, 3);
  assert.equal(version.user_id, people.tomas.id);
  assert.equal(version.via, people.mira.id);
  assert.equal(version.summary, "A better word");
  assert.equal(proposals.byId(suggestion).status, "accepted");
  assert.match(await read(`/pages/${id}/history`, "tomas"), /Tomás Lindqvist<\/a>, taken in by Mira Okafor/);
  // it cannot be answered twice
  assert.equal((await post(`/suggestions/${suggestion}/accept`, "mira")).status, 409);
  assert.equal((await post(`/suggestions/${suggestion}/withdraw`, "tomas")).status, 409);

  // declined, and withdrawn: the page stays as it was
  const suggest = async (body) =>
    Number(sentTo(await savePage(id, "tomas", { base: "3", title: "Welcome", body })).match(/\d+/)[0]);
  const declined = await suggest("Something else altogether.");
  assert.equal((await post(`/suggestions/${declined}/withdraw`, "mira")).status, 403);
  sentTo(await post(`/suggestions/${declined}/decline`, "mira"));
  assert.equal(proposals.byId(declined).status, "declined");
  assert.match(await read(`/suggestions/${declined}`, "tomas"), /Declined by Mira Okafor/);
  const withdrawn = await suggest("On second thoughts.");
  sentTo(await post(`/suggestions/${withdrawn}/withdraw`, "tomas"));
  assert.equal(proposals.byId(withdrawn).status, "withdrawn");
  assert.equal(pages.byId(id).version, 3);

  // a suggestion that clashes with what the page has become asks whoever takes it in to choose
  const clashing = await suggest("The opening paragraph.\n\nThe second paragraph.\n\nThe final paragraph.\n");
  sentTo(await savePage(id, "mira", { base: "3", title: "Welcome", body: "The opening paragraph.\n\nThe second paragraph.\n\nThe closing paragraph.\n" }));
  const asked = await post(`/suggestions/${clashing}/accept`, "mira");
  assert.equal(asked.status, 409);
  assert.match(await asked.text(), /The suggestion[\s\S]*What the page now says[\s\S]*name="pick-0"/);
  assert.equal(proposals.byId(clashing).status, "open");
  sentTo(await post(`/suggestions/${clashing}/accept`, "mira", { against: "4", "pick-0": "ours" }));
  assert.match(pages.byId(id).body, /The final paragraph\./);
  assert.equal(proposals.byId(clashing).status, "accepted");

  // once the project is made private, the member who was reading it is shut out of all of it
  sentTo(await post(`/projects/${project}/settings`, "mira", { title: "Open house", open: "0" }));
  for (const path of [`/projects/${project}`, `/pages/${id}`, `/pages/${id}/history`, `/suggestions/${suggestion}`])
    assert.equal((await get(path, "tomas")).status, 404, path);
});

test("someone working on a project can suggest instead of saving", async () => {
  const project = await startProject("mira", { title: "Careful" }, ["tomas"]);
  const id = await addPage(project, "mira", { title: "Plan", body: "Do it one way." });
  const where = sentTo(await post(`/pages/${id}/edit`, "tomas", { do: "suggest", base: "1", title: "Plan", body: "Do it the other way." }));
  assert.match(where, /^\/suggestions\/\d+\?sent$/);
  assert.equal(pages.byId(id).version, 1);
  // the page says that a suggestion is waiting
  assert.match(await read(`/pages/${id}`, "mira"), /1 suggestion for this page awaits an answer/);
  sentTo(await post(`${where.replace("?sent", "")}/accept`, "mira"));
  assert.equal(pages.byId(id).body, "Do it the other way.");
  assert.doesNotMatch(await read(`/pages/${id}`, "mira"), /awaits an answer/);
});

test("a page taken out of a project is kept and can be put back; a deleted project is gone", async () => {
  const project = await startProject("mira", { title: "Coming and going" }, ["tomas"]);
  const id = await addPage(project, "mira", { title: "Aside", body: "Not sure about this." });
  sentTo(await savePage(id, "tomas", { base: "1", title: "Aside", body: "Still not sure about this." }));

  assert.equal(sentTo(await post(`/pages/${id}/remove`, "tomas")), `/projects/${project}?out`);
  for (const path of [`/pages/${id}`, `/pages/${id}/edit`, `/pages/${id}/history`, `/pages/${id}/v/1`])
    assert.equal((await get(path, "mira")).status, 404, path);
  assert.equal((await savePage(id, "mira", { base: "2", title: "Aside", body: "Too late." })).status, 404);
  const without = await read(`/projects/${project}`, "mira");
  assert.match(without, /1 page taken out/);
  assert.match(without, new RegExp(`action="/pages/${id}/putback"`));

  assert.equal(sentTo(await post(`/pages/${id}/putback`, "mira")), `/projects/${project}?back`);
  assert.match(await read(`/pages/${id}`, "tomas"), /till not sure about this\./);
  assert.equal(pageVersions.list(id).length, 2);
  // a page that is in its project cannot be put back again
  assert.equal((await post(`/pages/${id}/putback`, "mira")).status, 404);

  // deleting the project takes its pages, their versions and its conversation with it
  const room = rooms.forProject(project).id;
  assert.equal((await get(`/chat/${room}`, "tomas")).status, 200);
  assert.equal(sentTo(await post(`/projects/${project}/delete`, "mira")), "/projects");
  assert.equal(projects.byId(project), undefined);
  assert.equal(pages.byId(id), undefined);
  assert.equal(pageVersions.list(id).length, 0);
  assert.equal(rooms.byId(room), undefined);
  for (const path of [`/projects/${project}`, `/pages/${id}`, `/chat/${room}`]) assert.equal((await get(path, "mira")).status, 404, path);
});

test("an admin can do in any project what its owner can", async () => {
  const project = await startProject("mira", { title: "Overseen" });
  const id = await addPage(project, "mira", { title: "Page", body: "Hers." });
  sentTo(await savePage(id, "zak", { base: "1", title: "Page", body: "Hers, and the keeper's." }));
  assert.equal(pages.byId(id).version, 2);
  sentTo(await post(`/projects/${project}/people`, "zak", { who: String(people.tomas.id) }));
  assert.equal(projects.has(project, people.tomas.id), true);
  sentTo(await post(`/projects/${project}/settings`, "zak", { title: "Overseen, renamed", open: "0" }));
  assert.equal(projects.byId(project).title, "Overseen, renamed");
  sentTo(await post(`/projects/${project}/delete`, "zak"));
  assert.equal(projects.byId(project), undefined);
});

/* --------------------------------------------------------------------- chat */

/** says something in a room as the page's script does, and gives back the message's id */
async function sayIn(room, who, body) {
  const response = await fetch(`${base}/chat/${room}`, {
    method: "POST",
    headers: { Origin: base, Accept: "application/json", Cookie: people[who].cookie },
    body: new URLSearchParams({ _csrf: people[who].csrf, body }),
  });
  assert.equal(response.status, 201);
  return (await response.json()).id;
}

/** how many unread messages the menu shows a member */
async function unreadShown(who) {
  const found = (await read("/canon", who)).match(/(\d+) unread messages?<\/span>/);
  return found ? Number(found[1]) : 0;
}

/** the conversation between a member and those they tick */
async function conversation(who, ...withWhom) {
  const response = await post("/chat", who, withWhom.map((name) => ["who", String(people[name].id)]));
  return Number(sentTo(response).match(/^\/chat\/(\d+)$/)[1]);
}

test("the common room is every member's, and the menu counts what has not been read", async () => {
  const common = rooms.common().id;
  assert.equal(sentTo(await get(`/chat/${common}`)), `/login?next=%2Fchat%2F${common}`);
  // he has been there, so what is said from now on counts
  assert.match(await read(`/chat/${common}`, "tomas"), /Everyone/);
  const before = await unreadShown("tomas");
  const hers = await unreadShown("mira");

  const id = await sayIn(common, "mira", "Good morning to @tomas and everyone. See https://example.org/a?b=1.");
  await sayIn(common, "mira", "And a second thing.");
  assert.equal(await unreadShown("tomas"), before + 2);
  // what she said herself is not unread to her
  assert.equal(await unreadShown("mira"), hers);
  assert.match(await read("/chat", "tomas"), /room--unread[\s\S]*Mira Okafor: And a second thing\./);

  const room = await read(`/chat/${common}`, "tomas");
  assert.match(room, new RegExp(`id="m${id}"`));
  assert.match(room, /<a class="mention" href="\/m\/tomas">/);
  assert.match(room, /<a href="https:\/\/example\.org\/a\?b=1" rel="noopener noreferrer">/);
  // the one straight after is set under it without the name again
  assert.match(room, /class="say say--run"/);
  // he cannot remove hers; she and an admin can
  assert.doesNotMatch(room, new RegExp(`/m/${id}/remove`));
  assert.match(await read(`/chat/${common}`, "zak"), new RegExp(`/m/${id}/remove`));
  // having looked, he has none of it unread
  assert.equal(await unreadShown("tomas"), before);

  // without the script the form posts and comes back to the message
  const plain = await post(`/chat/${common}`, "tomas", { body: "<b>Plainly</b> said." });
  const where = sentTo(plain);
  assert.match(where, new RegExp(`^/chat/${common}#m\\d+$`));
  assert.match(await read(`/chat/${common}`, "mira"), /&lt;b&gt;Plainly&lt;\/b&gt; said\./);

  // a message needs words, not too many, and the form it was sent with
  assert.equal((await post(`/chat/${common}`, "tomas", { body: "  \n " })).status, 422);
  const long = await post(`/chat/${common}`, "tomas", { body: "x".repeat(4001) });
  assert.equal(long.status, 422);
  assert.match(await long.text(), /Keep a message under 4000 characters/);
  assert.equal((await post(`/chat/${common}`, "tomas", { body: "Forged." }, { csrf: false })).status, 403);
  assert.equal(sentTo(await post(`/chat/${common}`, null, { body: "Nobody." })), "/login");
  assert.equal((await get("/chat/999999", "mira")).status, 404);
});

test("a conversation is between the members chosen for it, and shown to no one else", async () => {
  const room = await conversation("mira", "tomas");
  // the same people always come back to the same one, whoever opens it
  assert.equal(await conversation("mira", "tomas"), room);
  assert.equal(await conversation("tomas", "mira"), room);
  assert.notEqual(await conversation("mira", "tomas", "zak"), room);
  assert.notEqual(await conversation("mira", "zak"), room);

  const id = await sayIn(room, "mira", "Between ourselves.");
  assert.match(await read(`/chat/${room}`, "tomas"), /Between ourselves\./);
  assert.match(await read("/chat", "tomas"), new RegExp(`href="/chat/${room}">Mira Okafor</a>`));
  assert.match(await read("/chat", "mira"), new RegExp(`href="/chat/${room}">Tomás Lindqvist</a>`));

  // an admin is no more in it than anyone else
  assert.equal((await get(`/chat/${room}`, "zak")).status, 404);
  assert.equal((await get(`/chat/${room}/stream`, "zak")).status, 404);
  assert.equal((await post(`/chat/${room}`, "zak", { body: "Let me in." })).status, 404);
  assert.equal((await post(`/chat/${room}/read`, "zak")).status, 404);
  assert.equal((await post(`/chat/${room}/m/${id}/remove`, "zak")).status, 404);
  assert.doesNotMatch(await read("/chat", "zak"), /Between ourselves/);
  assert.equal(messages.byId(id).removed_at, null);

  // it needs someone to be with, who is a member
  assert.equal((await post("/chat", "mira", {})).status, 422);
  assert.equal((await post("/chat", "mira", { who: String(people.mira.id) })).status, 422);
  assert.equal((await post("/chat", "mira", { who: "999999" })).status, 422);
});

test("a message is removed by whoever wrote it, or by an admin", async () => {
  const common = rooms.common().id;
  const hers = await sayIn(common, "mira", "Said in haste.");
  const his = await sayIn(common, "tomas", "Said at leisure.");

  assert.equal((await post(`/chat/${common}/m/${hers}/remove`, "tomas")).status, 403);
  assert.equal(sentTo(await post(`/chat/${common}/m/${hers}/remove`, "mira")), `/chat/${common}#m${hers}`);
  sentTo(await post(`/chat/${common}/m/${his}/remove`, "zak"));
  const room = await read(`/chat/${common}`, "tomas");
  assert.doesNotMatch(room, /Said in haste|Said at leisure/);
  assert.match(room, /A message was removed\./);
  // it cannot be removed twice, nor from a room it is not in
  assert.equal((await post(`/chat/${common}/m/${hers}/remove`, "mira")).status, 404);
  const other = await conversation("mira", "tomas");
  const kept = await sayIn(common, "mira", "Stays.");
  assert.equal((await post(`/chat/${other}/m/${kept}/remove`, "mira")).status, 404);
  assert.equal(messages.byId(kept).removed_at, null);
});

test("each project has a room for those working on it, where what is done is noted", async () => {
  const project = await startProject("mira", { title: "Talked over", open: "1" }, ["tomas"]);
  const id = await addPage(project, "mira", { title: "Agenda", body: "One item." });
  const room = Number(sentTo(await get(`/projects/${project}/talk`, "tomas")).match(/^\/chat\/(\d+)$/)[1]);

  const talk = await read(`/chat/${room}`, "tomas");
  assert.match(talk, /Talked over/);
  assert.match(talk, /Mira Okafor\s+<a href="\/projects\/\d+">started the project<\/a>/);
  assert.match(talk, /added Tomás Lindqvist to the project/);
  assert.match(talk, new RegExp(`<a href="/pages/${id}">began the page “Agenda”</a>`));
  // what was said before he was added is not counted as unread; that he was added, and what came after, is
  assert.equal(rooms.of(people.tomas.id).find((each) => each.id === room).unread, 0);
  await addPage(project, "mira", { title: "Minutes", body: "None yet." });
  const listed = rooms.of(people.tomas.id).find((each) => each.id === room);
  assert.equal(listed.unread, 1);
  assert.match(await read("/chat", "tomas"), /room--unread[\s\S]*Talked over[\s\S]*Mira Okafor began the page “Minutes”/);

  await sayIn(room, "tomas", "Shall we add a second item?");
  assert.match(await read(`/chat/${room}`, "mira"), /Shall we add a second item\?/);
  // an admin may look in; a member who is only reading the project may not
  assert.equal((await get(`/chat/${room}`, "zak")).status, 200);
  sentTo(await post(`/projects/${project}/people/${people.tomas.id}/remove`, "mira"));
  assert.equal((await get(`/pages/${id}`, "tomas")).status, 200);
  assert.equal((await get(`/chat/${room}`, "tomas")).status, 404);
  assert.equal((await get(`/chat/${room}/stream`, "tomas")).status, 404);
  assert.doesNotMatch(await read("/chat", "tomas"), /Talked over/);
});

test("messages can be shown beside any page: the list and a room come as parts as well as pages", async () => {
  const room = await conversation("mira", "tomas");
  await sayIn(room, "mira", "Shown beside the page.");
  const before = await unreadShown("tomas");
  assert.ok(before > 0);

  // the list, without a page around it
  const list = await read("/chat?part=1", "tomas");
  assert.doesNotMatch(list, /<html|masthead/);
  assert.match(list, new RegExp(`^<div data-part="list" data-unread="${before}">`));
  assert.match(list, new RegExp(`room--unread[\\s\\S]*href="/chat/${room}">Mira Okafor</a>`));
  assert.match(list, /<form class="form" method="post" action="\/chat" data-start>/);

  // a room: what has been said is in a box of its own, its fields named apart from the page's, and it is read
  const part = await read(`/chat/${room}?part=1`, "tomas");
  assert.doesNotMatch(part, /<html|masthead/);
  assert.match(part, /^<div data-part="room" data-unread="(\d+)">/);
  assert.ok(Number(part.match(/data-unread="(\d+)"/)[1]) < before);
  assert.match(part, /<a href="\/chat">All messages<\/a>/);
  assert.match(part, /data-talking="panel"[\s\S]*data-talk-scroll[\s\S]*id="panel-talk"[\s\S]*Shown beside the page\.[\s\S]*id="panel-body"/);
  assert.doesNotMatch(part, /id="(talk|say|body)"/);
  assert.ok((await unreadShown("tomas")) < before);

  // looking back at earlier messages is a page of its own, and so is everything for someone not signed in
  assert.match(await read(`/chat/${room}?part=1&before=999999`, "tomas"), /<html/);
  assert.equal(sentTo(await get("/chat?part=1")), "/login?next=%2Fchat%3Fpart%3D1");
  assert.equal((await get(`/chat/${room}?part=1`, "zak")).status, 404);

  // a conversation begun from a page is answered with where it is, for the page to open beside itself
  const begun = await fetch(base + "/chat", {
    method: "POST",
    headers: { Origin: base, Accept: "application/json", Cookie: people.tomas.cookie },
    body: new URLSearchParams({ _csrf: people.tomas.csrf, who: String(people.mira.id) }),
  });
  assert.deepEqual(await begun.json(), { id: room });
  const none = await fetch(base + "/chat", {
    method: "POST",
    headers: { Origin: base, Accept: "application/json", Cookie: people.tomas.cookie },
    body: new URLSearchParams({ _csrf: people.tomas.csrf }),
  });
  assert.equal(none.status, 422);
  assert.match((await none.json()).error, /Choose at least one member/);

  // a member's page has the way to write to them, and one's own does not
  const hers = await read("/m/mira", "tomas");
  assert.match(hers, new RegExp(`action="/chat" data-start>[\\s\\S]*name="who" value="${people.mira.id}"[\\s\\S]*Send Mira Okafor a message`));
  assert.doesNotMatch(await read("/m/tomas", "tomas"), /data-start/);
});

test("a project's conversation is on the project's page, for those working on it", async () => {
  const project = await startProject("mira", { title: "Said in place", open: "1" }, ["tomas"]);
  const room = rooms.forProject(project).id;
  await sayIn(room, "mira", "Shall we begin with the outline?");

  const his = await read(`/projects/${project}`, "tomas");
  assert.match(his, /<a href="#conversation"\s*>Conversation <span class="badge" data-talk-unread aria-hidden="true">2<\/span><\/a\s*>/);
  assert.match(his, /<section class="conversation" id="conversation"/);
  assert.match(his, new RegExp(`data-talking="project" data-unread="2"[\\s\\S]*data-room="${room}"[\\s\\S]*Shall we begin with the outline\\?`));
  assert.match(his, new RegExp(`<form class="form talk__form" id="project-say" method="post" action="/chat/${room}" data-chat>`));
  assert.match(his, new RegExp(`<a href="/chat/${room}">Open it on a page of its own</a>`));
  // (that he was added counts with what she said.) Seeing the page is not yet reading the
  // conversation; the page says so when it has been looked at
  assert.equal(rooms.unreadIn(room, people.tomas.id), 2);
  const told = await fetch(base + `/chat/${room}/read`, {
    method: "POST",
    headers: { Origin: base, Accept: "application/json", Cookie: people.tomas.cookie },
    body: new URLSearchParams({ _csrf: people.tomas.csrf }),
  });
  assert.equal(told.status, 200);
  assert.equal(rooms.unreadIn(room, people.tomas.id), 0);
  assert.doesNotMatch(await read(`/projects/${project}`, "tomas"), /data-talk-unread/);

  // it can be answered from there with or without a script
  assert.equal(sentTo(await post(`/chat/${room}`, "tomas", { body: "Yes, the outline first." })).split("#")[0], `/chat/${room}`);
  assert.match(await read(`/projects/${project}`, "mira"), /Yes, the outline first\./);

  // someone only reading the project is not shown it; an admin looking in is, with nothing counted as unread
  const apart = await startProject("mira", { title: "Read, not worked on", open: "1" }, []);
  await sayIn(rooms.forProject(apart).id, "mira", "A note to myself.");
  const reader = await read(`/projects/${apart}`, "tomas");
  assert.match(reader, /Read, not worked on/);
  assert.doesNotMatch(reader, /id="conversation"|A note to myself/);
  assert.match(await read(`/projects/${project}`, "zak"), /data-talking="project" data-unread="0"/);
  // the old way to it still leads there
  assert.equal(sentTo(await get(`/projects/${project}/talk`, "tomas")), `/chat/${room}`);
});

test("the projects have their place at the head of the journal", async () => {
  const project = await startProject("tomas", { title: "On the shelf" }, []);
  sentTo(await grant("tomas", ["write"]));
  const his = await read("/", "tomas");
  const [, shelf] = his.match(/<nav class="shelf" aria-labelledby="shelf-title">([\s\S]*?)<\/nav>/);
  assert.match(shelf, /<a href="\/projects">Projects<\/a>/);
  assert.match(shelf, new RegExp(`<li><a href="/projects/${project}">On the shelf</a></li>`));
  assert.match(shelf, /<a href="\/projects">All projects<\/a>\s*<a href="\/projects\/new">Start one<\/a>/);
  sentTo(await grant("tomas", []));
  // a private project of someone else's is not named to those who are not working on it
  const [, hers] = (await read("/", "zak")).match(/<nav class="shelf" aria-labelledby="shelf-title">([\s\S]*?)<\/nav>/);
  assert.doesNotMatch(hers, /On the shelf/);
  // the list of them all is still a page, for every member, and a project leads back to it
  assert.equal((await get("/projects", "tomas")).status, 200);
  assert.match(await read(`/projects/${project}`, "tomas"), /<p class="rubric"><a href="\/projects">Projects<\/a> · /);
});

/* ------------------------------------------------- marks of who is reading */

test("every signed-in page carries its reader's mark, and the door carries none", async () => {
  const hers = await read("/corpus", "mira");
  const [, address] = hers.match(/<div class="mark" aria-hidden="true" style="background-image:url\((\/mark\/\d+-\d+-paper\.svg\?v=\d+)\)"><\/div>\s*<\/body>/);
  for (const path of ["/account", "/chat", "/projects", "/canon", "/submit", "/write", "/nowhere"])
    assert.ok((await read(path, "mira")).includes(`url(${address})`), path);
  assert.doesNotMatch(await read("/login"), /class="mark"/);
  // the parts set beside a page have none of their own: the page they are set beside has
  assert.doesNotMatch(await read("/chat?part=1", "mira"), /class="mark"/);

  // the mark names her, today, and her sign-in; it is a picture in which nothing can run, and hers alone
  const mark = await get(address, "mira");
  assert.equal(mark.status, 200);
  assert.equal(mark.headers.get("content-type"), "image/svg+xml");
  assert.equal(mark.headers.get("cache-control"), "private, max-age=86400");
  assert.match(mark.headers.get("content-security-policy"), /default-src 'none'.*sandbox/);
  const svg = await mark.text();
  const today = new Date().toISOString().slice(0, 10);
  const id = address.match(/\/mark\/(\d+)-/)[1];
  assert.equal(svg.match(/<text[^>]*>([^<]*)<\/text>/g).length, 2);
  assert.ok(svg.includes(`>mira · ${today} · ${id}</text>`));
  // too faint for the eye: a single step of a screen's brightness, which a screenshot keeps exactly
  const strength = Number(svg.match(/fill-opacity="(0\.\d+)"/)[1]);
  assert.ok(strength >= 0.004 && strength < 0.006, `drawn at ${strength}`);
  assert.doesNotMatch(svg, /<script|href=|url\(/);

  // nobody is given another's, nor one for a day yet to come, nor without signing in
  assert.equal((await get(address, "tomas")).status, 404);
  assert.equal((await get(address.replace(/-\d+-paper\.svg/, "-99999-paper.svg"), "mira")).status, 404);
  assert.equal((await get("/mark/1.svg", "mira")).status, 404);
  assert.equal(sentTo(await get(address)), `/login?next=${encodeURIComponent(address)}`);

  // on the paper page it is drawn in ink, where on the night one it is in gold; and it is
  // at another address, so that a browser which kept the ink one asks for the gold
  assert.match(svg, /fill="#3f2e28"/);
  sentTo(await post("/account/theme", "mira", { theme: "night" }));
  const byNight = address.replace("-paper.svg", "-night.svg");
  assert.ok((await read("/corpus", "mira")).includes(`url(${byNight})`));
  const gold = await (await get(byNight, "mira")).text();
  assert.match(gold, /fill="#d6c391"/);
  assert.equal(Number(gold.match(/fill-opacity="(0\.\d+)"/)[1]), strength, "and as faintly");
  sentTo(await post("/account/theme", "mira", { theme: "paper" }));
  assert.ok((await read("/corpus", "mira")).includes(`url(${address})`));
});

test("a member who asks for pages faster than anyone reads is refused for a while, and it is noted", async () => {
  const { member } = await import("../src/gate.mjs");
  const { LIMITS, paced, resetPace } = await import("../src/pace.mjs");
  const { adminLog } = await import("../src/db.mjs");
  resetPace();
  const session = auth.findSession(people.tomas.cookie.slice("session=".length));
  const asking = (path, headers = {}, method = "GET") => ({ session, req: { method, headers }, url: new URL(path, base) });
  const [{ most }] = LIMITS.pages;
  const noted = () => adminLog.latest(500).filter((entry) => entry.action === "paced" && entry.member_id === people.tomas.id).length;
  const before = noted();

  // what a page's own script asks for as it works is not reading, however much of it there is
  for (let i = 0; i < most * 2; i++) {
    member(asking("/suggest.json"));
    member(asking("/chat/1/stream", { accept: "text/event-stream" }));
    member(asking("/account/push", { accept: "application/json" }));
    member(asking("/mark/1-1-night.svg", { "sec-fetch-dest": "image" }));
    member(asking("/preview", { accept: "application/json" }, "POST"));
    member(asking("/static/forum.css", { "sec-fetch-dest": "style" }));
  }
  // as many pages as a window full of tabs coming back at once are let through
  for (let i = 0; i < most; i++) member(asking(`/p/${i + 1}`, { "sec-fetch-dest": "document" }));
  assert.equal(noted(), before);
  // the next is refused, whether a browser asks or a program that says nothing of itself
  for (const headers of [{ "sec-fetch-dest": "document" }, {}, { "sec-fetch-dest": "empty" }])
    assert.throws(
      () => member(asking("/p/1", headers)),
      (err) => err.status === 429 && /faster than anyone reads/.test(err.message) && Number(err.headers["Retry-After"]) > 0 && Number(err.headers["Retry-After"]) <= 60
    );
  // it is written down once for the admins, not once for every page refused
  assert.equal(noted(), before + 1);
  // what is not reading still goes through, so that nothing being written is lost, and so does everyone else
  member(asking("/preview", { accept: "application/json" }, "POST"));
  member({ ...asking("/p/1", { "sec-fetch-dest": "document" }), session: auth.findSession(people.mira.cookie.slice("session=".length)) });

  // a minute on the pages turn again; an hour of reading at that pace is past what the hour allows
  const start = Date.now() + 61_000;
  assert.equal(paced(people.tomas.id, "pages", start), null);
  let refused = null;
  for (let i = 0; i < LIMITS.pages[1].most && refused === null; i++) refused = paced(people.tomas.id, "pages", start + i * 500);
  assert.ok(refused > 60, "refused for the rest of the hour, not of the minute");
  // pictures are counted apart, and more freely: a page may hold many
  assert.equal(paced(people.tomas.id, "pictures", start), null);
  resetPace();
});

/* ------------------------------------------------------------ notifications */

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** posts as a page's own script does, and gives back the answer */
const ask = (path, who, fields = {}) =>
  fetch(base + path, {
    method: "POST",
    headers: { Origin: base, Accept: "application/json", Cookie: people[who].cookie },
    body: new URLSearchParams({ _csrf: people[who].csrf, ...fields }),
  });

const postNote = (id, who, fields) => post(`/p/${id}/notes`, who, fields);

/** turns notifications on for a browser signed in as `who`, subscribed at `path` of the push service */
async function subscribe(who, path, phone = device()) {
  const response = await ask("/account/push", who, { endpoint: pushBase + path, p256dh: phone.p256dh, auth: phone.auth });
  assert.equal(response.status, 201);
  return phone;
}

/** what the push service was sent for a device since `from`, read as the device would read it */
const toldTo = (path, phone, from = 0) =>
  pushed
    .slice(from)
    .filter((each) => each.path === path)
    .map((each) => ({ ...JSON.parse(open(each.body, phone)), headers: each.headers }));

test("a device that asks is told of messages and tags, sealed so that only it can read them", async () => {
  // what a browser needs is there for the asking, and says nothing of anyone
  const worker = await get("/sw.js");
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("content-type"), /^text\/javascript/);
  assert.equal(worker.headers.get("cache-control"), "no-cache");
  assert.doesNotMatch(await worker.text(), /addEventListener\("fetch"/, "it answers no requests: pages load as they always have");
  const manifest = await get("/manifest.webmanifest");
  assert.match(manifest.headers.get("content-type"), /^application\/manifest\+json/);
  const about = await manifest.json();
  assert.equal(about.display, "standalone");
  for (const icon of about.icons) assert.equal((await get(icon.src)).status, 200, icon.src);
  assert.match(await read("/login"), /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);

  // nothing is on until a member turns it on, and only a member can
  assert.equal(sentTo(await get("/account/push")), "/login?next=%2Faccount%2Fpush");
  const before = await (await get("/account/push", "tomas")).json();
  assert.equal(before.on, false);
  assert.match(await read("/account", "tomas"), /<html lang="en" data-theme="paper" data-me="\d+" data-session="\d+" data-pushed="0">/);
  assert.equal((await ask("/account/push/test", "tomas")).status, 409);

  // an address that is not a push service's is not kept: the forum is not to be made to call wherever it is told
  const phone = device();
  for (const endpoint of ["https://example.org/hook", `${base}/account`, "http://127.0.0.1:1/x", ""])
    assert.equal((await ask("/account/push", "tomas", { endpoint, p256dh: phone.p256dh, auth: phone.auth })).status, 422, endpoint);
  assert.equal((await ask("/account/push", "tomas", { endpoint: `${pushBase}/send/x`, p256dh: "nonsense", auth: phone.auth })).status, 422);
  const unasked = await post("/account/push", "tomas", { endpoint: `${pushBase}/send/x`, p256dh: phone.p256dh, auth: phone.auth }, { csrf: false });
  assert.equal(unasked.status, 403);
  assert.equal(subscriptions.of(people.tomas.id).length, 0);

  await subscribe("tomas", "/send/tomas-phone", phone);
  assert.equal((await (await get("/account/push", "tomas")).json()).on, true);
  assert.match(await read("/account", "tomas"), /data-pushed="1"/);

  // a test is sent at once, to the service's address, signed as the forum's and sealed to the device
  let from = pushed.length;
  assert.deepEqual(await (await ask("/account/push/test", "tomas")).json(), { sent: true });
  const [test] = toldTo("/send/tomas-phone", phone, from);
  assert.equal(test.title, "Gesserit");
  assert.equal(test.url, "/account#notifications");
  assert.equal(test.headers["content-encoding"], "aes128gcm");
  assert.equal(test.headers.ttl, "86400");
  const word = claimed(test.headers.authorization);
  assert.equal(word.key, before.key);
  assert.equal(word.claims.aud, pushBase);
  assert.ok(word.claims.exp > Date.now() / 1000 && word.claims.exp < Date.now() / 1000 + 24 * 60 * 60);
  assert.doesNotMatch(pushed[from].body.toString("latin1"), /Gesserit|Notifications/);
  assert.throws(() => open(pushed[from].body, device()), "another device cannot read it");

  // a message in a conversation reaches him a moment after it is said
  const room = await conversation("mira", "tomas");
  from = pushed.length;
  await sayIn(room, "mira", "Are you free on Thursday?");
  assert.equal(toldTo("/send/tomas-phone", phone, from).length, 0, "not at once: he may be looking at it");
  await pause(PUSH_DELAY + 250);
  const [said] = toldTo("/send/tomas-phone", phone, from);
  assert.deepEqual(
    { title: said.title, body: said.body, url: said.url, tag: said.tag },
    { title: "Mira Okafor", body: "Are you free on Thursday?", url: `/chat/${room}`, tag: `room-${room}` }
  );
  assert.equal(said.headers.topic, `room-${room}`);
  // she is not told of what she said herself, nor is anyone who has not asked
  assert.equal(pushed.length, from + 1);

  // what he has before him, and has read by then, he is not told of again
  from = pushed.length;
  await sayIn(room, "mira", "Never mind, I see you are here.");
  rooms.markRead(room, people.tomas.id);
  await pause(PUSH_DELAY + 250);
  assert.equal(pushed.length, from);
  // nor of a message that was taken back before the moment was up
  const taken = await sayIn(room, "mira", "Sent to the wrong person.");
  sentTo(await post(`/chat/${room}/m/${taken}/remove`, "mira"));
  await pause(PUSH_DELAY + 250);
  assert.equal(pushed.length, from);

  // a project's conversation says which project; what the forum notes there of its own accord is not sent
  const project = await startProject("mira", { title: "Told about" }, ["tomas"]);
  const talk = rooms.forProject(project).id;
  from = pushed.length;
  await sayIn(talk, "mira", "The first page is up.");
  await pause(PUSH_DELAY + 250);
  const told = toldTo("/send/tomas-phone", phone, from);
  assert.deepEqual(told.map((each) => each.title), ["Mira Okafor · Told about"]);

  // the common room is not sent unless asked for; being tagged there is
  const common = rooms.common().id;
  from = pushed.length;
  await sayIn(common, "mira", "Good evening, all.");
  await sayIn(common, "mira", "And to @tomas in particular.");
  await pause(PUSH_DELAY + 250);
  assert.deepEqual(
    toldTo("/send/tomas-phone", phone, from).map((each) => [each.title, each.body]),
    [["Mira Okafor · Everyone", "And to @tomas in particular."]]
  );

  // a tag in a margin note is sent as it is made, and leads to the note
  const article = await publish({ title: "Tagged from afar", body: "A post to hang a note on." });
  from = pushed.length;
  const note = noteId(sentTo(await postNote(article, "mira", { body: "What does @tomas make of this?" })));
  await pause(150);
  const [tag] = toldTo("/send/tomas-phone", phone, from);
  assert.deepEqual(
    { title: tag.title, body: tag.body, url: tag.url },
    { title: "Mira Okafor tagged you", body: "in a note on Tagged from afar: What does @tomas make of this?", url: `/p/${article}#note-${note}` }
  );
  // and so is one in a post, once: saving the post again does not say it again
  from = pushed.length;
  const tagging = await publish({ title: "For Tomás", body: "This one is for @tomas." }, "zak");
  sentTo(await revise(tagging, { title: "For Tomás", body: "This one is for @tomas. Reworded." }));
  await pause(150);
  assert.deepEqual(
    toldTo("/send/tomas-phone", phone, from).map((each) => [each.title, each.body, each.url]),
    [["Zak Hurst tagged you", "in For Tomás", `/p/${tagging}`]]
  );

  // what he is told of is his to choose, for all his devices: here tags only, and without the words
  assert.equal(sentTo(await post("/account/notify", "tomas", [["about", "tags"], ["about", "nonsense"]])), "/account?done=notify#notifications");
  assert.equal(users.byId(people.tomas.id).notify, "tags");
  from = pushed.length;
  await sayIn(room, "mira", "Not sent to his telephone.");
  const quiet = noteId(sentTo(await postNote(article, "mira", { body: "A second word for @tomas, kept off his locked screen." })));
  await pause(PUSH_DELAY + 250);
  assert.deepEqual(
    toldTo("/send/tomas-phone", phone, from).map((each) => [each.title, each.body, each.url]),
    [["Mira Okafor tagged you", "in a note on Tagged from afar", `/p/${article}#note-${quiet}`]]
  );
  sentTo(await post("/account/notify", "tomas", [["about", "direct"], ["about", "project"], ["about", "tags"], ["about", "words"]]));
});

test("a device is told nothing once it is signed out, turned off, or gone", async () => {
  const room = await conversation("mira", "tomas");
  const quiet = async (path, phone) => {
    const from = pushed.length;
    await sayIn(room, "mira", "Is anyone told of this?");
    await pause(PUSH_DELAY + 250);
    return toldTo(path, phone, from).length === 0;
  };

  // a second browser of his, with a sign-in of its own
  const token = auth.createSession(people.tomas.id);
  people.laptop = { id: people.tomas.id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  const laptop = await subscribe("laptop", "/send/tomas-laptop");
  assert.equal(await quiet("/send/tomas-laptop", laptop), false);
  assert.equal(subscriptions.of(people.tomas.id).length, 2);
  // a browser has one subscription: subscribing again takes the place of the first
  const again = await subscribe("laptop", "/send/tomas-laptop-2");
  assert.equal(subscriptions.of(people.tomas.id).length, 2);
  assert.equal(await quiet("/send/tomas-laptop", laptop), true);
  assert.equal(await quiet("/send/tomas-laptop-2", again), false);

  // from one device he can turn another off; not someone else's
  const [{ id }] = subscriptions.of(people.tomas.id).filter((each) => each.session_hash === auth.findSession(token).tokenHash);
  assert.equal((await post(`/account/push/${id}/remove`, "mira")).status, 404);

  assert.equal(sentTo(await post(`/account/push/${id}/remove`, "tomas")), "/account?done=device#notifications");
  assert.equal(await quiet("/send/tomas-laptop-2", again), true);

  // signing out ends it with the session, and so does being signed out from elsewhere
  const back = await subscribe("laptop", "/send/tomas-laptop-3");
  sentTo(await post("/logout", "laptop"));
  assert.equal(subscriptions.of(people.tomas.id).length, 1);
  assert.equal(await quiet("/send/tomas-laptop-3", back), true);

  // a session that has run out is told nothing, even before it is swept away
  const old = auth.createSession(people.tomas.id);
  people.old = { id: people.tomas.id, cookie: `session=${old}`, csrf: auth.findSession(old).csrf };
  const stale = await subscribe("old", "/send/tomas-old");
  db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run("2000-01-01T00:00:00.000Z", auth.findSession(old)?.tokenHash ?? "");
  assert.equal(await quiet("/send/tomas-old", stale), true);
  auth.sweepSessions();
  assert.equal(subscriptions.of(people.tomas.id).length, 1);

  // a subscription the push service says has ended is forgotten
  const other = auth.createSession(people.mira.id);
  people.tablet = { id: people.mira.id, cookie: `session=${other}`, csrf: auth.findSession(other).csrf };
  await subscribe("tablet", "/gone/mira-tablet");
  assert.equal(subscriptions.of(people.mira.id).length, 1);
  assert.equal((await ask("/account/push/test", "tablet")).status, 502);
  assert.equal(subscriptions.of(people.mira.id).length, 0);

  // turning it off on the device itself
  await subscribe("tablet", "/send/mira-tablet");
  assert.deepEqual(await (await ask("/account/push/off", "tablet")).json(), { on: false });
  assert.equal(subscriptions.of(people.mira.id).length, 0);

  // a member who has been removed is told nothing
  const kit = await newcomer("kit", "Kit Marlowe");
  const pocket = await subscribe("kit", "/send/kit-phone");
  const theirs = await conversation("mira", "kit");
  users.setActive(kit.id, false);
  const from = pushed.length;
  await sayIn(theirs, "mira", "Are you still there?");
  await pause(PUSH_DELAY + 250);
  assert.equal(toldTo("/send/kit-phone", pocket, from).length, 0);
});

test("a page that is open on a room is sent what is said there as it is said", async () => {
  const room = await conversation("mira", "tomas");
  const earlier = await sayIn(room, "mira", "Before he was listening.");

  /** opens the connection a page keeps, and reads from it */
  async function listenTo(path, headers = {}) {
    const stop = new AbortController();
    const stream = await fetch(base + path, { headers: { Cookie: people.tomas.cookie, ...headers }, signal: stop.signal });
    assert.equal(stream.status, 200);
    assert.match(stream.headers.get("content-type"), /^text\/event-stream/);
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    const line = { heard: "", stop: () => stop.abort() };
    /** reads on until what has come in holds `pattern` */
    line.hear = async (pattern) => {
      const deadline = Date.now() + 5000;
      while (!pattern.test(line.heard)) {
        assert.ok(Date.now() < deadline, `nothing like ${pattern} was heard in: ${line.heard}`);
        const { value, done } = await reader.read();
        assert.equal(done, false, "the connection was closed");
        line.heard += decoder.decode(value, { stream: true });
      }
    };
    return line;
  }

  const line = await listenTo(`/chat/${room}/stream?after=${earlier}`);
  const id = await sayIn(room, "mira", "Can you hear this?");
  await line.hear(/Can you hear this\?/);
  assert.match(line.heard, new RegExp(`id: ${id}\\nevent: said\\ndata: \\{"id":${id},"html":"<li class=\\\\"say\\\\"`));
  // only what came after the message the page said it had
  assert.doesNotMatch(line.heard, /Before he was listening/);
  // it is drawn for the one listening: he is not offered the removing of her message
  assert.doesNotMatch(line.heard, /remove/);

  sentTo(await post(`/chat/${room}/m/${id}/remove`, "mira"));
  await line.hear(/event: removed/);
  assert.match(line.heard, new RegExp(`event: removed\\ndata: \\{"id":${id},"html":"<li class=\\\\"say say--gone\\\\"`));
  line.stop();

  // a page that comes back after a break says what it had last, and is sent what it missed
  const missed = await sayIn(room, "mira", "Said while he was away.");
  const again = await listenTo(`/chat/${room}/stream`, { "Last-Event-ID": String(id) });
  await again.hear(/Said while he was away\./);
  assert.match(again.heard, new RegExp(`id: ${missed}\\n`));
  assert.doesNotMatch(again.heard, /Before he was listening|say--gone/);

  // someone signed out stops being sent anything: the connection is closed on them
  const token = auth.createSession(people.tomas.id);
  const brief = new AbortController();
  const stream = await fetch(`${base}/chat/${room}/stream?after=${missed}`, { headers: { Cookie: `session=${token}` }, signal: brief.signal });
  const reader = stream.body.getReader();
  await reader.read();
  auth.destroySession(auth.findSession(token).tokenHash);
  await sayIn(room, "mira", "Not for a session that has ended.");
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += decoder.decode(value, { stream: true });
  }
  assert.doesNotMatch(rest, /Not for a session that has ended/);
  await again.hear(/Not for a session that has ended\./);
  again.stop();
});

test("a long conversation shows its latest messages, and leads back to the earlier ones", async () => {
  const room = await conversation("tomas", "zak");
  for (let i = 1; i <= 64; i++) messages.create({ roomId: room, userId: people.tomas.id, body: `Message number ${i}.` });
  const latest = await read(`/chat/${room}`, "zak");
  assert.match(latest, /Message number 64\./);
  assert.match(latest, /Message number 5\./);
  assert.doesNotMatch(latest, /Message number 4\./);
  const back = latest.match(new RegExp(`href="(/chat/${room}\\?before=\\d+)">Earlier messages`));
  assert.ok(back, "there is a way back to earlier messages");

  const earlier = await read(back[1], "zak");
  assert.match(earlier, /Message number 1\./);
  assert.match(earlier, /Message number 4\./);
  assert.doesNotMatch(earlier, /Message number 5\./);
  assert.doesNotMatch(earlier, /Earlier messages/);
  // looking back is reading, not writing: no box, and nothing live
  assert.doesNotMatch(earlier, /data-chat|data-live/);
});

/* ------------------------------------------- the door, and what guards it */

/** someone new, signed in, for the tests that would otherwise disturb the others */
async function newcomer(username, name, role = "member") {
  const id = users.create({ username, name, role, shell: "core", passwordHash: await auth.hashPassword(`${username}-password`) });
  const token = auth.createSession(id, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15");
  people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  return people[username];
}

/** sends a request exactly as written, which fetch will not do, and gives back the status line */
function raw(request) {
  const { port } = new URL(base);
  return new Promise((done, fail) => {
    const socket = connect(Number(port), "127.0.0.1", () => socket.write(request));
    let heard = "";
    socket.on("data", (chunk) => (heard += chunk));
    socket.on("end", () => done(heard.split("\r\n")[0]));
    socket.on("error", fail);
  });
}

test("an address that cannot be read is turned away, and the server is still there afterwards", async () => {
  const ask = (target) => raw(`GET ${target} HTTP/1.1\r\nHost: forum\r\nConnection: close\r\n\r\n`);
  assert.match(await ask("http://["), /^HTTP\/1\.1 400 /);
  assert.match(await ask("//["), /^HTTP\/1\.1 (302|404) /, "a doubled slash is not the name of another site");
  assert.match(await ask("/%"), /^HTTP\/1\.1 (302|404) /);
  assert.match(await ask("//evil.example/login"), /^HTTP\/1\.1 (302|404) /, "nor is it sent on to one");
  assert.equal((await get("/login")).status, 200);
});

test("every page says what a browser may do with it, and asks nothing of any other site", async () => {
  const page = await get("/", "mira");
  const policy = page.headers.get("content-security-policy");
  for (const part of ["default-src 'self'", "script-src 'self'", "font-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'"])
    assert.ok(policy.includes(part), `the policy has ${part}`);
  assert.doesNotMatch(policy, /googleapis|gstatic|unsafe-eval/);
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/);
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  assert.equal(page.headers.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(page.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(page.headers.get("referrer-policy"), "same-origin");
  assert.match(page.headers.get("permissions-policy"), /camera=\(\)/);
  assert.match(page.headers.get("cache-control"), /no-store/);
  assert.doesNotMatch(await page.text(), /fonts\.googleapis|fonts\.gstatic/, "the typeface is served from here");

  // the door itself is as guarded as what is behind it
  const door = await get("/login");
  assert.equal(door.headers.get("x-frame-options"), "DENY");
  const sheet = (await door.text()).match(/href="(\/assets\/fonts\/eb-garamond\.css[^"]*)"/);
  assert.ok(sheet, "the sign-in page uses the typeface kept here");

  const faces = await get(sheet[1]);
  assert.equal(faces.status, 200);
  assert.match(faces.headers.get("content-type"), /^text\/css/);
  assert.equal(faces.headers.get("x-content-type-options"), "nosniff");
  const font = await get("/assets/fonts/EBGaramond-Roman-latin.woff2");
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/woff2");
  assert.deepEqual([...new Uint8Array(await font.arrayBuffer()).slice(0, 4)], [0x77, 0x4f, 0x46, 0x32], "wOF2");
  for (const path of ["/assets/fonts/..%2F..%2Fserver%2Fserver.mjs", "/assets/fonts/%2e%2e%2f%2e%2e%2fCNAME", "/assets/fonts/nothing.woff2"])
    assert.equal((await get(path)).status, 404, path);
});

test("a form sent from a page on another site is refused, whatever it carries", async () => {
  const id = await publish({ title: "Not to be written on from outside", body: "A post." });
  const written = () => db.prepare("SELECT COUNT(*) AS n FROM notes WHERE post_id = ?").get(id).n;
  const from = (site, origin = base) =>
    fetch(`${base}/p/${id}/notes`, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: origin, Cookie: people.mira.cookie, ...(site ? { "Sec-Fetch-Site": site } : {}) },
      body: new URLSearchParams({ _csrf: people.mira.csrf, body: `Sent from ${site || "nowhere it says"}.` }),
    });
  assert.equal((await from("cross-site")).status, 403);
  assert.equal((await from("same-site")).status, 403, "another part of the same domain is another site");
  assert.equal((await from("same-origin", "https://evil.example")).status, 403);
  assert.equal(written(), 0);
  sentTo(await from("same-origin"));
  sentTo(await from("none"));
  sentTo(await from(null));
  assert.equal(written(), 3);
});

test("guessing at a password is cut off for that name, and a right guess afterwards is not let in", async () => {
  await newcomer("guessed", "Gus Guessed");
  const tryWith = (password, username = "guessed") => post("/login", null, { username, password });
  for (let i = 0; i < 8; i++) assert.equal((await tryWith(`wrong-${i}`)).status, 401);
  const shut = await tryWith("guessed-password");
  assert.equal(shut.status, 429);
  assert.equal(shut.headers.get("set-cookie"), null);
  assert.match(await shut.text(), /Too many attempts\. Wait a quarter of an hour and try again\./);
  // nobody else is kept out by it
  sentTo(await tryWith("tomas-password", "tomas"));
  // a password too long to be one is not weighed at all
  assert.equal((await tryWith("x".repeat(5000), "tomas")).status, 401);
});

test("a new password has to be worth having, and changing it signs the member out everywhere else", async () => {
  const lena = await newcomer("lena", "Lena Brandt");
  const elsewhere = `session=${auth.createSession(lena.id)}`;
  const change = (current, password) => post("/account/password", "lena", { current, password });
  const refused = async (current, password, saying) => {
    const response = await change(current, password);
    assert.equal(response.status, 422, password);
    assert.match(await response.text(), saying);
  };
  await refused("not-it", "a perfectly good one", /That is not your current password\./);
  await refused("lena-password", "short", /A new password needs at least 10 characters\./);
  await refused("lena-password", "aaaaaaaaaaaaaa", /the same few characters over again/);
  await refused("lena-password", "Password1234", /among the first anyone would try/);
  await refused("lena-password", "lena.brandt.99", /made of your own name/);
  await refused("lena-password", "lena-password", /That is the password you have now\./);
  assert.equal((await post("/account/password", "lena", { current: "lena-password", password: "a perfectly good one" }, { csrf: false })).status, 403);
  assert.equal((await fetch(base + "/account", { redirect: "manual", headers: { Cookie: elsewhere } })).status, 200, "nothing has changed yet");

  assert.equal(sentTo(await change("lena-password", "a perfectly good one")), "/account?done=password");
  assert.match(await read("/account?done=password", "lena"), /Your password has been changed, and you have been signed out everywhere else\./);
  assert.equal(sentTo(await fetch(base + "/account", { redirect: "manual", headers: { Cookie: elsewhere } })), "/login?next=%2Faccount");
  assert.equal((await post("/login", null, { username: "lena", password: "lena-password" })).status, 401);
  sentTo(await post("/login", null, { username: "lena", password: "a perfectly good one" }));
  // what a page is told to say comes from a short list, not from its address
  assert.doesNotMatch(await read("/account?done=<b>anything</b>", "lena"), /anything/);
});

test("the pages are paper for a member until they choose the night, and the door is always paper", async () => {
  const ada = await newcomer("ada", "Ada Morrow");
  const light = await read("/corpus", "ada");
  assert.match(light, /<html lang="en" data-theme="paper" data-me="\d+" data-session="\d+" data-pushed="0">/);
  assert.match(light, /<meta name="theme-color" content="#efe3cc"/);
  assert.match(light, /<meta name="color-scheme" content="light"/);
  const account = await read("/account", "ada");
  const chosen = (look, pressed) => new RegExp(`class="look look--${look}"\\s+type="submit"\\s+name="theme"\\s+value="${look}"\\s+aria-pressed="${pressed}"`);
  assert.match(account, chosen("paper", true));
  assert.match(account, chosen("night", false));
  assert.ok(account.indexOf('value="paper"') < account.indexOf('value="night"'), "the paper is offered first");

  assert.equal((await post("/account/theme", "ada", { theme: "night" }, { csrf: false })).status, 403);
  assert.equal((await post("/account/theme", "ada", { theme: "neon" })).status, 400);
  assert.equal(sentTo(await post("/account/theme", "ada", { theme: "night" })), "/account#lighting");
  const dark = await read("/write-is-at-the-root", "ada");
  assert.match(dark, /<html lang="en" data-theme="night" data-me="\d+" data-session="\d+" data-pushed="0">/, "even the page for what is not there");
  assert.match(await read("/corpus", "ada"), /<meta name="theme-color" content="#0b0a08"/);
  assert.match(await read("/corpus", "ada"), /<meta name="color-scheme" content="dark"/);
  assert.match(await read("/account", "ada"), chosen("night", true));
  assert.equal(users.byId(ada.id).theme, "night");
  assert.match(await read("/corpus", "mira"), /data-theme="paper"/, "it is each member's own choice");

  assert.match(await read("/login"), /<html lang="en" data-theme="paper">/);
  sentTo(await post("/account/theme", "ada", { theme: "paper" }));
  assert.match(await read("/corpus", "ada"), /data-theme="paper"/);
});

test("preferences are the lighting of the pages, the screen name, the password and what a member is told of", async () => {
  assert.equal(sentTo(await get("/account")), "/login?next=%2Faccount");
  for (const who of ["mira", "zak"]) {
    const page = await read("/account", who);
    assert.match(page, /<title>Preferences · Gesserit<\/title>/);
    assert.match(page, /<h1 class="page-title page-title--preferences">Preferences<\/h1>/);
    assert.deepEqual(
      [...page.matchAll(/<h2 class="section-title"[^>]*>([^<]+)<\/h2>/g)].map((found) => found[1]),
      ["Lighting", "Screen name", "Change password", "Notifications (TBD)"]
    );
    assert.match(page, /<form class="looks" method="post" action="\/account\/theme">/);
    // each lighting is a leaf of itself with its name beside it: which is chosen is shown by its frame, and nothing is said of either
    assert.deepEqual([...page.matchAll(/<span class="look__name">([^<]*)<\/span>/g)].map((found) => found[1]), ["Light", "Night"]);
    assert.equal(page.match(/aria-pressed="true"/g).length, 1);
    assert.doesNotMatch(page, /Chosen|look__says|Ink on paper|Gold on black/);
    // under the heading that says it is the password, neither box nor the button says the word again
    assert.match(page, /<label for="current">Current<\/label>[\s\S]*<label for="new-password">New<\/label>[\s\S]*?<button class="button button--small" type="submit">Change<\/button>/);
    assert.doesNotMatch(page, /Current password|New password|>Change password<\/button>/);
    // what a member is told of: every new piece, unless they say otherwise, and every change to the corpus if they ask
    assert.deepEqual(
      [...page.matchAll(/<label class="check"\s*><input type="checkbox" name="texts" value="(\w+)"\s*(checked)?\s*\/>\s*<span>([^<]+)<\/span><\/label/g)].map((found) => found.slice(1)),
      [
        ["pieces", "checked", "New Pieces"],
        ["corpus", undefined, "All additions, including Foundations"],
      ]
    );
    // they are set as the boxes on a work's form are, and everything on the page is in one block that keeps to part of its width
    assert.match(page, /<div class="preferences">\s*<h2 class="section-title" id="lighting">Lighting<\/h2>/);
    assert.match(page, /<h2 class="section-title" id="notifications">Notifications \(TBD\)<\/h2>\s*<form class="form form--small" method="post" action="\/account\/texts">[\s\S]*?<div class="checks">/);
    // nothing under the screen name says what one is
    assert.doesNotMatch(page, /What you sign in with|class="hint"|class="grant|form--narrow/);
    // the way to save them is at the foot of them, to the right; and nothing is said of a number there is not
    assert.match(page, /<p class="form__end"><button class="button button--small" type="submit">Save<\/button><\/p>\s*<\/form>/);
    assert.doesNotMatch(page, /There is no number for you here|Sent as a text/);
    // none of what stood here before, and nowhere the word for what a screen name was called
    assert.doesNotMatch(
      page,
      /Kept with your account|At least \d+ characters|class="places"|signed in as|data-notify|Where you are signed in|\/account\/sessions|Your page|\/members|How the pages look|[Uu]sername</
    );
  }
  // where a member was signed in was shown here, and ended from here: neither is any more
  const sam = await newcomer("sam", "Sam Oduya");
  const phone = auth.createSession(sam.id, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)");
  assert.equal((await post(`/account/sessions/${auth.findSession(phone).id}/end`, "sam")).status, 404);
  assert.equal((await post("/account/sessions/end", "sam")).status, 404);
  assert.ok(auth.findSession(phone), "it is still signed in");
});

test("the members stand in the order an admin puts them in, with the main admin pinned first", async () => {
  const rows = async (who = "zak") => [...(await read("/invitations", who)).split('id="invited"')[0].matchAll(/<tr data-id="(\d+)"/g)].map((found) => Number(found[1]));
  const main = users.main();
  const list = await read("/invitations", "zak");
  // the main admin stands first, in a body of their own outside the order of the rest, with a pin where the others have a handle;
  // nobody is pinned or unpinned from here
  assert.match(list, new RegExp(`<tbody class="ledger__pinned"><tr data-id="${main.id}"`));
  const pinned = list.match(/<tbody class="ledger__pinned">[\s\S]*?<\/tbody>/)[0];
  assert.equal(pinned.match(/<tr /g).length, 1);
  assert.match(pinned, /<td class="ledger__move">\s*<span class="ledger__pin" title="[^"]+">[\s\S]*?<span class="visually-hidden">Pinned<\/span>/);
  assert.doesNotMatch(pinned, /data-grip/);
  assert.doesNotMatch(list, /\/pin"|>Pin<|>Unpin</);
  assert.equal((await rows())[0], main.id);
  // every other member has a handle, and the page has the form the order is sent with and the script that moves the rows
  assert.match(list, /<tbody data-order>/);
  assert.match(list, new RegExp(`<tr data-id="${people.mira.id}" class="">\\s*<td class="ledger__move">\\s*<button class="ledger__grip" type="button" data-grip aria-label="Move Mira Okafor: drag it, or use the arrow keys" hidden>`));
  assert.match(list, /<form method="post" action="\/members\/order" data-order-form hidden>/);
  assert.match(list, /<script src="\/static\/scribe\.js\?v=\w+" defer><\/script>/);

  // the rest are put in whatever order an admin says, and stay in it
  const before = (await rows()).slice(1);
  assert.ok(before.length >= 2);
  const arrange = (ids, who = "zak", how) => post("/members/order", who, { ids: ids.join(" ") }, how);
  const turned = [...before].reverse();
  assert.equal(sentTo(await arrange(turned)), "/invitations");
  assert.deepEqual(await rows(), [main.id, ...turned]);
  // wherever the main admin is put among them, they are first
  sentTo(await arrange([...before, main.id]));
  assert.deepEqual(await rows(), [main.id, ...before]);
  // to the script that sends it as a row is let go, the answer is a word
  const quiet = await fetch(base + "/members/order", {
    method: "POST",
    redirect: "manual",
    headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
    body: new URLSearchParams({ _csrf: people.zak.csrf, ids: turned.join(" ") }),
  });
  assert.deepEqual([quiet.status, await quiet.json()], [200, { ok: true }]);
  assert.deepEqual(await rows(), [main.id, ...turned]);
  // someone new comes in at the foot
  const una = await newcomer("una", "Una Marsh");
  assert.deepEqual(await rows(), [main.id, ...turned, una.id]);
  // nobody is added, removed or changed by it: only where each stands
  const count = users.count();
  sentTo(await arrange([una.id, ...before]));
  assert.deepEqual(await rows(), [main.id, una.id, ...before]);
  assert.equal(users.count(), count);

  // it is the admins' to do, and takes the ids of members and nothing else
  assert.equal((await arrange(before, "mira")).status, 403);
  assert.equal((await arrange(before, "zak", { csrf: false })).status, 403);
  for (const ids of [[], ["x"], [before[0], before[0]], ["1;drop"], ["-1"]]) assert.equal((await arrange(ids)).status, 400, String(ids));
  assert.deepEqual(await rows(), [main.id, una.id, ...before]);
  // a sub-admin who manages the members sees them in that order, and is given nothing to move them with
  users.setPermissions(people.mira.id, ["members"]);
  try {
    const hers = await read("/invitations", "mira");
    assert.doesNotMatch(hers, /data-grip|data-order|\/members\/order|ledger__move|scribe\.js/);
    assert.deepEqual(await rows("mira"), [main.id, una.id, ...before]);
    assert.equal((await arrange(before, "mira")).status, 403);
  } finally {
    users.setPermissions(people.mira.id, []);
  }
});

test("a member chooses the screen name they sign in with and are tagged by, and an admin can set anyone's, with their name, number and role", async () => {
  const nell = await newcomer("nell", "Nell Ashby");
  const page = await read("/account", "nell");
  assert.match(page, /<form class="form form--small password" method="post" action="\/account\/name#screen-name">[\s\S]*?<input\s+id="username"\s+name="username"\s+value="nell"/);

  // it is letters, digits, dots, dashes and underscores, from two to thirty-two of them, and nobody else's, however that is capitalised
  for (const [username, said] of [
    ["n", /A screen name is 2 to 32 letters/],
    ["nell ashby", /A screen name is 2 to 32 letters/],
    ["nell@ashby", /A screen name is 2 to 32 letters/],
    ["x".repeat(33), /A screen name is 2 to 32 letters/],
    ["mira", /That screen name is taken/],
    ["MIRA", /That screen name is taken/],
  ]) {
    const refused = await post("/account/name", "nell", { username });
    assert.equal(refused.status, 422, username);
    assert.match(await refused.text(), said, username);
  }
  assert.equal((await post("/account/name", "nell", { username: "Sister.Nell" }, { csrf: false })).status, 403);
  assert.equal(sentTo(await post("/account/name", null, { username: "Sister.Nell" })), "/login");
  assert.equal(users.byId(nell.id).username, "nell");

  // changed, it is what she signs in with and where her page is; she is still signed in, and the old one is nobody's
  assert.equal(sentTo(await post("/account/name", "nell", { username: "Sister.Nell" })), "/account?done=name");
  assert.equal(users.byId(nell.id).username, "Sister.Nell");
  assert.match(await read("/account?done=name", "nell"), /class="notice notice--ok"[^>]*>[^<]*screen name/i);
  assert.equal((await get("/m/Sister.Nell", "mira")).status, 200);
  assert.equal((await get("/m/nell", "mira")).status, 404);
  assert.equal((await post("/login", null, { username: "nell", password: "nell-password" })).status, 401);
  assert.equal(sentTo(await post("/login", null, { username: "sister.nell", password: "nell-password" })), "/");
  // the same one again is no change, and nothing is the matter with it
  assert.equal(sentTo(await post("/account/name", "nell", { username: "Sister.Nell" })), "/account?done=name");

  // an admin has the way to change a member's name and screen name from the list, and nobody else has
  const edit = `/members/${nell.id}/edit`;
  assert.match(await read("/invitations", "zak"), new RegExp(`<a class="link" href="${edit}">Edit</a>`));
  for (const who of ["mira", "nell"]) {
    assert.equal((await get(edit, who)).status, 403, who);
    assert.equal((await post(edit, who, { name: "Mine", username: "mine" })).status, 403, who);
  }
  const form = await read(edit, "zak");
  assert.match(form, /<a href="\/invitations" aria-current="true">Member Log<\/a>/);
  assert.match(form, /<h1 class="page-title">Nell Ashby<\/h1>/);
  assert.match(form, /<input id="name" name="name" value="Nell Ashby"/);
  assert.match(form, /<label for="username">Screen name<\/label>[\s\S]*?value="Sister\.Nell"/);
  // five things are asked, each by a word, the last of them what the admins have noted of her, and nothing is explained
  assert.deepEqual([...form.matchAll(/<label class="" for="\w+">([^<]+)<\/label>|<label for="\w+">([^<]+)<\/label>/g)].map((found) => found[1] ?? found[2]), ["Name", "Screen name", "Phone number", "Role", "Notes"]);
  assert.match(form, /<label for="number">Phone number<\/label>\s*<input id="number" name="number" value=""/);
  assert.match(form, /<div class="role role--field">\s*<label class="" for="role">Role<\/label>\s*<span class="role__fields">\s*<select id="role" name="role" data-role>/);
  assert.doesNotMatch(form, /class="hint"|class="rubric"|What they sign in with|cannot be kept/);
  assert.match(form, /<div class="compose__actions">\s*<button class="button button--small" type="submit">Save<\/button>\s*<a class="compose__cancel" href="\/invitations">Cancel<\/a>/);
  for (const [fields, said] of [
    [{ name: " ", username: "nell" }, /Give their name/],
    [{ name: "Nell Ashby", username: "tomas" }, /That screen name is taken/],
    [{ name: "Nell Ashby", username: "no spaces" }, /A screen name is 2 to 32 letters/],
  ]) {
    const refused = await post(edit, "zak", fields);
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), said);
  }
  assert.equal(sentTo(await post(edit, "zak", { name: "Eleanor  Ashby", username: "ReverendNell" })), "/invitations?done=saved");
  assert.deepEqual([users.byId(nell.id).name, users.byId(nell.id).username], ["Eleanor Ashby", "ReverendNell"]);
  assert.match(await read("/invitations", "zak"), /<strong><a href="\/m\/ReverendNell">Eleanor Ashby<\/a><\/strong/);
  assert.equal((await get("/account", "nell")).status, 200, "she is still signed in");
  assert.equal((await get("/members/999999/edit", "zak")).status, 404);

  // their role is chosen there too, from those there are, or typed as a new one; a form that says nothing of it leaves it
  const fields = { name: "Eleanor Ashby", username: "ReverendNell" };
  assert.equal(sentTo(await post(edit, "zak", { ...fields, role: "Reverend Mother" })), "/invitations?done=saved");
  assert.equal(users.byId(nell.id).title, "Reverend Mother");
  assert.match(await read(edit, "zak"), /<option value="Reverend Mother" selected>Reverend Mother<\/option>/);
  sentTo(await post(edit, "zak", fields));
  assert.equal(users.byId(nell.id).title, "Reverend Mother", "a form that does not ask leaves it");
  sentTo(await post(edit, "zak", { ...fields, role: "+", new_role: "" }));
  assert.equal(users.byId(nell.id).title, "Reverend Mother", "and so does a new role that was never typed");
  sentTo(await post(edit, "zak", { ...fields, role: "+", new_role: "Keeper of the Lamp" }));
  assert.equal(users.byId(nell.id).title, "Keeper of the Lamp");
  assert.match(await read("/invitations", "zak"), /<option value="Keeper of the Lamp"/, "a role someone holds is offered from then on");
  sentTo(await post(edit, "zak", { ...fields, role: "" }));
  assert.equal(users.byId(nell.id).title, null, "and it can be taken away");
  // what is the matter with one thing keeps the rest from being saved
  assert.equal((await post(edit, "zak", { name: " ", username: "ReverendNell", role: "Reverend Mother" })).status, 422);
  assert.equal(users.byId(nell.id).title, null);

  // another admin may change anyone's line, the main admin's among them and their own; what makes someone the main admin is not on it
  await newcomer("orla", "Orla Finch", "admin");
  const main = users.main();
  const theirs = await read(`/members/${main.id}/edit`, "orla");
  assert.match(theirs, new RegExp(`<input id="name" name="name" value="${main.name}"`));
  assert.equal(sentTo(await post(`/members/${main.id}/edit`, "orla", { name: main.name, username: main.username, role: "Reverend Mother" })), "/invitations?done=saved");
  assert.deepEqual([users.byId(main.id).name, users.byId(main.id).username, users.byId(main.id).title], [main.name, main.username, "Reverend Mother"]);
  assert.equal(users.main().id, main.id, "who the main admin is has not changed");
  sentTo(await post(`/members/${main.id}/edit`, "orla", { name: main.name, username: main.username, role: main.title || "" }));
  assert.equal((await get(`/members/${people.orla.id}/edit`, "orla")).status, 200);
  assert.equal(sentTo(await post(`/members/${nell.id}/edit`, "orla", { name: "Nell Ashby", username: "nell" })), "/invitations?done=saved");

  // what the admins note of her is the last and largest thing on the page: kept as it was typed, for the admins alone
  assert.match(await read(edit, "zak"), /<label for="notes">Notes<\/label>\s*<textarea class="sheet-form__notes" id="notes" name="notes" rows="5" maxlength="20000"><\/textarea>/);
  const line = { name: "Nell Ashby", username: "nell" };
  const noted = "Came by way of the reading group.\n\nAsks after <the> second essay & its sources.";
  assert.equal(sentTo(await post(edit, "zak", { ...line, notes: `  ${noted}\n` })), "/invitations?done=saved");
  assert.equal(users.notes(nell.id), noted);
  assert.match(await read(edit, "orla"), /name="notes" rows="5" maxlength="20000">Came by way of the reading group\.\n\nAsks after &lt;the&gt; second essay &amp; its sources\.<\/textarea>/);
  // a form that says nothing of them leaves them as they are, as does anything else that changes her line
  sentTo(await post(edit, "zak", { ...line, role: "Reverend Mother" }));
  assert.equal(users.notes(nell.id), noted);
  // too long, they are not kept, and what was typed is given back to be cut
  const long = await post(edit, "zak", { ...line, notes: "n".repeat(20001) });
  assert.equal(long.status, 422);
  assert.match(await long.text(), /Keep the notes under 20000 characters\./);
  assert.equal(users.notes(nell.id), noted);
  // they are nowhere but on that page: not in the log, not on her profile, not on her own preferences
  for (const [path, who] of [["/invitations", "zak"], ["/m/nell", "zak"], ["/m/nell", "mira"], ["/account", "nell"]])
    assert.doesNotMatch(await read(path, who), /reading group/, `${path} as ${who}`);
  // emptied, nothing is noted
  sentTo(await post(edit, "zak", { ...line, notes: "" }));
  assert.equal(users.notes(nell.id), "");

  // her screen name is also typed over where it stands in the log, and saved as it is left: the answer says what is shown
  // from then on, or what is the matter, in which case nothing is changed
  const cell = (path, fields, who = "zak") =>
    fetch(base + path, {
      method: "POST",
      headers: { Origin: base, Cookie: people[who].cookie, Accept: "application/json" },
      body: new URLSearchParams({ ...fields, _csrf: people[who].csrf }),
    });
  const typed = await cell(`/members/${nell.id}/username`, { username: "Nell.A" });
  assert.equal(typed.status, 200);
  assert.deepEqual(await typed.json(), { ok: true, value: "Nell.A", shown: "Nell.A" });
  assert.equal(users.byId(nell.id).username, "Nell.A");
  assert.equal((await get("/account", "nell")).status, 200, "she is still signed in");
  for (const [username, error] of [["no spaces", /letters|characters/i], ["mira", /taken/]]) {
    const refused = await cell(`/members/${nell.id}/username`, { username });
    assert.equal(refused.status, 422, username);
    assert.match((await refused.json()).error, error);
  }
  assert.equal(users.byId(nell.id).username, "Nell.A");
  // it is an admin's to do, and nobody else's
  assert.equal((await cell(`/members/${nell.id}/username`, { username: "mine" }, "mira")).status, 403);
  assert.equal((await cell("/members/999999/username", { username: "nobody" })).status, 404);
  assert.equal((await cell(`/members/${nell.id}/username`, { username: "nell" })).status, 200);
});

test("one member cannot hold more than a dozen connections open on conversations", async () => {
  const kai = await newcomer("kai", "Kai Renner");
  const common = rooms.common().id;
  const stops = [];
  const open = async () => {
    const stop = new AbortController();
    stops.push(stop);
    return fetch(`${base}/chat/${common}/stream`, { headers: { Cookie: kai.cookie }, signal: stop.signal });
  };
  try {
    for (let i = 0; i < 12; i++) assert.equal((await open()).status, 200);
    const over = await open();
    assert.equal(over.status, 429);
    await over.text();
    // it is counted by member: someone else is still heard
    const other = new AbortController();
    stops.push(other);
    const theirs = await fetch(`${base}/chat/${common}/stream`, { headers: { Cookie: people.mira.cookie }, signal: other.signal });
    assert.equal(theirs.status, 200);
  } finally {
    for (const stop of stops) stop.abort();
  }
  // and once some are closed there is room again
  const deadline = Date.now() + 3000;
  for (;;) {
    const stop = new AbortController();
    const again = await fetch(`${base}/chat/${common}/stream`, { headers: { Cookie: kai.cookie }, signal: stop.signal });
    stop.abort();
    if (again.status === 200) break;
    assert.ok(Date.now() < deadline, "closed connections are not counted against him for ever");
    await new Promise((done) => setTimeout(done, 50));
  }
});

/* --------------------------------------------------------------- searching */

test("a search finds what the member asking could read anyway, and nothing else", async () => {
  const find = async (q, who = "tomas") => read(`/search?q=${encodeURIComponent(q)}`, who);
  assert.equal(sentTo(await get("/search?q=quince")), "/login?next=%2Fsearch%3Fq%3Dquince");
  // the box to search from is on the page the corpus is kept from; what it finds is any member's to ask for
  assert.match(await read("/", "zak"), /<form class="search" action="\/search" method="get" role="search">/);

  const article = await publish({ title: "On the quince", body: "A hard fruit, and *fragrant*; the medlar is softer. It costs 100% more." });
  const other = await publish({ title: "Orchards", body: "Where the Quince grows beside the pear, and the wall is warm." });
  const draft = Number(sentTo(await post("/write", "zak", { status: "draft", title: "Quince, unfinished", body: "Not yet." })).match(/\d+/)[0]);
  const kept = noteId(sentTo(await post(`/p/${article}/notes`, "mira", { body: "My grandmother made quince paste." })));
  const gone = noteId(sentTo(await post(`/p/${article}/notes`, "mira", { body: "A quince remark I regret." })));
  sentTo(await post(`/notes/${gone}/remove`, "mira"));
  const closed = await startProject("mira", { title: "A private herbal" });
  const hidden = await addPage(closed, "mira", { title: "Quince, medicinal", body: "Kept between us." });
  const open = await startProject("mira", { title: "An open herbal", open: "1" });
  const shown = await addPage(open, "mira", { title: "Pear", body: "Grafted onto quince stock." });

  const found = await find("QUINCE");
  assert.match(found, new RegExp(`<a class="index__title" href="/p/${article}">On the quince</a>`));
  // what is found stands together under the box it was asked from, set a size smaller than it
  assert.match(found, new RegExp(`<div class="found">[\\s\\S]*<a class="index__title" href="/p/${article}">`));
  assert.ok(found.indexOf('<div class="found">') > found.indexOf('role="search"'));
  assert.match(found, new RegExp(`href="/p/${other}">Orchards</a>`));
  assert.ok(found.indexOf("On the quince</a>") < found.indexOf("Orchards</a>"), "what is named for it comes first");
  assert.match(found, /Where the <mark class="hit">Quince<\/mark> grows beside the pear/);
  assert.match(found, new RegExp(`href="/p/${article}#note-${kept}"\\s*>Mira Okafor in a margin note on\\s+On the quince</a\\s*>`));
  assert.match(found, /My grandmother made <mark class="hit">quince<\/mark> paste\./);
  assert.match(found, new RegExp(`<a class="index__title" href="/pages/${shown}">Pear</a>`));
  assert.match(found, /In the project <a href="\/projects\/\d+">An open herbal<\/a>/);
  // not the draft, not the note taken back, not the project that is not his
  assert.doesNotMatch(found, /unfinished|I regret|medicinal|private herbal/);
  assert.doesNotMatch(found, new RegExp(`/p/${draft}"`));

  // those working on a project find its pages, and so does an admin; even an admin finds no one's draft
  assert.match(await find("quince", "mira"), new RegExp(`href="/pages/${hidden}">Quince, medicinal</a>`));
  const forAdmin = await find("quince", "zak");
  assert.match(forAdmin, /Quince, medicinal/);
  assert.doesNotMatch(forAdmin, /unfinished/);

  // every word must be there, in any order; the text is searched as it reads, not as it was typed
  assert.match(await find("medlar fruit"), /On the quince/);
  assert.doesNotMatch(await find("medlar orchard"), /On the quince/);
  assert.match(await find("medlar orchard"), /Nothing here has all of those words\./);
  assert.match(await find("fragrant"), /and <mark class="hit">fragrant<\/mark>; the medlar/);
  // what means "anything" to the database means only itself here
  assert.match(await find("100%"), /costs <mark class="hit">100%<\/mark> more/);
  assert.doesNotMatch(await find("10_%"), /On the quince/);
  assert.doesNotMatch(await find("%"), /index__title/);
  assert.match(await find("q"), /Give at least two letters to look for\./);
  assert.doesNotMatch(await find(""), /index__title|Nothing here/);

  // what was asked is shown back as text, and never as markup
  const odd = await find(`"><script>alert(1)</script>`);
  assert.doesNotMatch(odd, /<script>alert/);
  assert.match(odd, /value="&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"/);
  assert.equal((await get(`/search?q=${"long ".repeat(400)}`, "tomas")).status, 200);
});

/* --------------------------------------------------------------- sub-admins */

/** an admin ticks what a member is to be able to do, as the page for it would send it */
const grant = (who, keys, by = "zak") =>
  post(`/members/${people[who].id}/permissions`, by, keys.map((key) => ["can", key]));

test("an admin makes a member a sub-admin by choosing what they may do, and can take it back", async () => {
  const petra = await newcomer("petra", "Petra Vance");
  const path = `/members/${petra.id}/permissions`;

  // the page that offers it is an admin's; nothing is ticked for a member
  const offered = await read(path, "zak");
  assert.match(offered, /What Petra Vance may do/);
  for (const key of ["write", "edit", "moderate", "members", "projects"])
    assert.match(offered, new RegExp(`<input type="checkbox" name="can" value="${key}"\\s*/>`));
  assert.equal((await get(path, "mira")).status, 403);
  assert.equal((await get(path, "petra")).status, 403);
  assert.match(await read("/invitations", "zak"), new RegExp(`<a class="link" href="${path}">Make sub-admin</a>`));

  // nobody but an admin gives it, not even to themselves, and not without the page's token
  assert.equal((await grant("petra", ["write"], "mira")).status, 403);
  assert.equal((await grant("petra", ["write", "edit", "moderate", "members", "projects"], "petra")).status, 403);
  assert.equal((await post(path, "zak", { can: "write" }, { csrf: false })).status, 403);
  assert.equal(users.byId(petra.id).permissions, "");

  // what is ticked is what she has; what is not a permission is passed over
  assert.equal(sentTo(await grant("petra", ["moderate", "write", "crown", "admin"])), `/invitations?changed=${petra.id}`);
  assert.equal(users.byId(petra.id).permissions, "write moderate");
  const list = await read(`/invitations?changed=${petra.id}`, "zak");
  assert.match(list, /Petra Vance is a sub-admin, and can now: write, moderate\./);
  assert.match(list, /<span class="members__can">Sub-admin · Write · Moderate<\/span>/);
  assert.match(list, new RegExp(`<a class="link" href="${path}">Permissions</a>`));
  assert.match(await read(path, "zak"), /name="can" value="write" checked \/>[\s\S]*name="can" value="edit"\s*\/>[\s\S]*name="can" value="moderate" checked \/>/);

  // it holds from her next page, without signing in again: she has the page the corpus is kept from, and its place in the menu
  const hers = await read("/", "petra");
  assert.match(hers, /<a href="\/" aria-current="page">Editorial<\/a>/);
  assert.match(hers, /<a class="button button--small" href="\/write">New Piece<\/a>/);
  assert.doesNotMatch(hers, /href="\/members"|href="\/invitations"|href="\/stream\/chats"/);
  assert.match(await read("/corpus", "petra"), /<a href="\/"\s*>Editorial<\/a>/);
  // (her own page says who she is and what she wrote, and nothing of what she has been given)
  assert.doesNotMatch(await read("/m/petra", "tomas"), /Sub-admin/);

  // an admin has no need of it, nobody chooses their own, and there must be someone to give it to
  const hale = await newcomer("hale", "Hale Whitlow", "admin");
  assert.equal((await grant("hale", ["write"])).status, 400);
  assert.equal((await get(`/members/${hale.id}/permissions`, "zak")).status, 400);
  assert.equal((await grant("zak", ["write"])).status, 400);
  assert.equal((await post("/members/999999/permissions", "zak", { can: "write" })).status, 404);
  assert.equal(users.byId(hale.id).permissions, "");
  // one admin's sub-admin is every admin's to change
  sentTo(await grant("petra", ["edit"], "hale"));
  assert.equal(users.byId(petra.id).permissions, "edit");

  // with nothing ticked she is a member again, and her menu is a member's
  assert.equal(sentTo(await grant("petra", [])), `/invitations?changed=${petra.id}`);
  assert.equal(users.byId(petra.id).permissions, "");
  assert.match(await read(`/invitations?changed=${petra.id}`, "zak"), /Petra Vance is a member, with nothing more than any member can do\./);
  assert.equal(sentTo(await get("/", "petra")), "/corpus");
  assert.doesNotMatch(await read("/corpus", "petra"), />Editorial</);
});

test("a sub-admin can do what they were given, and nothing else that an admin can", async () => {
  await newcomer("wren", "Wren Abara");
  const article = await publish({ title: "Kept by the keeper", body: "As the main admin wrote it." });
  const draft = Number(sentTo(await post("/write", "zak", { status: "draft", title: "Not yet for reading", body: "Unfinished." })).match(/\d+/)[0]);
  const note = () => post(`/p/${article}/notes`, "mira", { body: "A note that may have to go." }).then((sent) => noteId(sentTo(sent)));
  const common = rooms.common().id;
  const project = await startProject("mira", { title: "Behind a closed door" });
  const hidden = await addPage(project, "mira", { title: "Wormwood", body: "Bitter, and kept between us." });
  const room = Number(sentTo(await get(`/projects/${project}/talk`, "mira")).match(/^\/chat\/(\d+)$/)[1]);

  /** what she can do just now, each named for the permission that would allow it */
  async function reach() {
    const noted = await note();
    const said = await sayIn(common, "tomas", "Something said in the common room.");
    return {
      // to answer a piece with a commentary is for those who publish what they write
      write: (await get(`/write?on=${article}`, "wren")).status === 200,
      edit:
        (await get(`/p/${draft}`, "wren")).status === 200 &&
        (await get(`/p/${article}/edit`, "wren")).status === 200 &&
        /Not yet for reading/.test(await read("/", "wren")),
      moderate:
        (await post(`/notes/${noted}/remove`, "wren")).status === 303 &&
        (await post(`/chat/${common}/m/${said}/remove`, "wren")).status === 303,
      members: (await get("/invitations", "wren")).status === 200,
      projects:
        (await get(`/projects/${project}`, "wren")).status === 200 &&
        (await get(`/chat/${room}`, "wren")).status === 200 &&
        (await get(`/projects/${project}/settings`, "wren")).status === 200 &&
        /Behind a closed door/.test(await read("/projects", "wren")) &&
        /Wormwood/.test(await read("/search?q=wormwood", "wren")),
    };
  }
  const none = { write: false, edit: false, moderate: false, members: false, projects: false };

  assert.deepEqual(await reach(), none, "a member has none of it");
  for (const key of Object.keys(none)) {
    sentTo(await grant("wren", [key]));
    assert.deepEqual(await reach(), { ...none, [key]: true }, `given "${key}", that and nothing else`);
  }
  sentTo(await grant("wren", ["edit", "projects"]));
  assert.deepEqual(await reach(), { ...none, edit: true, projects: true }, "any of them can be given together");

  // editing the journal is changing it: what she saves is kept as a version like anyone's
  assert.equal(sentTo(await revise(article, { title: "Kept by the keeper", body: "As the main admin wrote it, and Wren mended it." }, "wren")), `/p/${article}`);
  assert.equal(posts.byId(article).body, "As the main admin wrote it, and Wren mended it.");
  assert.match(await read(`/projects/${project}`, "wren"), /as a sub-admin who oversees the projects you can do what its owner can/);
  assert.equal(hidden > 0 && (await get(`/pages/${hidden}`, "wren")).status, 200);

  // what stays with the admins whatever she is given
  sentTo(await grant("wren", ["write", "edit", "moderate", "members", "projects"]));
  assert.equal((await get(`/members/${people.mira.id}/permissions`, "wren")).status, 403);
  assert.equal((await grant("mira", ["write"], "wren")).status, 403);
  assert.equal((await grant("wren", [], "wren")).status, 403);
  assert.equal((await post(`/members/${people.wren.id}/main`, "zak")).status, 400, "a sub-admin is not an admin, and cannot be the main one");
  assert.equal((await post(`/members/${people.zak.id}/main`, "wren")).status, 403);
  assert.equal(users.byId(people.mira.id).permissions, "");
  // and a private conversation is no more hers than it is an admin's
  const between = await conversation("mira", "tomas");
  assert.equal((await get(`/chat/${between}`, "wren")).status, 404);

  sentTo(await grant("wren", []));
  assert.deepEqual(await reach(), none, "taken back, it is gone at once");
});

test("a sub-admin who manages the members reaches members, and no admin or other sub-admin", async () => {
  await newcomer("odile", "Odile Marsh");
  const basil = await newcomer("basil", "Basil Crane");
  const cato = await newcomer("cato", "Cato Finch");
  const hale = people.hale ?? (await newcomer("hale", "Hale Whitlow", "admin"));
  sentTo(await grant("odile", ["members"]));
  sentTo(await grant("basil", ["moderate"]));

  // the list is hers to read, with what she can do in it and nothing she cannot
  const list = await read("/invitations", "odile");
  assert.match(list, new RegExp(`action="/members/${cato.id}/password"`));
  assert.match(list, new RegExp(`action="/members/${cato.id}/remove"`));
  assert.doesNotMatch(list, new RegExp(`action="/members/(${basil.id}|${hale.id}|${people.zak.id})/`));
  assert.doesNotMatch(list, /\/permissions"|Make sub-admin|Make main admin/);
  // nor what is an admin's on that page: to say what role someone has or what they are called, and to invite
  assert.doesNotMatch(list, /\/role"|\/edit"|href="\/invitations\/new"|<select/);
  assert.equal((await get("/invitations/new", "odile")).status, 404);
  assert.equal((await post(`/members/${cato.id}/role`, "odile", { title: "Sister (QUB)" })).status, 403);
  // she has the page in her menu, after the corpus; the page the corpus is kept from is not hers, and she publishes nothing
  assert.equal(sentTo(await get("/", "odile")), "/corpus");
  const kept = await read("/corpus", "odile");
  assert.match(kept, /<a href="\/corpus" aria-current="page">Corpus<\/a>\s*<a href="\/invitations"\s*>Member Log<\/a>\s*<a href="\/stream"\s*>Stream<\/a>\s*<a href="\/outer"\s*>Outer Site<\/a>\s*<a href="\/releases"\s*>Releases<\/a\s*>\s*<\/nav>/);
  assert.doesNotMatch(kept, /href="\/write"|href="\/stream\/chats"|>Editorial</);

  // nobody is added from the list, by her or by anyone
  assert.equal((await post("/members", "odile", { name: "Runa Vale", username: "runa", can: "members", role: "admin" })).status, 405);
  assert.equal(users.byUsername("runa"), undefined);

  // a member's password is hers to issue, and a member hers to remove and restore
  const issued = await post(`/members/${cato.id}/password`, "odile");
  assert.equal(issued.status, 200);
  assert.match(await issued.text(), /<dd><code>cato<\/code><\/dd>/);
  assert.equal(sentTo(await get("/", "cato")), "/login", "he is signed out with his old password");
  sentTo(await post(`/members/${cato.id}/remove`, "odile"));
  assert.equal(users.byId(cato.id).active, 0);
  sentTo(await post(`/members/${cato.id}/restore`, "odile"));
  assert.equal(users.byId(cato.id).active, 1);

  // an admin's password would be the admin's place, and another sub-admin's would be theirs
  const before = (id) => users.byId(id).password_hash;
  for (const target of [hale, basil, people.zak]) {
    const hash = before(target.id);
    assert.equal((await post(`/members/${target.id}/password`, "odile")).status, 403);
    assert.equal((await post(`/members/${target.id}/remove`, "odile")).status, 403);
    assert.equal(before(target.id), hash);
    assert.equal(users.byId(target.id).active, 1);
  }
  assert.equal((await post(`/members/${people.odile.id}/password`, "odile")).status, 400, "her own is changed from her account");
  assert.equal((await post(`/members/${cato.id}/password`, "odile", {}, { csrf: false })).status, 403);
  assert.equal((await post(`/members/${cato.id}/password`, "basil")).status, 403, "moderating is not managing the members");

  // an admin still reaches a sub-admin; removed, a sub-admin is one no longer, and comes back as a member
  assert.equal((await post(`/members/${basil.id}/password`, "zak")).status, 200);
  sentTo(await post(`/members/${basil.id}/remove`, "zak"));
  assert.equal(users.byId(basil.id).permissions, "");
  assert.equal((await grant("basil", ["moderate"])).status, 400, "nothing is given to someone who has been removed");
  sentTo(await post(`/members/${basil.id}/restore`, "odile"));
  assert.equal(users.byId(basil.id).active, 1);
  assert.equal(users.byId(basil.id).permissions, "");
  assert.match(await read("/invitations", "zak"), new RegExp(`href="/members/${basil.id}/permissions">Make sub-admin</a>`));
});

/* ------------------------------------------------- what the corpus says of a piece */

test("what the corpus says of a piece: a work's notes, and of the Claims piece the bullets of its text; the letter after a title is not shown on it; and what was said before is kept", async () => {
  const CLAIMS = "- Vitality can be *seen*\n  - and so it can be shown\n- What is shown can be handed on";
  const about = { title: "For those to come", body: "The essay everything is drawn about." };
  // a piece has nothing said of it on the corpus but its own text: what its form is sent of claims is passed over, pinned or not
  const essay = await publish({ ...about, annotation: CLAIMS });
  assert.equal(posts.byId(essay).annotation, null);
  const was = posts.pinned()?.id ?? null;
  assert.equal(sentTo(await post(`/p/${essay}/pin`, "zak")), "/");
  sentTo(await revise(essay, { ...about, annotation: CLAIMS }));
  assert.equal(posts.byId(essay).annotation, null);
  // the claims it was once given in a box of their own are still kept, and no saving of its form takes them away
  posts.curate(essay, { annotation: CLAIMS });
  sentTo(await revise(essay, about));
  sentTo(await revise(essay, { ...about, annotation: "" }));
  assert.equal(posts.byId(essay).annotation, CLAIMS);
  // the colour of a title is not chosen, and whatever is sent for a colour is passed over; nor is a piece said from its form
  // to show and tell or to be Missionaria any longer
  const light = await publish({ title: "A priestess", body: "Written in the lighter green.", show_tell: "1" });
  const graft = await publish({ title: "Grafted on an older stock", body: "Half theirs, half ours.", tone: "graft", hand: "c", missionaria: "1" });
  const plain = await publish({ title: "An ordinary leaf", body: "Dark green, like most.", tone: "light" });
  assert.deepEqual([posts.byId(light).tone, posts.byId(graft).tone, posts.byId(plain).tone], ["", "", ""]);
  assert.deepEqual([posts.byId(light).show_tell, posts.byId(plain).show_tell], [0, 0]);
  assert.deepEqual([posts.byId(graft).hand, posts.byId(graft).missionaria, posts.byId(plain).missionaria], ["c", 0, 0]);
  // a piece that was said to show and tell, before, is still the lighter green; and Missionaria is said in the list of every piece
  posts.curate(light, { showTell: true });
  sentTo(await post(`/p/${graft}/missionaria`, "zak", [["missionaria", "0"], ["missionaria", "1"]]));
  assert.equal(posts.byId(graft).missionaria, 1);
  // a piece that was said, before, to be grafted on an older stock is still drawn so
  db.prepare("UPDATE posts SET tone = 'graft' WHERE id = ?").run(graft);
  // of a work, what is said of it on the corpus is its annotation, which is the whole of its text
  const passage = await addWork({
    title: "The Gay Science",
    creator: "Friedrich Nietzsche",
    medium: "Passage",
    body: "Strong on what health looks like; weak on how it is kept.",
    show_tell: "1",
  });
  const book = await addWork({ title: "On the Genealogy of Morals", creator: "Friedrich Nietzsche" });
  assert.deepEqual([posts.byId(passage).show_tell, posts.byId(book).show_tell], [1, 0]);

  // a piece's form asks for the letter after its title and nothing else of what the corpus says; the form of the Claims piece
  // is as every other's is, with no box of claims: they are the bullets of its text
  const editing = await read(`/p/${graft}/edit`, "zak");
  assert.doesNotMatch(editing, /class="curation"|name="annotation"|name="show_tell"|name="missionaria"|<legend>On the corpus<\/legend>|class="grant__says"|class="hint"/);
  assert.doesNotMatch(editing, /name="tone"|Brown into green|Lighter green|curation__tone/);
  assert.match(editing, /<label for="hand">Superscript<\/label>\s*<input id="hand" name="hand" value="c" maxlength="2"/);
  const central = await read(`/p/${essay}/edit`, "zak");
  assert.doesNotMatch(central, /class="curation"|name="annotation"|>Claims<|<fieldset class="curation">|name="show_tell"|name="missionaria"|>Annotation<|Vitality can be/);
  const labels = (form) => [...form.matchAll(/<label for="(\w+)"/g)].map((found) => found[1]);
  assert.deepEqual(labels(central), labels(editing), "it asks what the form of any piece asks");
  const working = await read(`/p/${passage}/edit`, "zak");
  assert.match(working, /<input type="checkbox" name="show_tell" value="1" checked \/> <span>Show and Tell<\/span>/);
  assert.match(working, /<label for="body" id="body-label">Notes<\/label>\s*<div class="rich" data-rich>[\s\S]*?<textarea id="body" name="body" rows="3" maxlength="20000" data-suggest="people articles">Strong on what health looks like; weak on how it is kept\.<\/textarea>\s*<\/div>/);
  assert.doesNotMatch(working, /name="tone"|name="hand"|name="annotation"|class="grant__says"|Writing that both shows and tells/);

  // a letter is a letter or two, and what is said is kept short; nothing is saved of a form that is refused
  for (const [fields, said] of [
    [{ hand: "<b" }, /The superscript is one letter, or two/],
    [{ hand: "abc" }, /The superscript is one letter, or two/],
  ]) {
    const refused = await revise(plain, { title: "An ordinary leaf", body: "Dark green, like most.", ...fields });
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), said);
  }
  assert.deepEqual([posts.byId(plain).hand, posts.byId(plain).annotation], [null, null]);
  // (claims are not read from a form any longer, and however long what is sent for them, it is passed over)
  sentTo(await revise(essay, { ...about, annotation: "x".repeat(3001) }));
  assert.equal(posts.byId(essay).annotation, CLAIMS);

  // it is not for those who publish without editing: what they send of it is passed over, and what was said stays
  await publishing("mira", async () => {
    const hers = await publish({ title: "Hers, and unadorned", body: "By Mira.", show_tell: "1", hand: "b", annotation: "Mine to say?", missionaria: "1" }, "mira");
    const kept = posts.byId(hers);
    assert.deepEqual([kept.show_tell, kept.hand, kept.annotation, kept.missionaria], [0, null, null, 0]);
    assert.doesNotMatch(await read(`/p/${hers}/edit`, "mira"), /class="curation"|name="hand"|name="missionaria"|name="show_tell"/);
    sentTo(await revise(hers, { title: "Hers, and unadorned", body: "By Mira, reworded." }, "mira"));
    // what was said of a piece when its form still asked is kept, whoever saves the piece afterwards: no form takes it away
    posts.curate(hers, { showTell: true, missionaria: true, annotation: "Said of it once." });
    sentTo(await revise(hers, { title: "Hers, and unadorned", body: "By Mira, reworded again." }, "mira"));
    sentTo(await revise(hers, { title: "Hers, and unadorned", body: "By Mira, reworded a third time." }, "zak"));
    const still = posts.byId(hers);
    assert.deepEqual([still.show_tell, still.missionaria, still.annotation], [1, 1, "Said of it once."]);
    // and only what is said anew is changed
    posts.curate(hers, { showTell: false, missionaria: false });
    assert.deepEqual([posts.byId(hers).show_tell, posts.byId(hers).missionaria, posts.byId(hers).annotation], [0, 0, "Said of it once."]);
    // an annotation is a work's: one kept of a piece written here is not shown on its page
    assert.doesNotMatch(await read(`/p/${hers}`, "mira"), /class="fold annotation"|<summary>|Said of it once/);
  });

  // on the corpus what is written here is listed, each its title; the letter after a title is for those who edit, and is not there
  const corpus = await read("/corpus", "mira");
  const drawn = (id) => corpus.match(new RegExp(`<a\\s+class="([^"]+)"\\s+href="/p/${id}"[\\s\\S]*?</a>`))?.[0] ?? "";
  const listed = (page, id) => page.match(new RegExp(`<tr id="p${id}"[^>]*>[\\s\\S]*?</tr>`))?.[0] ?? "";
  assert.match(listed(corpus, plain), new RegExp(`<tr id="p${plain}" class="">\\s*<td class="ledger__title">\\s*<strong\\s*><a href="/p/${plain}"\\s*>An ordinary leaf</a\\s*></strong\\s*>`));
  assert.match(listed(corpus, graft), new RegExp(`<a href="/p/${graft}"\\s*>Grafted on an older stock</a\\s*>`));
  assert.doesNotMatch(corpus, /class="hand"|node__hand|<sup/);
  assert.doesNotMatch(await read("/corpus?edit=1", "zak"), /class="hand"|node__hand|<sup/, "nor in Editor Mode");
  for (const id of [plain, light, graft]) assert.equal(drawn(id), "", "and is not drawn");
  // where it is drawn, around a piece, it is green, lighter where it shows and tells, and brown running into green for a graft
  const drawnAbout = async (id) => (await read(`/corpus?around=p${id}`, "mira")).match(new RegExp(`<a\\s+class="([^"]+)"\\s+href="/p/${id}"[\\s\\S]*?</a>`))?.[0] ?? "";
  assert.match(await drawnAbout(plain), /class="node node--article node--leaf is-centre"/);
  assert.match(await drawnAbout(light), /class="node node--article node--leaf node--light is-centre"/);
  assert.match(await drawnAbout(graft), /class="node node--article node--leaf node--graft is-centre"/);
  // a title too long for one line is set on two, about the place it stands at; no letter follows it
  assert.match(await drawnAbout(graft), /<text[^>]*fill="url\(#graft\)"[^>]*><tspan class="node__title"[^>]*>Grafted on an<\/tspan><tspan class="node__title" x="0" dy="[\d.]+"[^>]*>older stock<\/tspan><\/text>/);
  assert.doesNotMatch(await drawnAbout(light), /url\(#graft\)|node__hand/);
  assert.match(corpus, /<linearGradient id="graft"/);
  assert.match(corpus, /<filter id="glow"/);
  // a work is lettered as the foundations are, with a glow, and says under its title what kind of thing it is
  assert.match(drawn(passage), /class="node node--work node--found node--found-\d"/);
  assert.match(drawn(passage), /<text[^>]*filter="url\(#glow\)"[^>]*><tspan class="node__title"[^>]*>The Gay Science<\/tspan><tspan class="node__extent" x="0" dy="[\d.]+"[^>]*>Passage<\/tspan><tspan class="node__fold"[^>]*>Notes ▾<\/tspan><\/text>/);
  assert.match(drawn(book), /<tspan class="node__extent" x="0" dy="[\d.]+"[^>]*>Book \(whole\)<\/tspan><\/text>/, "one with nothing said of it has nothing to open");

  // what is said of a work is not shown until its title is chosen: it is kept beside the drawing for then, folded under its
  // name, which is its notes
  assert.match(corpus, new RegExp(`<template data-graph-note="p${passage}">\\s*<details class="fold annotation">\\s*<summary>Notes</summary>\\s*<div class="prose annotation__text">[\\s\\S]*?Strong on what health looks like; weak on how it is kept\\.[\\s\\S]*?</details>\\s*</template>`));
  assert.doesNotMatch(corpus, /graph__card-label|Annotation/);
  // the Claims piece is neither drawn nor listed: it is what the first section of the page is the bullets of. Its text has
  // none, so what was kept as its claims before stands in for them: plain words, with nothing to open and nothing to follow
  // but the way to the whole text
  const claims = corpus.match(/<section class="corpus__section corpus__section--claims" id="claims" aria-labelledby="claims-title">([\s\S]*?)<\/section>/)[1];
  assert.match(
    claims,
    new RegExp(
      `<h2 class="corpus__layer-name" id="claims-title">Claims</h2>[\\s\\S]*?<div class="claims__read" id="p${essay}">\\s*<ul class="claims">\\s*<li>Vitality can be seen<ul class="claims__under">\\s*<li>and so it can be shown</li>\\s*</ul></li>\\s*<li>What is shown can be handed on</li>\\s*</ul>\\s*<p class="claims__more"><a href="/p/${essay}">Read the full text</a></p>\\s*</div>`
    )
  );
  assert.doesNotMatch(claims, /<em>|<details|<summary|▾|keystone|For future humans/);
  assert.equal(claims.match(/<a /g).length, 1);
  assert.doesNotMatch(corpus, new RegExp(`data-graph-note="p${essay}"|data-id="p${essay}"|<tr id="p${essay}"|keystone|For future humans`));
  assert.doesNotMatch(corpus, new RegExp(`data-graph-note="p(${book}|${plain})"`));
  // the Claims piece's own page is as any piece's is: its text, and no claims folded away over it. A work's notes are not folded: they stand
  // in the body of its page, under whose it is, with no name over it; and are not there where nothing has been said
  assert.doesNotMatch(await read(`/p/${essay}`, "mira"), /class="fold annotation"|<summary>|Vitality can be/);
  const ownPage = await read(`/p/${passage}`, "mira");
  assert.match(ownPage, /<p class="work__by">Friedrich Nietzsche · Passage<\/p>\s*<p class="work__acts">[\s\S]*?<\/p>\s*<\/div>\s*<\/div>\s*<div class="prose annotation__text annotation__text--open">[\s\S]*?Strong on what health looks like/);
  assert.doesNotMatch(ownPage, /class="fold annotation"|<summary>Annotation/);
  for (const id of [book, plain]) assert.doesNotMatch(await read(`/p/${id}`, "mira"), /class="fold annotation"|<summary>|annotation__text/);
  // only a work has an annotation: of a piece written here that is not the centre none is taken, and none is shown
  sentTo(await revise(plain, { title: "An ordinary leaf", body: "Dark green, like most.", annotation: "Said of a leaf." }));
  assert.equal(posts.byId(plain).annotation, null);
  assert.doesNotMatch(await read(`/p/${plain}`, "mira"), /class="fold annotation"|<summary>/);

  // a piece that shows and tells is no different until that is asked for, when a star is set before its title. Nothing on the page
  // offers that any longer: the address that asked for it still does, and the page then says so, with the way back
  assert.doesNotMatch(corpus, /node__star|ledger__star|is-marked|graph--marked|corpus__feed--marked|Show and Tell|mark=show-tell|Show:/);
  const marked = await read("/corpus?mark=show-tell", "mira");
  assert.match(marked, /class="graph graph--marked graph--whole"/);
  assert.match(marked, new RegExp(`class="node node--work node--found node--found-\\d is-marked"\\s+href="/p/${passage}"[\\s\\S]*?<tspan class="node__star"[^>]*>✧</tspan><tspan class="node__title"[^>]*>The Gay Science</tspan>`));
  assert.match(marked, /<div class="corpus__feed corpus__feed--marked">/);
  assert.match(listed(marked, light), new RegExp(`<tr id="p${light}" class="is-marked">[\\s\\S]*?<a href="/p/${light}"\\s*><span class="ledger__star" aria-hidden="true">✧ </span>A priestess</a`));
  assert.doesNotMatch(listed(marked, plain), /is-marked|ledger__star/);
  assert.equal(marked.match(/class="node__star"/g).length, 1);
  assert.equal(marked.match(/class="ledger__star"/g).length, 1);
  assert.match(marked, /<p class="graph__views"><strong>✧ Show and Tell<\/strong> ·\s*<a href="\/corpus">Show all alike<\/a><\/p>/);
  assert.doesNotMatch(marked, /Show:/);

  // the card of a piece on the corpus leads to its page, which is where those who edit change it from: no title says where its form is
  assert.doesNotMatch(corpus, /data-edit=/);
  assert.doesNotMatch(await read("/corpus", "zak"), /data-edit=/);
  const cards = await (await fetch(`${base}/static/corpus.js`)).text();
  assert.match(cards, /"Open their page" : "Read piece"/);
  assert.doesNotMatch(cards, /dataset\.edit|"Edit"|"Open"|"Profile"/);

  // that a piece is for the wider public is said to those who keep the corpus, and to no one else yet
  assert.match(await read(`/p/${graft}`, "zak"), /<span class="tag tag--quiet">Missionaria<\/span>/);
  assert.doesNotMatch(await read(`/p/${graft}`, "mira"), /Missionaria/);
  assert.match(await read("/", "zak"), new RegExp(`href="/p/${graft}" title="Grafted on an older stock"\\s*>Grafted on an older stock<sup class="hand">c</sup></a`));

  // deleted from the form, a piece is gone from the corpus
  assert.equal(sentTo(await post(`/p/${plain}/delete`, "zak")), "/");
  assert.doesNotMatch(await read("/corpus", "mira"), /An ordinary leaf/);

  // unpinned, the essay is a piece like any other, listed with the rest: what was kept as its claims is kept still, and is not
  // shown or asked for
  posts.pin(was);
  if (was !== essay) {
    const after = await read("/corpus", "mira");
    assert.match(after, new RegExp(`<tr id="p${essay}"`));
    assert.doesNotMatch(after, /Vitality can be/);
    assert.doesNotMatch(await read(`/p/${essay}`, "mira"), /class="fold annotation"|<summary>/);
    assert.doesNotMatch(await read(`/p/${essay}/edit`, "zak"), /name="annotation"/);
    sentTo(await revise(essay, about));
    assert.equal(posts.byId(essay).annotation, CLAIMS);
  }
});

/* --------------------------------------------- what is put away unless it is asked for */

/** a second forum on the same database, as it runs when nothing is asked of it but the forum itself */
async function plainForum(work, asked = {}) {
  const port = await freePort();
  const forum = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: scratch, PUBLIC_URL: "", LATEX: "off", PACE: "off", MESSAGES: "", PROJECTS: "", NOTIFICATIONS: "", VERSIONS: "", MARGINS: "", ...asked },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((ready, fail) => {
      forum.once("error", fail);
      forum.once("exit", (code) => fail(new Error(`the second server stopped early (${code})`)));
      forum.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
    });
    const at = `http://127.0.0.1:${port}`;
    await work({
      get: (path, who) => fetch(at + path, { redirect: "manual", headers: who ? { Cookie: people[who].cookie } : {} }),
      post(path, who, fields = {}) {
        const body = new URLSearchParams(fields);
        body.set("_csrf", people[who].csrf);
        return fetch(at + path, { method: "POST", redirect: "manual", headers: { Origin: at, Cookie: people[who].cookie }, body });
      },
    });
  } finally {
    forum.removeAllListeners("exit");
    const gone = new Promise((done) => forum.once("exit", done));
    forum.kill();
    await gone;
  }
}

test("unless they are asked for there are no messages, no projects, no notifications and no margins, and nothing leads to them", async () => {
  const project = await startProject("mira", { title: "Put away with the rest", open: "1" });
  const page = await addPage(project, "mira", { title: "Sorrel", body: "A page about sorrel, put away." });
  const article = await publish({ title: "Sorrel soup", body: "Still here to be found, with a word for @tomas." });
  const phone = await subscribe("tomas", "/send/tomas-put-away");
  const common = rooms.common().id;
  // what was written in a margin, and in answer to a piece, while there were margins
  const noted = noteId(sentTo(await post(`/p/${article}/notes`, "mira", { body: "A gloss on nettles, kept in the margin." })));
  const answer = await publish({ on: String(article), title: "An answer to the soup", body: "Written while pieces were answered." });

  await plainForum(async (plain) => {
    const text = async (path, who) => (await plain.get(path, who)).text();
    // the pages are not there, for a member or an admin, to read or to send to
    for (const who of ["mira", "zak"]) {
      for (const path of ["/chat", `/chat/${common}`, "/chat?part=1", "/projects", `/projects/${project}`, `/pages/${page}`, "/projects/new", "/account/push"])
        assert.equal((await plain.get(path, who)).status, 404, `${path} for ${who}`);
      assert.equal((await plain.post(`/chat/${common}`, who, { body: "Is anyone there?" })).status, 404);
      assert.equal((await plain.post("/projects", who, { title: "A new one" })).status, 404);
      assert.equal((await plain.post("/account/notify", who, { about: "tags" })).status, 404);
    }
    const before = subscriptions.of(people.mira.id).length;
    const device1 = device();
    assert.equal((await plain.post("/account/push", "mira", { endpoint: `${pushBase}/send/x`, p256dh: device1.p256dh, auth: device1.auth })).status, 404);
    assert.equal(subscriptions.of(people.mira.id).length, before, "no device is taken on");

    // and no page leads to them: not the menu, not the script, not the first page, not a member's
    for (const [path, who] of [["/corpus", "mira"], ["/account", "mira"], ["/m/tomas", "mira"], ["/", "zak"], ["/invitations", "zak"], [`/p/${article}`, "mira"]]) {
      const html = await text(path, who);
      assert.doesNotMatch(html, /href="\/chat|action="\/chat|data-messages|static\/chat\.js|static\/notify\.js|href="\/projects|class="shelf"|unread message/, path);
      assert.match(html, /data-pushed="0"/, path);
    }
    // a search finds what is written here, and not the pages of a project
    const found = await text("/search?q=sorrel", "mira");
    assert.match(found, new RegExp(`href="/p/${article}"`));
    assert.doesNotMatch(found, /Put away with the rest|\/pages\//);

    // what a device had asked to be told of it is not told: here a tag in a piece, which was sent as it was published
    const from = pushed.length;
    const tagging = await plain.post("/write", "zak", { status: "published", title: "Nettle soup", body: "A word for @tomas while it is quiet." });
    assert.equal(tagging.status, 303);
    await pause(250);
    assert.equal(toldTo("/send/tomas-put-away", phone, from).length, 0);

    // the margins of what is written are put away too: a piece is its text, with nothing under it to read or to write in
    for (const who of ["mira", "zak"]) {
      const piece = await text(`/p/${article}`, who);
      assert.match(piece, /till here to be found/);
      assert.doesNotMatch(piece, /id="notes"|Margin notes|Add a margin note|id="commentaries"|Commentaries|Write a commentary|\/notes"|class="flourish"|A gloss on nettles|An answer to the soup/, who);
      assert.equal((await plain.post(`/p/${article}/notes`, who, { body: "Written where there is no margin." })).status, 404, who);
      assert.equal((await plain.post(`/notes/${noted}/edit`, who, { body: "Reworded where there is no margin." })).status, 404, who);
      assert.equal((await plain.post(`/notes/${noted}/remove`, who)).status, 404, who);
    }
    assert.equal(notes.byId(noted).body, "A gloss on nettles, kept in the margin.", "what was written there is kept as it was");
    // nothing is written in answer to a piece, and the list of every piece does not count what is in its margin
    assert.equal((await plain.get(`/write?on=${article}`, "zak")).status, 404);
    assert.equal((await plain.post("/write", "zak", { status: "published", on: String(article), title: "A second answer", body: "Not taken." })).status, 404);
    assert.doesNotMatch(await text("/", "zak"), /#notes"/);
    // and a search does not find what is in them
    const gloss = await text("/search?q=nettles+margin", "mira");
    assert.doesNotMatch(gloss, /A gloss on nettles|In the margins|#note-/);
    assert.doesNotMatch(await text("/search", "mira"), /notes in the margins/);

    // the rest of the forum is as it is with them
    assert.equal((await plain.get("/corpus", "mira")).status, 200);
    assert.equal((await plain.get("/submit", "zak")).status, 200);

    // the earlier wordings of a piece are kept, and are not shown: their pages are not there, and nothing leads to them
    for (const path of [`/p/${article}/history`, `/p/${article}/v/1`, `/p/${article}/changes`])
      assert.equal((await plain.get(path, "zak")).status, 404, path);
    assert.equal((await plain.post(`/p/${article}/restore`, "zak", { n: "1" })).status, 404);
    assert.equal((await plain.post(`/p/${article}/edit`, "zak", { title: "Sorrel soup", body: "Still here to be found, with a word for @tomas. And a second wording.", status: "published", summary: "Said more" })).status, 303);
    assert.equal(revisions.list(article).length, 2, "the wording it had is still kept");
    assert.doesNotMatch(await text(`/p/${article}`, "zak"), /\/history|Version 2|revised/);
    assert.doesNotMatch(await text(`/p/${article}/edit`, "zak"), /name="summary"|What changed/);

    // the page of who is here and who is invited is not put away with anything: it is an admin's whatever is asked for
    assert.equal((await plain.get("/invitations", "zak")).status, 200);
    assert.match(await text("/", "zak"), /<a href="\/invitations"\s*>Member Log<\/a>/);
    assert.equal((await plain.get("/invitations", "mira")).status, 404);
    assert.equal((await plain.get(`/p/${article}`, "tomas")).status, 200);
  });

  // nothing was lost by it: with them asked for again, what was written is where it was
  assert.equal((await get(`/pages/${page}`, "mira")).status, 200);
  assert.match(await read("/chat", "mira"), /Everyone/);
  const back = await read(`/p/${article}`, "mira");
  assert.match(back, /<h2 class="section-title" id="notes-title">Margin notes<\/h2>[\s\S]*A gloss on nettles, kept in the margin\./);
  assert.match(back, new RegExp(`<h2 class="section-title" id="commentaries-title">Commentaries</h2>[\\s\\S]*href="/p/${answer}"`));
});

/* ---------------------------------------------------- what came with the sixth spec */

test("a piece that was drafted and waits to be read is said to need review, and is kept as drafted with a mark that it waits", async () => {
  const id = Number(sentTo(await post("/write", "zak", { title: "Waiting to be read", body: "A whole draft.", status: "draft" })).match(/\d+/)[0]);
  const chosen = async () => {
    const list = await read("/", "zak");
    const row = list.slice(list.indexOf(`<tr data-id="${id}">`), list.indexOf("</tr>", list.indexOf(`<tr data-id="${id}">`)));
    return row.match(/<option value="([^"]+)" selected>([^<]+)<\/option>/).slice(1);
  };
  sentTo(await post(`/p/${id}/status`, "zak", { status: "drafted" }));
  assert.deepEqual(await chosen(), ["drafted", "Drafted"]);
  assert.deepEqual([posts.byId(id).stage, posts.byId(id).review], ["drafted", 0]);

  assert.equal(sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review" })), "/");
  assert.deepEqual(await chosen(), ["needs-review", "Needs Review"]);
  // what is kept is one of the four stages there always were, and beside it that the piece waits
  assert.deepEqual([posts.byId(id).stage, posts.byId(id).review], ["drafted", 1]);
  // nothing else of it changed, and it is not published by it
  assert.deepEqual([posts.byId(id).title, posts.byId(id).body, posts.byId(id).status], ["Waiting to be read", "A whole draft.", "draft"]);

  // said to be anything else, it waits no longer
  sentTo(await post(`/p/${id}/status`, "zak", { status: "finished" }));
  assert.deepEqual(await chosen(), ["finished", "Completed"]);
  assert.deepEqual([posts.byId(id).stage, posts.byId(id).review], ["finished", 0]);
  sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review" }));
  sentTo(await post(`/p/${id}/status`, "zak", { status: "in-progress" }));
  assert.deepEqual([posts.byId(id).stage, posts.byId(id).review], ["in-progress", 0]);
  assert.equal((await post(`/p/${id}/status`, "zak", { status: "reviewed-twice" })).status, 400);
  // it is its keeper's to say, as every status is
  assert.notEqual((await post(`/p/${id}/status`, "tomas", { status: "needs-review" })).status, 303);
  assert.equal(posts.byId(id).review, 0);

  // a piece that needs review says who is to review it: a box beside its status, which is there only while it waits,
  // and has no word in it: it is seen only when its row is pointed at
  const row = async () => {
    const list = await read("/", "zak");
    return list.slice(list.indexOf(`<tr data-id="${id}">`), list.indexOf("</tr>", list.indexOf(`<tr data-id="${id}">`)));
  };
  const box = (markup) => markup.match(/<input\s+class="ledger__reviewer"[\s\S]*?\/>/)[0];
  assert.match(box(await row()), /name="reviewer"\s+value=""\s+maxlength="40"\s+aria-label="Who is to review Waiting to be read"\s+autocomplete="off"\s+data-reviewer\s+hidden disabled\s*\/>/);
  assert.doesNotMatch(box(await row()), /placeholder/);
  assert.equal(posts.byId(id).reviewer, null);
  sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review", reviewer: "  Someone   Else " }));
  assert.deepEqual([posts.byId(id).stage, posts.byId(id).review, posts.byId(id).reviewer], ["drafted", 1, "Someone Else"]);
  assert.match(box(await row()), /value="Someone Else"/);
  assert.doesNotMatch(box(await row()), /hidden|disabled/);
  // it is a name that is typed and no more: it leads nowhere, and is kept no longer than the box allows
  assert.doesNotMatch(await row(), /href="[^"]*Someone/);
  sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review", reviewer: "<b>x</b>".padEnd(60, "y") }));
  assert.equal(posts.byId(id).reviewer.length, 40);
  assert.match(box(await row()), /value="&lt;b&gt;x&lt;\/b&gt;y+"/);
  // said again without the box, who reviews is as it was; emptied, nobody does
  sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review", reviewer: "Someone Else" }));
  sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review" }));
  assert.equal(posts.byId(id).reviewer, "Someone Else");
  // a piece that no longer waits keeps the name for when it next does, and the box is put away
  sentTo(await post(`/p/${id}/status`, "zak", { status: "drafted", reviewer: "Nobody" }));
  assert.deepEqual([posts.byId(id).review, posts.byId(id).reviewer], [0, "Someone Else"]);
  assert.match(box(await row()), /hidden disabled/);
  sentTo(await post(`/p/${id}/status`, "zak", { status: "needs-review", reviewer: "" }));
  assert.deepEqual([posts.byId(id).review, posts.byId(id).reviewer], [1, null]);
  // nothing else of the piece changed by any of it
  assert.deepEqual([posts.byId(id).title, posts.byId(id).body, posts.byId(id).status], ["Waiting to be read", "A whole draft.", "draft"]);
});

test("a work can be kept here whole: a PDF sent up in place of its link, and its text written in the box a piece is written in", async () => {
  /** sends a file up the way the form does: the file is the body, and the token goes in a header */
  const sendUp = (who, bytes, { csrf = true, name = "a paper (final).pdf" } = {}) =>
    fetch(base + "/papers", {
      method: "POST",
      redirect: "manual",
      headers: {
        Origin: base,
        Accept: "application/json",
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(name),
        ...(who ? { Cookie: people[who].cookie } : {}),
        ...(who && csrf ? { "X-CSRF-Token": people[who].csrf } : {}),
      },
      body: bytes,
    });
  const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM documents").get().n;

  // it is sent up by those who keep the corpus, with the page's token, and is a PDF by what its bytes say
  assert.equal((await sendUp(null, PDF)).status, 401);
  assert.equal((await sendUp("mira", PDF)).status, 403);
  assert.equal((await sendUp("zak", PDF, { csrf: false })).status, 403);
  assert.equal((await sendUp("zak", Buffer.alloc(0))).status, 400);
  const not = await sendUp("zak", DOT, { name: "called a.pdf" });
  assert.equal(not.status, 415);
  assert.match((await not.json()).error, /not a PDF/);
  assert.equal(count(), 0);

  const sent = await sendUp("zak", PDF);
  assert.equal(sent.status, 201);
  const { url, name } = await sent.json();
  assert.match(url, /^\/papers\/[a-z0-9]+\.pdf$/);
  assert.equal(name, "a paper (final).pdf");
  const kept = db.prepare("SELECT * FROM documents").get();
  assert.deepEqual([`/papers/${kept.name}`, kept.user_id, kept.bytes, kept.original], [url, people.zak.id, PDF.length, "a paper (final).pdf"]);

  // it is read by any member and by nobody signed out; it may be shown within a page of this forum and of no other site
  assert.equal(sentTo(await get(url)), `/login?next=${encodeURIComponent(url)}`);
  const file = await get(url, "tomas");
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "application/pdf");
  // (it is never called by what the file was called on the device it came from: until it is the paper of a work, or is
  // given a name, it is a document and no more)
  assert.equal(file.headers.get("content-disposition"), `inline; filename="document.pdf"; filename*=UTF-8''document.pdf`);
  assert.equal(file.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(file.headers.get("content-security-policy"), "frame-ancestors 'self'");
  assert.equal(file.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PDF);
  for (const path of ["/papers/nothing.pdf", "/papers/..%2Fgesserit.db", `${url}x`, "/papers/"]) assert.equal((await get(path, "tomas")).status, 404, path);

  // a work's link is then that address, which only a paper that is kept here can be
  const refused = await post("/submit", "zak", { title: "A paper", medium: "Paper", link: "/papers/nothing.pdf" });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /That PDF is not here\. Upload it again, or give a link instead\./);
  // (and an address of this forum that is not a paper's is no link at all)
  assert.match(await (await post("/submit", "zak", { title: "A paper", medium: "Paper", link: "/papers/../account" })).text(), /web address, beginning with https:\/\/, or a PDF uploaded here/);
  const id = await addWork({ title: "A paper kept here", creator: "A. Scholar", medium: "Paper", link: url, body: "Said of it.", text: "The whole of it, **typed out**.\n\nIn two paragraphs." });
  const work = posts.byId(id);
  assert.deepEqual([work.link, work.work_text, work.body], [url, "The whole of it, **typed out**.\n\nIn two paragraphs.", "Said of it."]);

  // its page shows the text, read as a piece is, and the paper is not set out under it: that would be the same thing
  // twice. The title leads to the paper, which is reached by an address that ends in what it is called, and until it is
  // given a name that is the title of its work
  const called = `${url.replace(/\.pdf$/, "")}/A%20paper%20kept%20here.pdf`;
  const leadsTo = (address) => new RegExp(`<h1 class="post__title post__title--text post__title--work">\\s*<a href="${address}" rel="noopener noreferrer" title="Where it is to be found">A paper kept here</a>`);
  // (set out, it has no pane of its pages beside it, and a way to open it alone)
  const setOut = (address) => new RegExp(`<div class="paper">\\s*<iframe class="paper__sheet" src="${address}#navpanes=0&amp;pagemode=none&amp;view=FitH" title="A paper kept here \\(PDF\\)" loading="lazy"></iframe>\\s*<p class="paper__open"><a href="${address}" target="_blank" rel="noopener">Open the PDF</a></p>\\s*</div>`);
  const page = await read(`/p/${id}`, "tomas");
  assert.match(page, leadsTo(called));
  assert.doesNotMatch(page, /paper-place|No PDF yet|Add a PDF/, "nothing holds the place of a paper that is there");
  assert.match(page, /<div class="prose work__text" data-article><p>The whole of it, <strong>typed out<\/strong>\.<\/p>\s*<p>In two paragraphs\.<\/p>\s*<\/div>/);
  assert.doesNotMatch(page, /class="paper"|<iframe|Open the PDF/, "a work that is read here as a text does not show its paper as well");
  assert.doesNotMatch(page, /a paper \(final\)/);
  // by that address it is the same paper, for a member and for nobody signed out, and is saved under the name it ends in
  assert.equal(sentTo(await get(called)), `/login?next=${encodeURIComponent(called)}`);
  const named = await get(called, "tomas");
  assert.equal(named.status, 200);
  assert.equal(named.headers.get("content-type"), "application/pdf");
  assert.equal(named.headers.get("content-disposition"), `inline; filename="A paper kept here.pdf"; filename*=UTF-8''A%20paper%20kept%20here.pdf`);
  assert.deepEqual(Buffer.from(await named.arrayBuffer()), PDF);
  assert.equal((await get(url, "tomas")).headers.get("content-disposition"), `inline; filename="A paper kept here.pdf"; filename*=UTF-8''A%20paper%20kept%20here.pdf`);
  for (const path of [`/papers/nothing/A%20paper.pdf`, `${url.replace(/\.pdf$/, "")}x/A%20paper.pdf`]) assert.equal((await get(path, "tomas")).status, 404, path);
  // a work whose link is anywhere else has no paper on its page, and one with no text no text
  const plain = await addWork({ title: "A paper elsewhere", medium: "Paper", link: "https://example.org/paper.pdf" });
  const elsewhere = await read(`/p/${plain}`, "tomas");
  assert.doesNotMatch(elsewhere, /class="paper"|<iframe|work__text/);
  // (the place a paper would have is held there instead, by a box smaller than a paper)
  assert.match(elsewhere, /<p class="paper-place"><span>No PDF yet<\/span><\/p>/);

  // where it is changed, the PDF stands in the link's place, with the name others see it by to be typed over (empty
  // while it goes by the work's title) and the way to open it; and the form has its text in the box
  const edit = await read(`/p/${id}/edit`, "zak");
  assert.match(edit, new RegExp(`<input id="link" name="link" type="text" inputmode="url" value="${url}"`));
  assert.match(edit, new RegExp(`<div class="paper-kept" data-paper-kept\\s*>[\\s\\S]*?name="paper_name"\\s+value=""[\\s\\S]*?<a class="paper-kept__act" href="${called}" target="_blank" rel="noopener" data-paper-open>Open</a>`));
  assert.doesNotMatch(edit, /A PDF is kept here|a paper \(final\)/);
  assert.match(edit, /<textarea[^>]*\sid="text"[^>]*>The whole of it, \*\*typed out\*\*\.\s+In two paragraphs\.<\/textarea>/);
  // given a name, it goes by that: on the work's page, in the address it is opened by, and as the copy that is saved
  sentTo(await post(`/p/${id}/edit`, "zak", { title: "A paper kept here", creator: "A. Scholar", medium: "Paper", link: url, paper_name: "  On Growth:  a study.pdf ", body: "Said of it.", text: "The whole of it, **typed out**.\n\nIn two paragraphs." }));
  assert.equal(db.prepare("SELECT title FROM documents").get().title, "On Growth: a study");
  const renamed = `${url.replace(/\.pdf$/, "")}/On%20Growth%3A%20a%20study.pdf`;
  assert.match(await read(`/p/${id}`, "tomas"), leadsTo(renamed));
  assert.match(await read(`/p/${id}/edit`, "zak"), /name="paper_name"\s+value="On Growth: a study"/);
  assert.equal((await get(renamed, "tomas")).headers.get("content-disposition"), `inline; filename="On Growth a study.pdf"; filename*=UTF-8''On%20Growth%3A%20a%20study.pdf`);
  // (the address it was first reached by still leads to it, whatever it ends in)
  assert.equal((await get(called, "tomas")).status, 200);
  // saved by a form that does not ask what it is called, it keeps its name; saved with the name emptied, it goes by the title again
  sentTo(await post(`/p/${id}/edit`, "zak", { title: "A paper kept here", creator: "A. Scholar", medium: "Paper", link: url, body: "Said of it.", text: "The whole of it, **typed out**.\n\nIn two paragraphs." }));
  assert.equal(db.prepare("SELECT title FROM documents").get().title, "On Growth: a study");
  sentTo(await post(`/p/${id}/edit`, "zak", { title: "A paper kept here", creator: "A. Scholar", medium: "Paper", link: url, paper_name: "", body: "Said of it.", text: "The whole of it, **typed out**.\n\nIn two paragraphs." }));
  assert.equal(db.prepare("SELECT title FROM documents").get().title, null);
  assert.match(await read(`/p/${id}`, "tomas"), leadsTo(called));
  // saved by a form that has no such box, the text stays as it was; saved with the box emptied, it is gone
  sentTo(await post(`/p/${id}/edit`, "zak", { title: "A paper kept here", creator: "A. Scholar", medium: "Paper", link: url, body: "Said of it, again." }));
  assert.deepEqual([posts.byId(id).work_text, posts.byId(id).body], ["The whole of it, **typed out**.\n\nIn two paragraphs.", "Said of it, again."]);
  sentTo(await post(`/p/${id}/edit`, "zak", { title: "A paper kept here", medium: "Paper", link: url, body: "", text: "" }));
  assert.equal(posts.byId(id).work_text, null);
  // and the paper, which is then all of the work that is kept here, is set out where the text was
  const bare = await read(`/p/${id}`, "tomas");
  assert.doesNotMatch(bare, /work__text/);
  assert.match(bare, setOut(called));
  assert.match(bare, leadsTo(called));

  // a piece that is written here has no such text, whatever is sent with it
  const piece = await publish({ title: "Not a work", body: "Its own text.", text: "Not kept." });
  assert.equal(posts.byId(piece).work_text, null);

  // deleting the work leaves the paper where it is: nothing is deleted that nobody pressed for
  assert.equal(sentTo(await post(`/p/${id}/delete`, "zak")), "/");
  assert.equal(sentTo(await post(`/p/${plain}/delete`, "zak")), "/");
  assert.equal(count(), 1);
  assert.equal((await get(url, "tomas")).status, 200);
});

test("the pictures of a work that is kept here whole have no captions under them", async () => {
  const { url } = await (await upload("zak", DOT)).json();
  const text = `It begins.\n\n![A dot, drawn in pencil](${url}#w=40 "After a dot, much enlarged")\n\nAnd goes on.`;
  const id = await addWork({ title: "A work with a picture in it", medium: "Essay", text });
  const page = await read(`/p/${id}`, "mira");
  // the picture is there, as wide as it was made and saying what it shows to whoever cannot see it
  assert.match(page, new RegExp(`<figure class="figure"><img src="${url}" alt="A dot, drawn in pencil" style="width:40%"[^>]*></figure>`));
  assert.doesNotMatch(page, /figcaption|After a dot/);
  // nothing was taken out of the text for that: the caption is kept as it was written, and is in the box where the text is changed
  assert.equal(posts.byId(id).work_text, text);
  assert.match(await read(`/p/${id}/edit`, "zak"), /After a dot, much enlarged/);
  // a piece written here shows the caption of the same picture, as it always has
  const piece = await publish({ title: "A piece with the same picture", body: text });
  assert.match(await read(`/p/${piece}`, "mira"), /<figcaption>After a dot, much enlarged<\/figcaption>/);
  sentTo(await post(`/p/${id}/delete`, "zak"));
  sentTo(await post(`/p/${piece}/delete`, "zak"));
});

test("a picture that was sized in the editor is as wide on the page as it was made", async () => {
  const { url } = await (await upload("zak", DOT)).json();
  const id = await publish({ title: "A picture, sized", body: `Before it.\n\n![A dot](${url}#w=40 "Made smaller")\n\n![Another](${url})` });
  const page = await read(`/p/${id}`, "mira");
  assert.match(page, new RegExp(`<figure class="figure"><img src="${url}" alt="A dot" style="width:40%"[^>]*><figcaption>Made smaller</figcaption></figure>`));
  assert.match(page, new RegExp(`<figure class="figure"><img src="${url}" alt="Another" loading="lazy" decoding="async" referrerpolicy="no-referrer"></figure>`));
  // what is kept is what was typed, the size with it
  assert.match(posts.byId(id).body, /#w=40 "Made smaller"\)/);
  // a picture is at the middle of the column unless it was put to a side of it, which is said after its address as its
  // size is, alone or with it; anything else said there is no picture's address, and is shown as the words it was
  const sided = await publish({ title: "Pictures, to a side", body: `![At the left](${url}#left)\n\n![At the right, smaller](${url}#w=35,right "Small")\n\n![Elsewhere](${url}#middle)\n\n![Twice](${url}#left,right)` });
  const sides = await read(`/p/${sided}`, "mira");
  assert.match(sides, new RegExp(`<figure class="figure figure--left"><img src="${url}" alt="At the left" loading="lazy"[^>]*></figure>`));
  assert.match(sides, new RegExp(`<figure class="figure figure--right"><img src="${url}" alt="At the right, smaller" style="width:35%"[^>]*><figcaption>Small</figcaption></figure>`));
  assert.equal(sides.match(/<figure class="figure[ "]/g).length, 2);
  assert.doesNotMatch(sides, /#middle"|#left,right"|src="[^"]*#/);
  assert.match(posts.byId(sided).body, /#left\)[\s\S]*#w=35,right "Small"\)/);
  sentTo(await post(`/p/${sided}/delete`, "zak"));
  // the box that is asked of a picture asks only for its caption: the script that asks is the one the page brings
  const script = await (await get("/static/editor.js", "zak")).text();
  assert.match(script, /Caption \(optional\)/);
  assert.doesNotMatch(script, /What it shows/);
  sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a piece opens on a larger capital only where that is asked for", async () => {
  const id = await publish({ title: "Opened plainly", body: "Gardens are made." });
  assert.match(await read(`/p/${id}`, "mira"), /<p>Gardens are made\.<\/p>/);
  assert.doesNotMatch(await read(`/p/${id}`, "mira"), /class="opens"/);
  await plainForum(async ({ get }) => {
    assert.match(await (await get(`/p/${id}`, "mira")).text(), /<p class="opens"><span class="initial" data-letter="G">G<\/span>ardens are made\.<\/p>/);
  }, { DROPCAPS: "on" });
  sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a piece's page brings what makes its contents, unless that is switched off", async () => {
  const id = await publish({ title: "In three parts", body: "It begins.\n\n# The first\n\nOne.\n\n# The second\n\nTwo.\n\n## A part of it\n\nAnd more." });
  const page = await read(`/p/${id}`, "mira");
  assert.match(page, /<script src="\/static\/contents\.js\?v=[^"]+" defer><\/script>/);
  // they are made on the page, from the headings the text has there: the page itself is sent as it always was
  assert.match(page, /<h2>The first<\/h2>[\s\S]*<h2>The second<\/h2>[\s\S]*<h3>A part of it<\/h3>/);
  assert.doesNotMatch(page, /class="toc/);
  const script = await (await get("/static/contents.js", "mira")).text();
  assert.match(script, /article\.post \.prose\[data-article\]/);
  assert.match(script, /headings\.length < 2/, "a piece without sections has no contents");
  // it leaves the reading to the reader: nothing is fetched or kept, and the wheel and the keys are not taken
  assert.doesNotMatch(script, /fetch\(|XMLHttpRequest|localStorage|sessionStorage|"wheel"|"keydown"/);
  // nowhere but on a piece, and on a work of the foundations that keeps its text here
  assert.doesNotMatch(await read("/corpus", "mira"), /contents\.js/);
  assert.doesNotMatch(await read(`/p/${id}/edit`, "zak"), /contents\.js/);
  const kept = await addWork({ title: "A work kept whole, in parts", text: "It begins.\n\n# The first\n\nOne.\n\n# Not shown {.unseen}\n\nTwo." });
  const whole = await read(`/p/${kept}`, "mira");
  assert.match(whole, /<script src="\/static\/contents\.js\?v=[^"]+" defer><\/script>/);
  assert.match(whole, /<div class="prose work__text" data-article>[\s\S]*<h2>The first<\/h2>[\s\S]*<h2 class="unseen">Not shown<\/h2>\s*<p>Two\.<\/p>/);
  // a text that says its own title has it set large at its head, and the page's small one is then only for what reads the page aloud;
  // the title is no section of the text
  const titled = await addWork({ title: "A work with its title over it", text: "# A work with its title over it {.title}\n\nIt begins.\n\n# The first\n\nOne.\n\n# The second\n\nTwo." });
  const under = await read(`/p/${titled}`, "mira");
  assert.match(under, /<h1 class="post__title post__title--text post__title--work visually-hidden">\s*A work with its title over it\s*<\/h1>/);
  assert.match(under, /<div class="prose work__text" data-article><h2 class="title">A work with its title over it<\/h2>/);
  assert.doesNotMatch(whole, /post__title--work visually-hidden/);
  assert.match(script, /classList\.contains\("title"\)/);
  const piece = await publish({ title: "A piece with its title over it", body: "# A piece with its title over it {.title}\n\nIt begins." });
  assert.match(await read(`/p/${piece}`, "mira"), /<h1 class="post__title post__title--text visually-hidden">/);
  // a picture that is said to be made of squares brings what moves them, and no other page does
  assert.doesNotMatch(under, /mosaic\.js/);
  const cut = await addWork({ title: "A work with a picture in squares", text: "![Cut up, and pieced together](/media/abcdefgh1234.jpg#grid=8x7)\n\nUnder it." });
  const squares = await read(`/p/${cut}`, "mira");
  assert.match(squares, /<script src="\/static\/mosaic\.js\?v=[^"]+" defer><\/script>/);
  assert.match(squares, /<figure class="figure figure--grid" data-grid="8x7"><img src="\/media\/abcdefgh1234\.jpg"/);
  const mosaic = await (await get("/static/mosaic.js", "mira")).text();
  assert.match(mosaic, /figure\.figure--grid\[data-grid\]/);
  assert.match(mosaic, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(mosaic, /fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
  // the form it is changed with has the mark as it was typed, and the editor keeps it where a picture is sized or put to a side
  assert.match(await read(`/p/${cut}/edit`, "zak"), /\/media\/abcdefgh1234\.jpg#grid=8x7\)/);
  assert.match(await (await get("/static/editor.js", "zak")).text(), /\[width && `w=\$\{width\}`, side, placedOf\(src\)\.grid\]/);
  // a picture that is said to be the net of a solid brings what folds it, and no other page does
  assert.doesNotMatch(squares, /fold\.js/);
  const net = await addWork({ title: "A work with a map that folds", text: "![The world, laid flat](/media/abcdefgh5678.webp#fold=dymaxion)\n\nUnder it." });
  const folds = await read(`/p/${net}`, "mira");
  assert.match(folds, /<script src="\/static\/fold\.js\?v=[^"]+" defer><\/script>/);
  assert.doesNotMatch(folds, /mosaic\.js/);
  assert.match(folds, /<figure class="figure figure--fold" data-fold="dymaxion"><img src="\/media\/abcdefgh5678\.webp"/);
  const fold = await (await get("/static/fold.js", "mira")).text();
  assert.match(fold, /figure\.figure--fold\[data-fold\]/);
  assert.match(fold, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(fold, /fetch\(|XMLHttpRequest|localStorage|sessionStorage/);
  // the net it knows is whole: every piece but the first hangs from one that comes before it, by an edge
  const pieces = [...fold.matchAll(/\{ at: \[(.+?)\], from: (-?\d+), by: (null|\[.+?\]) \}/g)];
  assert.equal(pieces.length, 22);
  assert.ok(pieces.every((piece, i) => (i === 0 ? piece[2] === "-1" && piece[3] === "null" : Number(piece[2]) >= 0 && Number(piece[2]) < i && piece[3] !== "null")));
  assert.match(await read(`/p/${net}/edit`, "zak"), /\/media\/abcdefgh5678\.webp#fold=dymaxion\)/);
  // so does a picture over which space is to be folded: the same script draws that, and it is not cut from the picture
  const space = await addWork({ title: "A work with space that folds", text: "![A sheet of points and lines](/media/abcdefgh9012.webp#fold=space)\n\nUnder it." });
  const bends = await read(`/p/${space}`, "mira");
  assert.match(bends, /<script src="\/static\/fold\.js\?v=[^"]+" defer><\/script>/);
  assert.match(bends, /<figure class="figure figure--fold" data-fold="space"><img src="\/media\/abcdefgh9012\.webp"/);
  assert.match(fold, /figure\.dataset\.fold === "space"/);
  assert.match(fold, /function laySpace\(figure, picture\)/);
  assert.match(await read(`/p/${space}/edit`, "zak"), /\/media\/abcdefgh9012\.webp#fold=space\)/);
  for (const each of [titled, piece, cut, net, space]) sentTo(await post(`/p/${each}/delete`, "zak"));
  const pointed = await addWork({ title: "A work that is only pointed to", link: "https://example.org/elsewhere" });
  assert.doesNotMatch(await read(`/p/${pointed}`, "mira"), /contents\.js/);
  // what a section begins with is let in as it is come down to, and what it ends with as it is come back up to,
  // each time; and never where stillness is asked for
  assert.match(script, /prefers-reduced-motion: reduce/);
  assert.match(script, /"entered--below" : "entered--above"/);
  const sheet = await (await get("/static/forum.css", "mira")).text();
  assert.match(sheet, /@keyframes section-entered-below \{\s*from \{\s*opacity: 0;\s*translate: 0 1\.5rem;/);
  assert.match(sheet, /@keyframes section-entered-above \{\s*from \{\s*opacity: 0;\s*translate: 0 -1\.5rem;/);
  assert.match(await (await get("/static/forum.css", "mira")).text(), /@media \(prefers-reduced-motion: reduce\), print \{\s*\.prose \.enters \{\s*opacity: 1;/);
  for (const each of [kept, pointed]) sentTo(await post(`/p/${each}/delete`, "zak"));
  await plainForum(async ({ get }) => {
    const plain = await (await get(`/p/${id}`, "mira")).text();
    assert.doesNotMatch(plain, /contents\.js/);
    assert.match(plain, /<h2>The first<\/h2>/);
  }, { CONTENTS: "off" });
  sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a work can be said to be foundational, and its title then stands in a lit frame under a star where the foundations are drawn", async () => {
  const plain = await addWork({ title: "A work like any other", medium: "Essay" });
  const founding = await addWork({ title: "On Beginnings", creator: "Ada Lovelace", medium: "Essay", foundational_asked: "1", foundational: "1" });
  assert.deepEqual([posts.byId(plain).foundational, posts.byId(founding).foundational], [0, 1]);
  const drawnIn = (page, id) => page.match(new RegExp(`<a\\s+class="node [^"]*"\\s+href="/p/${id}"[\\s\\S]*?</a>`))?.[0] ?? "";
  const frame = /<rect class="node__lightbox" x="-[\d.]+" y="-[\d.]+" width="[\d.]+" height="[\d.]+" rx="7" \/>\s*<path class="node__lodestar" transform="translate\(0 -[\d.]+\)" d="M[-\d. L]+Z" \/>/;
  let corpus = await read("/corpus", "mira");
  assert.match(drawnIn(corpus, founding), frame);
  // (the frame is behind the title, which is still what is read; and it is said to those who are read the page)
  assert.ok(drawnIn(corpus, founding).indexOf("node__lightbox") < drawnIn(corpus, founding).indexOf("<text "));
  assert.match(drawnIn(corpus, founding), /aria-label="On Beginnings — Ada Lovelace · Essay — a founding text"/);
  assert.doesNotMatch(drawnIn(corpus, plain), /node__lightbox|node__lodestar|a founding text/);
  // the frame stands about the title's plate, the star on the middle of its upper edge
  const plate = /<rect class="node__plate" x="(-[\d.]+)" y="(-[\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(drawnIn(corpus, founding)).slice(1).map(Number);
  const box = /<rect class="node__lightbox" x="(-[\d.]+)" y="(-[\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(drawnIn(corpus, founding)).slice(1).map(Number);
  assert.ok(box[0] < plate[0] && box[1] < plate[1] && box[0] + box[2] > plate[0] + plate[2] && box[1] + box[3] > plate[1] + plate[3]);
  assert.equal(Number(/node__lodestar" transform="translate\(0 (-[\d.]+)\)"/.exec(drawnIn(corpus, founding))[1]), box[1]);
  const sheet = await (await get("/static/forum.css", "mira")).text();
  assert.match(sheet, /\.node__lightbox \{[^}]*stroke: var\(--gilt\);[^}]*filter: drop-shadow/);
  assert.match(sheet, /\.node__lodestar \{[^}]*fill: var\(--gilt\);/);

  // its form says so, to those who keep the corpus, and only of a work
  const form = await read(`/p/${founding}/edit`, "zak");
  assert.match(form, /<input type="hidden" name="foundational_asked" value="1" \/>\s*<label class="check" title="[^"]+"\s*><input type="checkbox" name="foundational" value="1" checked \/> <span>Foundational<\/span><\/label\s*>/);
  const written = await publish({ title: "Not a work", body: "Written here." });
  assert.doesNotMatch(await read(`/p/${written}/edit`, "zak"), /name="foundational|Foundational/);
  sentTo(await post(`/p/${written}/delete`, "zak"));

  // what does not ask leaves it as it is kept: the panel a work is changed with on the corpus, and a form sent without the question
  assert.equal((await post("/corpus/node", "zak", { id: String(founding), title: "On Beginnings", medium: "Essay", published: "1", body: "" })).status, 303);
  assert.equal(posts.byId(founding).foundational, 1);
  assert.equal(sentTo(await post(`/p/${founding}/edit`, "zak", { title: "On Beginnings", creator: "Ada Lovelace", medium: "Essay", body: "", show_tell: "1" })), `/p/${founding}`);
  assert.deepEqual([posts.byId(founding).foundational, posts.byId(founding).show_tell], [1, 1]);
  // and the form that asks, with the box not ticked, takes it away; the work is then drawn as any other
  assert.equal(sentTo(await post(`/p/${founding}/edit`, "zak", { title: "On Beginnings", creator: "Ada Lovelace", medium: "Essay", body: "", foundational_asked: "1" })), `/p/${founding}`);
  assert.equal(posts.byId(founding).foundational, 0);
  corpus = await read("/corpus", "mira");
  assert.doesNotMatch(drawnIn(corpus, founding), /node__lightbox|node__lodestar|a founding text/);
  assert.match(drawnIn(corpus, founding), /aria-label="On Beginnings — Ada Lovelace · Essay"/);
  for (const id of [plain, founding]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a founding text can be given its place in the order they are read in, which is written before its title as a Roman numeral", async () => {
  const said = { creator: "Ada Lovelace", medium: "Essay", body: "", foundational_asked: "1", foundational: "1" };
  const first = await addWork({ title: "Read at the outset", ...said, reading: "1" });
  const fourth = await addWork({ title: "Read near the end", ...said, reading: " 4 " });
  const unplaced = await addWork({ title: "Read whenever", ...said, reading: "" });
  const plain = await addWork({ title: "No founding text", medium: "Essay", reading: "2" });
  assert.deepEqual([first, fourth, unplaced, plain].map((id) => posts.byId(id).reading), [1, 4, null, 2]);

  // the numeral stands before the title, in the title's own line, and is said to those who are read the page
  const drawnIn = (page, id) => page.match(new RegExp(`<a\\s+class="node [^"]*"\\s+href="/p/${id}"[\\s\\S]*?</a>`))?.[0] ?? "";
  const corpus = await read("/corpus", "mira");
  assert.match(drawnIn(corpus, first), /<tspan class="node__numeral"[^>]*>I\.\u00a0<\/tspan>\s*<tspan class="node__title"[^>]*>Read at the outset<\/tspan>/);
  assert.match(drawnIn(corpus, fourth), /<tspan class="node__numeral"[^>]*>IV\.\u00a0<\/tspan>\s*<tspan class="node__title"[^>]*>Read near the end<\/tspan>/);
  assert.match(drawnIn(corpus, first), /aria-label="Read at the outset — Ada Lovelace · Essay — a founding text, I in the order they are read in"/);
  assert.match(drawnIn(corpus, fourth), /aria-label="Read near the end — Ada Lovelace · Essay — a founding text, IV in the order they are read in"/);
  // one with no place in the order has none, and neither has a work that is no founding text, whatever was typed of it
  assert.doesNotMatch(drawnIn(corpus, unplaced), /node__numeral|in the order/);
  assert.match(drawnIn(corpus, unplaced), /aria-label="Read whenever — Ada Lovelace · Essay — a founding text"/);
  assert.doesNotMatch(drawnIn(corpus, plain), /node__numeral|in the order|a founding text/);
  assert.match(await (await get("/static/forum.css", "mira")).text(), /\.node__numeral \{[^}]*fill: [^;}]*var\(--gilt\)/);

  // the founding texts stand nearer the middle of the sheet than the work that is none
  const middle = /data-origin="([\d.]+) ([\d.]+)"/.exec(corpus).slice(1).map(Number);
  const placeOf = (id) => /transform="translate\((-?[\d.]+)[ ,](-?[\d.]+)\)"/.exec(drawnIn(corpus, id)).slice(1).map(Number);
  const far = (id) => Math.hypot(placeOf(id)[0] - middle[0], placeOf(id)[1] - middle[1]);
  for (const id of [first, fourth, unplaced]) assert.ok(far(id) < far(plain), `${id} is nearer the middle`);

  // the form begins with the place that is kept
  assert.match(await read(`/p/${fourth}/edit`, "zak"), /<input type="text" name="reading" value="4" inputmode="numeric"/);
  assert.match(await read(`/p/${unplaced}/edit`, "zak"), /<input type="text" name="reading" value="" inputmode="numeric"/);
  // what is no place in the order is not kept: the form comes back saying so, with what was typed, and nothing is changed
  for (const typed of ["0", "four", "IV", "1.5", "-2", "100", '"><b>']) {
    const refused = await post(`/p/${fourth}/edit`, "zak", { title: "Read near the end, changed", ...said, reading: typed });
    assert.equal(refused.status, 422, typed);
    const page = await refused.text();
    assert.match(page, /The reading order is a number from 1 to 99: 1 for the text that is read first\. Leave it empty for a text that has no place in it\./, typed);
    assert.doesNotMatch(page, /<b>"/);
    assert.deepEqual([posts.byId(fourth).reading, posts.byId(fourth).title], [4, "Read near the end"], typed);
  }
  // what does not ask leaves it as it is kept: the panel a work is changed with on the corpus, and a form sent without the field
  assert.equal((await post("/corpus/node", "zak", { id: String(fourth), title: "Read near the end", medium: "Essay", published: "1", body: "" })).status, 303);
  assert.equal(sentTo(await post(`/p/${fourth}/edit`, "zak", { title: "Read near the end", ...said })), `/p/${fourth}`);
  assert.deepEqual([posts.byId(fourth).reading, posts.byId(fourth).foundational], [4, 1]);
  // a text that is no longer a founding one keeps the place it had, for the day it is one again, and is drawn without it
  assert.equal(sentTo(await post(`/p/${fourth}/edit`, "zak", { title: "Read near the end", creator: "Ada Lovelace", medium: "Essay", body: "", foundational_asked: "1", reading: "4" })), `/p/${fourth}`);
  assert.deepEqual([posts.byId(fourth).reading, posts.byId(fourth).foundational], [4, 0]);
  assert.doesNotMatch(drawnIn(await read("/corpus", "mira"), fourth), /node__numeral|in the order/);
  // the place is changed by typing another, and taken away by leaving the field empty
  assert.equal(sentTo(await post(`/p/${fourth}/edit`, "zak", { title: "Read near the end", ...said, reading: "12" })), `/p/${fourth}`);
  assert.equal(posts.byId(fourth).reading, 12);
  assert.match(drawnIn(await read("/corpus", "mira"), fourth), /<tspan class="node__numeral"[^>]*>XII\.\u00a0<\/tspan>/);
  assert.equal(sentTo(await post(`/p/${fourth}/edit`, "zak", { title: "Read near the end", ...said, reading: "" })), `/p/${fourth}`);
  assert.equal(posts.byId(fourth).reading, null);
  assert.doesNotMatch(drawnIn(await read("/corpus", "mira"), fourth), /node__numeral/);
  for (const id of [first, fourth, unplaced, plain]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a piece's title stands at the head of its text, and is not said twice where the text opens with it", async () => {
  const plain = await publish({ title: "A title over its text", body: "The text begins at once." });
  const page = await read(`/p/${plain}`, "mira");
  assert.match(page, /<article class="post post--text">/);
  assert.match(page, /<h1 class="post__title post__title--text">A title over its text<\/h1>/);

  // where the text opens with the title, in bold or as a heading, the page's own is kept for what reads the page aloud, and not shown
  for (const [title, opening] of [
    ["Said once", "**Said once**"],
    ["Said once, as a heading", "# Said once, as a heading"],
    ["It's said ONCE", "*it’s said once*"],
  ]) {
    const id = await publish({ title, body: `${opening}\n\nAnd then the text.` });
    assert.match(await read(`/p/${id}`, "mira"), /<h1 class="post__title post__title--text visually-hidden">/, title);
  }
  // a text that only begins with the same words is not one that opens with its title
  const longer = await publish({ title: "Said", body: "Said the spider to the fly." });
  assert.doesNotMatch(await read(`/p/${longer}`, "mira"), /post__title--text visually-hidden/);
});

test("the bar over the text has a tool that makes a link, beside bold and italic", async () => {
  const form = await read("/write", "zak");
  assert.match(
    form,
    /data-do="bold"[\s\S]{0,400}data-do="italic"[\s\S]{0,400}<button class="tool tool--pictured" type="button" data-do="link" title="Insert link" aria-label="Insert link" data-key="K">\s*<svg/
  );
  assert.equal(form.match(/data-do="link"/g).length, 1);
  // beside the link is what adds a picture, and after them what puts a picture to the left, the middle or the right of
  // the column: three buttons that are of no use until a picture is pressed
  assert.match(form, /data-do="link"[\s\S]{0,900}<button class="tool tool--pictured" type="button" data-do="picture" title="Add pictures from this device" aria-label="Add pictures">/);
  assert.deepEqual(
    [...form.matchAll(/<button\s+class="tool tool--pictured"\s+type="button"\s+data-do="(\w+)"\s+data-side="(\w+)"\s+title="(\w+): press a picture first"\s+aria-label="[^"]+"\s+aria-pressed="false"\s+disabled\s*>/g)].map((found) => found.slice(1, 4)),
    [["left", "left", "Left"], ["centre", "centre", "Centre"], ["right", "right", "Right"]]
  );
  // (a new piece has nothing yet to be commented on; a piece that is edited has the way to its comments in the same group)
  assert.doesNotMatch(form, /data-remark\b/);
  const piece = await publish({ title: "With a bar over it", body: "Words." });
  assert.match(await read(`/p/${piece}/edit`, "zak"), /data-do="link"[\s\S]{0,900}<button class="tool tool--pictured tool--count"[^>]*data-remark[^>]*>[\s\S]{0,900}data-do="picture"/);
  sentTo(await post(`/p/${piece}/delete`, "zak"));
});

test("the page of the canon is put away unless it is asked for: nothing leads to it, and what is canon is kept as it is", async () => {
  const article = await publish({ title: "Canon, with its page put away", body: "Set down by the main admin." });
  assert.equal(posts.byId(article).canon, 1);
  // (asked for, as it is in these tests, the piece is tagged and the tag leads to the page)
  assert.match(await read(`/p/${article}`, "mira"), CANON_TAG);
  await plainForum(async (plain) => {
    // the address leads to the corpus, for a member and an admin; signed out, to the door as every page does
    for (const who of ["mira", "zak"]) {
      const asked = await plain.get("/canon", who);
      assert.deepEqual([asked.status, asked.headers.get("location")], [303, "/corpus"], who);
    }
    assert.equal((await plain.get("/canon")).headers.get("location"), "/login?next=%2Fcanon");
    // and no page says Canon, or leads there
    for (const path of [`/p/${article}`, "/", "/corpus", "/m/zak"]) {
      const page = await plain.get(path, "zak");
      assert.equal(page.status, 200, path);
      assert.doesNotMatch(await page.text(), /href="\/canon"|tag--canon/, path);
    }
  });
  // what is canon is still marked so where it is kept, for the day the page comes back
  assert.equal(posts.byId(article).canon, 1);
  assert.match(await read("/canon", "mira"), new RegExp(`href="/p/${article}"`));
  sentTo(await post(`/p/${article}/delete`, "zak"));
});

test("those who edit comment on a piece between themselves, where it is edited, and nobody else reads what they say", async () => {
  const id = await publish({ title: "Commented on by its editors", body: "A passage that could be clearer. And another." });
  const edit = `/p/${id}/edit`;
  const blank = await read(edit, "zak");
  assert.match(blank, /<section class="remarks" id="comments" data-remarks aria-labelledby="remarks-title">/);
  // they are called Comments, and are said to be internal only
  assert.match(blank, /<h2 class="section-title" id="remarks-title">Comments<\/h2>/);
  assert.match(blank, /<p class="hint remarks__hint">Internal only<\/p>/);
  assert.doesNotMatch(blank, /Internal comments/);
  // the one that is being written is a card with whose it will be at its head, by the first of their names
  assert.match(blank, /<form class="form remark-form" method="post" action="\/p\/\d+\/comments">[\s\S]*?<p class="remark__who"><span class="remark__mark" aria-hidden="true">Z<\/span> <strong>Zak<\/strong><\/p>[\s\S]*?placeholder="Comment or mention others with @"[\s\S]*?<button class="remark-form__cancel" type="reset" data-remark-cancel>Cancel<\/button>\s*<button class="remark-form__send" type="submit">Comment<\/button>/);
  assert.match(blank, /<p class="empty empty--remarks" data-count="0">No comments yet\.<\/p>/);
  assert.match(blank, /<button class="tool tool--pictured tool--count"[^>]*data-remark[^>]*>/);
  assert.match(blank, /<script src="\/static\/remarks\.js\?v=\w+" defer><\/script>/);
  // a new piece has none yet to be commented on
  assert.doesNotMatch(await read("/write", "zak"), /data-remarks|remarks\.js|data-remark\b/);

  const say = (who, fields, how) => post(`/p/${id}/comments`, who, fields, how);
  assert.equal((await say("zak", { body: "   " })).status, 422);
  assert.equal((await say("zak", { body: "x".repeat(4001) })).status, 422);
  assert.equal((await say("zak", { body: "No token." }, { csrf: false })).status, 403);
  assert.equal((await say("mira", { body: "A member's." })).status, 403);
  assert.equal(sentTo(await say("zak", { quote: "A passage that\n could be clearer.", body: "Is <this> what is meant?\n\nSay it plainly." })), `${edit}#comments`);
  const [first] = db.prepare("SELECT * FROM post_comments WHERE post_id = ?").all(id);
  assert.deepEqual([first.user_id, first.quote, first.body, first.resolved_at, first.removed_at], [people.zak.id, "A passage that could be clearer.", "Is <this> what is meant?\n\nSay it plainly.", null, null]);

  const shown = await read(edit, "zak");
  assert.match(shown, /<ol class="remarks__list" data-count="1">/);
  // who made it is said by the first of their names, with its first letter in a mark before it; when it was made is not said
  assert.match(shown, new RegExp(`<li class="remark" id="comment-${first.id}">\\s*<div class="remark__head">\\s*<p class="remark__who">\\s*<span class="remark__mark" aria-hidden="true">Z</span>\\s*<strong>Zak</strong>[\\s\\S]*?<div class="remark__acts">[\\s\\S]*?Resolve[\\s\\S]*?Delete[\\s\\S]*?</div>\\s*</div>\\s*<blockquote class="note__quote remark__quote">A passage that could be clearer\\.</blockquote>[\\s\\S]*?<p>Is &lt;this&gt; what is meant\\?</p>\\s*<p>Say it plainly\\.</p>`));
  assert.doesNotMatch(shown.slice(shown.indexOf(`id="comment-${first.id}"`), shown.indexOf("</li>", shown.indexOf(`id="comment-${first.id}"`))), /<time|Zak Hurst/);
  // nothing of it is on the piece's own page, for a member or for an admin, and nothing of it is found by a search
  for (const who of ["mira", "zak"]) assert.doesNotMatch(await read(`/p/${id}`, who), /Say it plainly|Internal comments|data-remarks/, who);
  assert.doesNotMatch(await read("/search?q=plainly", "mira"), /Say it plainly/);
  // the page it is on is not a member's to open
  assert.notEqual((await get(edit, "mira")).status, 200);

  // a sub-admin who edits is one of those it is between; one who only writes is not
  const editor = await newcomer("edith", "Edith Marlow");
  const writer = await newcomer("walt", "Walt Ferris");
  users.setPermissions(editor.id, ["edit"]);
  users.setPermissions(writer.id, ["write"]);
  assert.equal((await say("walt", { body: "A writer's." })).status, 403);
  assert.match(await read(edit, "edith"), /Say it plainly\./);
  // the page's own script asks for the list as it now is, and is given it
  const answered = await fetch(`${base}/p/${id}/comments`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: base, Cookie: editor.cookie, Accept: "application/json" },
    body: new URLSearchParams({ _csrf: editor.csrf, body: "It is, I think." }),
  });
  assert.equal(answered.status, 200);
  const { html } = await answered.json();
  assert.match(html, /^<ol class="remarks__list" data-count="2">/);
  assert.match(html, /<strong>Edith<\/strong>[\s\S]*It is, I think\./);
  const second = db.prepare("SELECT id FROM post_comments WHERE post_id = ? AND user_id = ?").get(id, editor.id).id;

  // one that is settled is marked so, and can be opened again
  assert.equal(sentTo(await post(`/comments/${first.id}/resolve`, "edith", { to: "resolved" })), `${edit}#comments`);
  let kept = db.prepare("SELECT * FROM post_comments WHERE id = ?").get(first.id);
  assert.ok(kept.resolved_at);
  assert.equal(kept.resolved_by, editor.id);
  const settled = await read(edit, "zak");
  assert.match(settled, /<ol class="remarks__list" data-count="1">/);
  assert.match(settled, new RegExp(`<li class="remark is-resolved" id="comment-${first.id}">[\\s\\S]*?<span class="remark__state">Resolved</span>[\\s\\S]*?value="open">\\s*Reopen`));
  sentTo(await post(`/comments/${first.id}/resolve`, "zak", { to: "open" }));
  kept = db.prepare("SELECT * FROM post_comments WHERE id = ?").get(first.id);
  assert.deepEqual([kept.resolved_at, kept.resolved_by], [null, null]);
  assert.equal((await post(`/comments/${first.id}/resolve`, "mira", { to: "resolved" })).status, 403);
  assert.equal((await post("/comments/999999/resolve", "zak", { to: "resolved" })).status, 404);

  // a comment is deleted by whoever made it, or by an admin: it is gone from the page, and what it said is still kept
  assert.equal((await post(`/comments/${first.id}/remove`, "edith")).status, 403);
  assert.doesNotMatch(await read(edit, "edith"), new RegExp(`action="/comments/${first.id}/remove"`));
  assert.match(await read(edit, "edith"), new RegExp(`action="/comments/${second}/remove"`));
  assert.equal(sentTo(await post(`/comments/${second}/remove`, "edith")), `${edit}#comments`);
  assert.equal(sentTo(await post(`/comments/${first.id}/remove`, "zak")), `${edit}#comments`);
  assert.match(await read(edit, "zak"), /No comments yet\./);
  const rows = db.prepare("SELECT body, removed_at, removed_by FROM post_comments WHERE post_id = ? ORDER BY id").all(id);
  assert.deepEqual(rows.map((row) => row.body), ["Is <this> what is meant?\n\nSay it plainly.", "It is, I think."]);
  assert.ok(rows.every((row) => row.removed_at));
  assert.deepEqual(rows.map((row) => row.removed_by), [people.zak.id, editor.id]);

  // a foundation, which is not edited as a piece is, has none
  const work = await addWork({ title: "A work nobody comments on" });
  assert.equal((await post(`/p/${work}/comments`, "zak", { body: "On a work." })).status, 404);
  users.setPermissions(editor.id, []);
  users.setPermissions(writer.id, []);
});

test("a member's page is what they have written here, in the order Editorial keeps, and leads to the corpus with it lit", async () => {
  const iris = await newcomer("iris", "Iris Calloway", "admin");
  const one = await publish({ title: "Iris: the first written", body: "One." }, "iris");
  const two = await publish({ title: "Iris: the second written", body: "Two." }, "iris");
  const three = await publish({ title: "Iris: the third written", body: "Three." }, "iris");
  const unseen = Number(sentTo(await post("/write", "iris", { title: "Iris: not yet published", body: "Half.", status: "draft" })).match(/\d+/)[0]);
  const work = await addWork({ title: "Iris: a foundation she added", creator: "Someone Else" }, "iris");
  // Editorial's order is set by hand: the third, the first, the second
  sentTo(await post("/order", "zak", { ids: [three, one, two].join(" ") }));

  const page = await read("/m/iris", "mira");
  assert.match(page, /<h1 class="page-title page-title--member">Iris Calloway<\/h1>/);
  // under her name, how she is tagged and the way to the corpus: no role, no standing, and no "and works"
  const lead = page.match(/<h1 class="page-title page-title--member">[\s\S]*?<p class="hint">([\s\S]*?)<\/p>/)[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  assert.equal(lead, "Tag Iris Calloway by writing @iris · In the corpus");
  assert.match(page, /<h2 class="section-title">Writing<\/h2>/);
  assert.doesNotMatch(page, /and works|Admin ·|Sub-admin|Member ·/i);
  // her pieces alone, in Editorial's order: no foundation, and nothing that is not published
  const listed = [...page.match(/<ul class="index index--own">([\s\S]*?)<\/ul>/)[1].matchAll(/href="\/p\/(\d+)"/g)].map((found) => Number(found[1]));
  assert.deepEqual(listed, [three, one, two]);
  assert.ok(!listed.includes(work) && !listed.includes(unseen));
  // her own page says so to her, and leads to her preferences
  assert.match(await read("/m/iris", "iris"), /Others tag you by writing\s*<code>@iris<\/code>\s*· <a href="\/account">Preferences<\/a>/);

  // the corpus, asked for by her name, is the corpus as it is, with what she wrote lit and no line more than there was
  assert.match(page, /<a href="\/corpus\?by=iris#apocrypha">In the corpus<\/a>/);
  const all = await read("/corpus", "mira");
  const lit = await read("/corpus?by=iris", "mira");
  /* what is written here is listed there, a row to a piece */
  const nodes = (corpus) => [...corpus.matchAll(/<tr id="p(\d+)" class="([^"]*)">/g)].map((found) => [Number(found[1]), /\bis-lit\b/.test(found[2])]);
  assert.deepEqual(nodes(lit).filter(([, on]) => on).map(([each]) => each).sort((a, b) => a - b), [one, two, three]);
  assert.deepEqual(nodes(lit).map(([each]) => each), nodes(all).map(([each]) => each), "the same titles, in the same places");
  assert.ok(nodes(all).length >= 3 && nodes(all).every(([, on]) => !on));
  assert.deepEqual(nodes(all).map(([each]) => each).filter((each) => [one, two, three].includes(each)), [three, one, two], "in the order Editorial keeps");
  assert.match(lit, /<div class="corpus__feed corpus__feed--lit">/);
  assert.match(lit, /class="graph[^"]* graph--lit"/, "and the foundations, over them, fall back");
  assert.match(lit, /What <strong>Iris Calloway<\/strong> wrote is lit · <a href="\/corpus">Show all alike<\/a>/);
  assert.match(await read("/corpus?by=iris&layer=apocrypha", "mira"), /<div class="corpus__feed corpus__feed--lit">/, "as it is where it was asked for before");
  // a name nobody has, or someone who has written nothing, lights nothing: the corpus is there as it is
  for (const by of ["nobody-by-that-name", "tomas%3Cscript%3E"]) {
    const plain = await get(`/corpus?by=${by}`, "mira");
    assert.equal(plain.status, 200);
    assert.doesNotMatch(await plain.text(), /is-lit|graph--lit|corpus__feed--lit|wrote is lit/);
  }
});

test("the piece the corpus is headed by is not drawn on it or listed, has nothing written under it, and is lettered larger than any other title where it is drawn about itself", async () => {
  const head = posts.centre();
  assert.ok(head, "there is a piece at the head of the corpus");
  const corpus = await read("/corpus", "mira");
  // the page is titled Corpus and nothing else: no title to press over it, and no line of what the forum is for
  assert.match(corpus, /<h1 class="page-title page-title--corpus">Corpus<\/h1>/);
  assert.equal(corpus.match(/<h1/g).length, 1);
  assert.doesNotMatch(corpus, /keystone|For future humans|node__motto|\sdata-main\s|data-keystone/);
  assert.doesNotMatch(corpus, new RegExp(`data-id="p${head.id}"|<tr id="p${head.id}"`));
  for (const file of ["corpus.js", "forum.css"]) assert.doesNotMatch(await read(`/static/${file}`, "mira"), /keystone|For future humans/, file);
  // where it is drawn, about itself, it is lettered larger than any other title, and there too nothing is written under it
  const about = await read(`/corpus?around=p${head.id}&reach=all`, "mira");
  const main = about.match(/<a\s+class="node [^"]*"[^>]*data-main[^>]*>[\s\S]*?<\/a>/)?.[0];
  assert.ok(main, "it is drawn at the centre of what surrounds it");
  assert.doesNotMatch(about, /node__motto|For future humans|keystone/);
  const size = (node) => Number(node.match(/font-size(?:="|:\s*)([\d.]+)/)[1]);
  const others = [...about.matchAll(/<a\s+class="node [^"]*"[^>]*>[\s\S]*?<\/a>/g)].map((found) => found[0]).filter((node) => !/data-main/.test(node));
  assert.ok(others.every((node) => size(node) < size(main)));
  // that view is headed as every view of the corpus is
  assert.match(about, /<div class="corpus__head">\s*<div class="corpus__lead">\s*<h1 class="page-title page-title--corpus">Corpus<\/h1>/);
});

/* ------------------------------- what is marked and said in the list of every piece */

test("those who edit mark a title in Editorial, struck through or highlighted; nothing else of the piece is changed by it; the few words once noted of a foundation are put away, and kept", async () => {
  const piece = await publish({ title: "A title to be marked", body: "As it is." });
  const draft = await publish({ title: "A draft to be marked", body: "Not out.", status: "draft" });
  const work = await addWork({ title: "A work to be noted", creator: "Ada Quill", medium: "Essay" });
  const rowIn = (page, id) => page.match(new RegExp(`<tr data-id="${id}"[^>]*>[\\s\\S]*?</tr>`))[0];
  const row = async (id, who = "zak") => rowIn(await read("/", who), id);
  const quietly = (path, fields) =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
      body: new URLSearchParams([["_csrf", people.zak.csrf], ...fields]),
    });

  // after each title are two small buttons, each a form of its own: one strikes the title through, one highlights it; and third
  // and last after them, the chatbox of what is said of the piece
  let listed = await row(piece);
  assert.match(listed, new RegExp(`^<tr data-id="${piece}">`), "a title is not marked until someone marks it");
  assert.match(
    listed,
    new RegExp(
      `<span class="ledger__marks">\\s*<form method="post" action="/p/${piece}/mark" data-mark="struck">[\\s\\S]*?<input type="hidden" name="struck" value="1" />\\s*<button class="mark-tool mark-tool--struck" type="submit" title="Strike through" aria-label="Strike through: A title to be marked" aria-pressed="false">[\\s\\S]*?</form>\\s*<form method="post" action="/p/${piece}/mark" data-mark="highlit">[\\s\\S]*?<input type="hidden" name="highlit" value="1" />\\s*<button class="mark-tool mark-tool--highlit" type="submit" title="Highlight" aria-label="Highlight: A title to be marked" aria-pressed="false">[\\s\\S]*?</form>\\s*<details class="flag" data-flag>[\\s\\S]*?</details>\\s*</span>`
    )
  );
  assert.equal(listed.match(/<span class="ledger__marks">/g).length, 1);
  for (const id of [draft, work]) assert.match(await row(id), new RegExp(`action="/p/${id}/mark" data-mark="struck">[\\s\\S]*?action="/p/${id}/mark" data-mark="highlit">`), "of the foundations too, and of what is not published");

  // struck through, the row says so, and the button is pressed and offers to take the mark off
  const before = { ...posts.byId(piece) };
  const mark = (id, fields, who = "zak", how) => post(`/p/${id}/mark`, who, fields, how);
  assert.equal(sentTo(await mark(piece, { struck: "1" })), "/");
  listed = await row(piece);
  assert.match(listed, new RegExp(`^<tr data-id="${piece}" class="is-struck">`));
  assert.match(listed, /<input type="hidden" name="struck" value="0" \/>\s*<button class="mark-tool mark-tool--struck"[^>]*aria-pressed="true">/);
  assert.match(listed, /<input type="hidden" name="highlit" value="1" \/>\s*<button class="mark-tool mark-tool--highlit"[^>]*aria-pressed="false">/);
  // each is said by itself: highlighting leaves the line through it, and taking the line off leaves the highlight
  assert.equal(sentTo(await mark(piece, { highlit: "1" })), "/");
  assert.match(await row(piece), new RegExp(`^<tr data-id="${piece}" class="is-struck is-highlit">`));
  // it changes nothing else of the piece: not its text, not how far along it is, not even when it was last changed
  assert.deepEqual({ ...posts.byId(piece) }, { ...before, struck: 1, highlit: 1 });
  assert.equal(sentTo(await mark(piece, { struck: "0" })), "/");
  assert.match(await row(piece), new RegExp(`^<tr data-id="${piece}" class="is-highlit">`));
  // a form that speaks of neither changes neither
  assert.equal(sentTo(await mark(piece, {})), "/");
  assert.deepEqual([posts.byId(piece).struck, posts.byId(piece).highlit], [0, 1]);
  // to the script that marks a title as soon as its button is pressed, the answer is a word and not a page
  const quiet = await quietly(`/p/${draft}/mark`, [["struck", "1"]]);
  assert.deepEqual([quiet.status, await quiet.json()], [200, { ok: true }]);
  assert.deepEqual([posts.byId(draft).struck, posts.byId(draft).highlit, posts.byId(draft).status], [1, 0, "draft"]);
  sentTo(await mark(work, { highlit: "1" }));
  assert.match(await row(work), new RegExp(`^<tr data-id="${work}" class="is-highlit">`));
  // it is said in the list and nowhere else: not on the piece's page, and not on the corpus
  assert.doesNotMatch(await read(`/p/${piece}`, "mira"), /is-struck|is-highlit|mark-tool/);
  const corpus = await read("/corpus", "mira");
  assert.match(corpus, new RegExp(`<tr id="p${piece}" class="">`));
  assert.doesNotMatch(corpus, /is-struck|is-highlit|mark-tool|data-mark/);
  // it is for those who edit, of a piece that is there, with the page's token
  assert.equal((await mark(piece, { struck: "1" }, "mira")).status, 403);
  await publishing("mira", async () => assert.equal((await mark(piece, { struck: "1" }, "mira")).status, 403));
  assert.equal((await mark(piece, { struck: "1" }, "zak", { csrf: false })).status, 403);
  assert.equal((await mark(999999, { struck: "1" })).status, 404);
  assert.deepEqual([posts.byId(piece).struck, posts.byId(piece).highlit], [0, 1]);

  // where one of the apocrypha has its status, a foundation had a note: a few words. That column is put away: what is said of a
  // foundation is said in its comments. The table of the foundations has no heading for it and no row a box for it
  const note = (id, fields, who = "zak", how) => post(`/p/${id}/note`, who, fields, how);
  let list = await read("/", "zak");
  const foundations = list.match(/<table class="members ledger ledger--foundations">[\s\S]*?<\/table>/)[0];
  assert.deepEqual([...foundations.match(/<thead>[\s\S]*?<\/thead>/)[0].matchAll(/<th\s[^>]*>(?:<span[^>]*>)?\s*(?:<a[^>]*>)?([^<]+)</g)].map((found) => found[1].trim()), ["Order", "Foundations", "Published", "Missionaria", "Add Foundation"]);
  assert.doesNotMatch(list, /data-note|ledger__note|ledger__status--note|>Note</);
  assert.doesNotMatch(await row(work), /<select|data-status|data-reviewer|ledger__status/);
  // what was noted is kept, and no saving takes it away: the work's own form does not ask, and leaves it and how its title is marked
  posts.setNote(work, "ask Ada first");
  const noted = { ...posts.byId(work) };
  sentTo(await post(`/p/${work}/edit`, "zak", { title: "A work to be noted", creator: "Ada Quill", medium: "Essay", body: "Said of it." }));
  assert.deepEqual([posts.byId(work).note, posts.byId(work).highlit, posts.byId(work).body], ["ask Ada first", 1, "Said of it."]);
  sentTo(await post("/corpus/node", "zak", [["id", String(work)], ["title", "A work to be noted"], ["medium", "Essay"], ["body", "Said of it."], ["published", "0"], ["published", "1"]]));
  sentTo(await mark(work, { struck: "1" }));
  sentTo(await mark(work, { struck: "0" }));
  assert.equal(posts.byId(work).note, noted.note);
  sentTo(await revise(piece, { title: "A title to be marked", body: "Reworded." }));
  assert.deepEqual([posts.byId(piece).struck, posts.byId(piece).highlit], [0, 1]);

  // asked for, the column is there again as it was, with what was noted in it: a few words, typed as they are, with nothing to
  // choose from; and it is saved as it was
  await plainForum(
    async (plain) => {
      const page = await (await plain.get("/", "zak")).text();
      const its = rowIn(page, work);
      assert.match(page, /<th scope="col" class="ledger__status">Note<\/th>/);
      assert.match(
        its,
        new RegExp(
          `<td class="ledger__status ledger__status--note">\\s*<div class="ledger__said">\\s*<form method="post" action="/p/${work}/note" data-note>[\\s\\S]*?<input class="ledger__reviewer ledger__note" name="note" value="ask Ada first" maxlength="200" aria-label="Note on A work to be noted" autocomplete="off" />\\s*<button class="link" type="submit">Set</button>\\s*</form>`
        )
      );
      assert.doesNotMatch(rowIn(page, piece), /data-note|ledger__note/, "one of the apocrypha has its status there");
      const was = { ...posts.byId(work) };
      assert.equal((await plain.post(`/p/${work}/note`, "zak", { note: "  needs   both\nlinks <soon> " })).status, 303);
      assert.deepEqual({ ...posts.byId(work) }, { ...was, note: "needs both links <soon>" }, "and nothing else of the work is changed");
      assert.match(rowIn(await (await plain.get("/", "zak")).text(), work), /name="note" value="needs both links &lt;soon&gt;" maxlength="200"/);
    },
    { LEDGER_NOTES: "on" }
  );
  // it is kept short; a form that does not speak of it leaves it; emptied on purpose, it is gone
  sentTo(await note(work, { note: "x".repeat(300) }));
  assert.equal(posts.byId(work).note, "x".repeat(200));
  const quieter = await quietly(`/p/${work}/note`, [["note", "ask Ada first"]]);
  assert.deepEqual([quieter.status, await quieter.json()], [200, { ok: true }]);
  assert.equal(sentTo(await note(work, {})), "/");
  assert.equal(posts.byId(work).note, "ask Ada first");
  // it is for those who edit, with the page's token
  assert.equal((await note(work, { note: "Mine to say?" }, "mira")).status, 403);
  assert.equal((await note(work, { note: "No token." }, "zak", { csrf: false })).status, 403);
  assert.equal((await note(999999, { note: "Of nothing." })).status, 404);
  assert.equal(posts.byId(work).note, "ask Ada first");
  sentTo(await note(work, { note: "" }));
  assert.equal(posts.byId(work).note, null);

  for (const id of [piece, draft, work]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("each piece has a chatbox in Editorial, third after its title, which counts what those who edit have said of it and opens on the thread; a thread is resolved whole and kept, and a comment is reworded by whoever made it", async () => {
  const waiting = await publish({ title: "Flagged while it waits", body: "To be looked over.", status: "draft" });
  sentTo(await post(`/p/${waiting}/status`, "zak", { status: "needs-review", reviewer: "Mira" }));
  const work = await addWork({ title: "A work that is flagged", creator: "Ada Quill" });
  const rowIn = (page, id) => page.match(new RegExp(`<tr data-id="${id}"[^>]*>[\\s\\S]*?</tr>`))[0];
  const row = async (id, who = "zak") => rowIn(await read("/", who), id);
  const all = (id) => db.prepare("SELECT * FROM post_comments WHERE post_id = ? ORDER BY id").all(id);
  const open = (id) => all(id).filter((each) => !each.resolved_at && !each.removed_at);

  // the chatbox is the third and last of the marks after a title, after the two it is marked with. It has no number until
  // something is said, and opens on a box to say it in: one line, with the word that sends it under it
  let listed = await row(waiting);
  assert.match(
    listed,
    new RegExp(
      `<div class="ledger__line">\\s*<strong[\\s\\S]*?</strong\\s*>\\s*<span class="ledger__marks">\\s*<form method="post" action="/p/${waiting}/mark" data-mark="struck">[\\s\\S]*?</form>\\s*<form method="post" action="/p/${waiting}/mark" data-mark="highlit">[\\s\\S]*?</form>\\s*<details class="flag" data-flag>\\s*<summary class="flag__mark" title="Comment" aria-label="Comments on Flagged while it waits">\\s*<svg class="flag__glyph"[\\s\\S]*?</svg><span class="flag__count" data-flag-count aria-hidden="true"></span>\\s*</summary>\\s*<div class="flag__box">\\s*<div class="flag__list" data-flag-list></div>\\s*<form class="flag__form" method="post" action="/p/${waiting}/comments" data-flag-form>[\\s\\S]*?<input type="hidden" name="back" value="editorial" />[\\s\\S]*?<textarea id="flag-${waiting}" name="body" rows="1" maxlength="4000" placeholder="Comment" required></textarea>\\s*<p class="flag__send"><button class="flag__text" type="submit">Comment</button></p>\\s*</form>\\s*</div>\\s*</details>\\s*</span>\\s*</div>`
    )
  );
  // it is a chatbox, not a flag, and nothing of it stands in the column of how far along the piece is
  assert.match(listed, /<path class="flag__cloth" d="M4 5h16v11h-8\.4L7 20\.2V16H4z" \/>/);
  assert.doesNotMatch(listed.slice(listed.indexOf('<td class="ledger__status">')), /data-flag|flag__/);
  assert.doesNotMatch(listed, /class="button[^"]*"[^>]*>Comment|flag__pill/);
  // a foundation has one too, in the same place; and so have the Claims
  assert.match(await row(work), new RegExp(`data-mark="highlit">[\\s\\S]*?</form>\\s*<details class="flag" data-flag>[\\s\\S]*?action="/p/${work}/comments" data-flag-form>`));
  const pinned = posts.pinned()?.id;
  if (pinned) assert.match(await row(pinned), new RegExp(`<details class="flag[^"]*" data-flag>[\\s\\S]*?action="/p/${pinned}/comments" data-flag-form>`));

  // what is said from it is one of the piece's comments, as those made where it is edited are; the chatbox then says how many
  // there are, and its box holds the thread: who said each, by their first name and its first letter, with no word of when
  const say = (id, fields, who = "zak", how) => post(`/p/${id}/comments`, who, { back: "editorial", ...fields }, how);
  assert.equal(sentTo(await say(waiting, { body: "Cut the <second> half?\n\nOr move it." })), "/");
  const [first] = open(waiting);
  assert.deepEqual([first.user_id, first.body, first.quote], [people.zak.id, "Cut the <second> half?\n\nOr move it.", null]);
  listed = await row(waiting);
  assert.match(listed, /<details class="flag is-raised" data-flag>\s*<summary class="flag__mark" title="1 comment" aria-label="Comments on Flagged while it waits: 1">\s*<svg[\s\S]*?<\/svg><span class="flag__count" data-flag-count aria-hidden="true">1<\/span>/);
  assert.match(
    listed,
    new RegExp(
      `<div class="flag__list" data-flag-list>\\s*<div class="flag__thread">\\s*<form class="flag__resolve" method="post" action="/p/${waiting}/comments/resolve" data-flag-act="resolve">[\\s\\S]*?<input type="hidden" name="back" value="editorial" />\\s*<button type="submit" title="Mark as resolved" aria-label="Mark as resolved"><svg class="flag__glyph flag__glyph--check"[\\s\\S]*?</svg></button>\\s*</form>\\s*<ol class="flag__comments">\\s*<li class="flag__comment" id="flag-comment-${first.id}">\\s*<div class="flag__who">\\s*<span class="remark__mark" aria-hidden="true">Z</span> <strong>Zak</strong>\\s*<details class="flag__menu" data-flag-menu>\\s*<summary class="flag__dots" title="Edit or delete" aria-label="Edit or delete this comment"><svg[\\s\\S]*?</svg></summary>\\s*<div class="flag__menu-list">\\s*<details class="flag__rework" data-flag-rework>\\s*<summary>Edit</summary>\\s*<form class="flag__edit" method="post" action="/comments/${first.id}/edit" data-flag-act="edit">[\\s\\S]*?<textarea id="flag-edit-${first.id}" name="body" rows="2" maxlength="4000" required>Cut the &lt;second&gt; half\\?\\n\\nOr move it\\.</textarea>[\\s\\S]*?<button class="flag__text" type="submit">Save</button>[\\s\\S]*?</form>\\s*</details>\\s*<form method="post" action="/comments/${first.id}/remove" data-flag-act="remove">[\\s\\S]*?<button type="submit" data-confirm="Delete this comment\\?">Delete</button>\\s*</form>\\s*</div>\\s*</details>\\s*</div>\\s*<div class="flag__words"><p>Cut the &lt;second&gt; half\\?</p><p>Or move it\\.</p></div>\\s*</li>\\s*</ol>\\s*</div>\\s*</div>`
    )
  );
  // no date and no underlined word to resolve it with; and once there is a thread, what is typed under it is a reply
  assert.doesNotMatch(listed, /<time|>Resolve<|Zak Hurst<\/strong>|data-flag-resolve/);
  assert.match(listed, new RegExp(`<textarea id="flag-${waiting}" name="body" rows="1" maxlength="4000" placeholder="Reply" required>`));
  // it is the same comment where the piece is edited
  assert.match(await read(`/p/${waiting}/edit`, "zak"), new RegExp(`<li class="remark" id="comment-${first.id}">[\\s\\S]*?Or move it\\.`));
  // no other piece's chatbox counts it
  assert.match(await row(work), /<details class="flag" data-flag>/);

  // a foundation, which has no page its comments are read on, is commented on from its chatbox and nowhere else
  assert.equal((await post(`/p/${work}/comments`, "zak", { body: "On a work, from nowhere." })).status, 404);
  assert.equal(sentTo(await say(work, { body: "Is this the right edition?" })), "/");
  assert.match(await row(work), /<details class="flag is-raised" data-flag>[\s\S]*?<p>Is this the right edition\?<\/p>/);

  // to the script, which says it without leaving the page, the answer is what the box now holds and how many there are: the
  // thread is its comments one under another, in the order they were made
  const editor = await newcomer("flora", "Flora Engel");
  users.setPermissions(editor.id, ["edit"]);
  const quietly = (path, fields, who = editor) =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Cookie: who.cookie, Accept: "application/json" },
      body: new URLSearchParams({ _csrf: who.csrf, back: "editorial", ...fields }),
    });
  const answered = await quietly(`/p/${waiting}/comments`, { body: "Move it, I think." });
  assert.equal(answered.status, 200);
  let now = await answered.json();
  assert.deepEqual(Object.keys(now), ["html", "count"]);
  assert.equal(now.count, 2);
  assert.match(now.html, /^<div class="flag__thread">[\s\S]*<ol class="flag__comments">[\s\S]*<strong>Zak<\/strong>[\s\S]*Or move it\.[\s\S]*<span class="remark__mark" aria-hidden="true">F<\/span> <strong>Flora<\/strong>[\s\S]*<p>Move it, I think\.<\/p>/);
  assert.equal(now.html.match(/<ol class="flag__comments">/g).length, 1, "one flat list");
  assert.equal(now.html.match(/class="flag__resolve"/g).length, 1, "and one check for the whole of it");
  assert.match(await row(waiting, "flora"), /title="2 comments" aria-label="Comments on Flagged while it waits: 2">[\s\S]*?data-flag-count aria-hidden="true">2<\/span>/);
  const second = open(waiting)[1];

  // under the three dots of a comment is what can be done with it: whoever made it edits it, and they or an admin delete it.
  // Flora, who is no admin, has neither for Zak's, and both for her own
  const hers = now.html.match(new RegExp(`<li class="flag__comment" id="flag-comment-${second.id}">[\\s\\S]*?</li>`))[0];
  const his = now.html.match(new RegExp(`<li class="flag__comment" id="flag-comment-${first.id}">[\\s\\S]*?</li>`))[0];
  assert.match(hers, /<summary>Edit<\/summary>[\s\S]*>Delete<\/button>/);
  assert.doesNotMatch(his, /flag__menu|Edit|Delete/);
  // (an admin can delete what another said, and not reword it)
  const asZan = rowIn(await read("/", "zak"), waiting).match(new RegExp(`<li class="flag__comment" id="flag-comment-${second.id}">[\\s\\S]*?</li>`))[0];
  assert.match(asZan, />Delete<\/button>/);
  assert.doesNotMatch(asZan, /<summary>Edit<\/summary>|\/edit"/);

  // reworded by whoever made it, a comment says what it now says; what it said before is kept, though it is shown nowhere
  assert.equal((await quietly(`/comments/${first.id}/edit`, { body: "Mine now?" })).status, 403);
  assert.equal((await post(`/comments/${second.id}/edit`, "zak", { back: "editorial", body: "An admin's wording." })).status, 403);
  assert.equal((await post(`/comments/${second.id}/edit`, "mira", { back: "editorial", body: "A member's." })).status, 403);
  assert.equal((await quietly(`/comments/${second.id}/edit`, { body: "   " })).status, 422);
  assert.equal((await quietly("/comments/999999/edit", { body: "Of nothing." })).status, 404);
  assert.deepEqual([all(waiting)[0].body, all(waiting)[1].body, all(waiting)[1].edited_at], ["Cut the <second> half?\n\nOr move it.", "Move it, I think.", null]);
  const reworded = await quietly(`/comments/${second.id}/edit`, { body: "Move it to the end, I think." });
  assert.equal(reworded.status, 200);
  now = await reworded.json();
  assert.equal(now.count, 2);
  assert.match(now.html, /<p>Move it to the end, I think\.<\/p>/);
  assert.doesNotMatch(now.html, /<p>Move it, I think\.<\/p>|edited|Edited/);
  let kept = all(waiting)[1];
  assert.equal(kept.body, "Move it to the end, I think.");
  assert.ok(kept.edited_at);
  assert.deepEqual(JSON.parse(kept.said_before), [{ body: "Move it, I think.", at: kept.created_at }]);
  // saved as it stands, nothing is changed; and without the script it comes back to the list
  const same = await quietly(`/comments/${second.id}/edit`, { body: "Move it to the end, I think." });
  assert.equal(same.status, 200);
  assert.deepEqual(all(waiting)[1], kept);
  assert.equal(sentTo(await post(`/comments/${first.id}/edit`, "zak", { back: "editorial", body: "Cut the second half? Or move it." })), "/");
  assert.equal(all(waiting)[0].body, "Cut the second half? Or move it.");

  // the check resolves the thread whole: nothing is left open, and the chatbox has no number. It is kept, and is one row at
  // the top of the box: the first name of whoever began it, and the beginning of what they said. Pressed, the row opens on
  // the whole thread, which nothing is done to but opening it again
  assert.equal((await post(`/p/${waiting}/comments/resolve`, "mira", { back: "editorial" })).status, 403);
  assert.equal((await post(`/p/${waiting}/comments/resolve`, "zak", { back: "editorial" }, { csrf: false })).status, 403);
  assert.equal((await post("/p/999999/comments/resolve", "zak", { back: "editorial" })).status, 404);
  assert.equal(open(waiting).length, 2);
  const settled = await quietly(`/p/${waiting}/comments/resolve`, {});
  assert.equal(settled.status, 200);
  now = await settled.json();
  assert.equal(now.count, 0);
  assert.equal(open(waiting).length, 0);
  assert.equal(all(waiting).filter((each) => each.resolved_at && !each.removed_at).length, 2, "nothing is deleted by resolving it");
  assert.equal(new Set(all(waiting).map((each) => each.resolved_at)).size, 1);
  assert.deepEqual(all(waiting).map((each) => each.resolved_by), [editor.id, editor.id]);
  assert.match(
    now.html,
    new RegExp(
      `^<ul class="flag__resolved" aria-label="Resolved">\\s*<li>\\s*<details class="flag__done">\\s*<summary title="Resolved\\. Open the thread">\\s*<svg class="flag__glyph flag__glyph--check"[\\s\\S]*?</svg><strong>Zak</strong>\\s*<span class="flag__preview">Cut the second half\\? Or move it\\.</span>\\s*</summary>\\s*<ol class="flag__comments">[\\s\\S]*?Cut the second half\\?[\\s\\S]*?Move it to the end, I think\\.[\\s\\S]*?</ol>\\s*<form class="flag__reopen" method="post" action="/comments/${first.id}/resolve" data-flag-act="reopen">[\\s\\S]*?<input type="hidden" name="thread" value="1" />\\s*<button class="flag__text flag__text--quiet" type="submit" name="to" value="open">Reopen</button>\\s*</form>\\s*</details>\\s*</li>\\s*</ul>$`
    )
  );
  assert.doesNotMatch(now.html, /flag__thread|flag__menu|flag__resolve"|>Delete</);
  listed = await row(waiting);
  assert.match(listed, /<details class="flag" data-flag>\s*<summary class="flag__mark" title="Comment" aria-label="Comments on Flagged while it waits">[\s\S]*?data-flag-count aria-hidden="true"><\/span>/);
  assert.match(listed, /placeholder="Comment" required>/);
  assert.match(await read(`/p/${waiting}/edit`, "zak"), new RegExp(`<li class="remark is-resolved" id="comment-${first.id}">`));
  // a long first comment is cut short in that row
  sentTo(await say(work, { body: `And ${"a very long remark ".repeat(12)}` }));
  sentTo(await post(`/p/${work}/comments/resolve`, "zak", { back: "editorial" }));
  const short = (await row(work)).match(/<span class="flag__preview">([^<]*)<\/span>/)[1];
  assert.match(short, /^Is this the right edition\?$/);

  // what is said after is a new thread, under the resolved one; resolved in its turn, there are two rows, the earlier first
  sentTo(await say(waiting, { body: "One more thing, later." }, "zak"));
  now = await (await quietly(`/p/${waiting}/comments`, { body: "And an answer to it." })).json();
  assert.equal(now.count, 2);
  assert.match(now.html, /^<ul class="flag__resolved"[\s\S]*?<\/ul>\s*<div class="flag__thread">[\s\S]*One more thing, later\.[\s\S]*And an answer to it\./);
  assert.equal(now.html.match(/<details class="flag__done">/g).length, 1);
  await pause(5);
  assert.equal(sentTo(await post(`/p/${waiting}/comments/resolve`, "zak", { back: "editorial" })), "/");
  listed = await row(waiting);
  assert.deepEqual([...listed.matchAll(/<span class="flag__preview">([^<]*)<\/span>/g)].map((found) => found[1]), ["Cut the second half? Or move it.", "One more thing, later."]);
  // opened again, a thread is the open one once more, whole, and the other stays resolved
  const third = all(waiting)[2];
  assert.equal((await post(`/comments/${third.id}/resolve`, "mira", { back: "editorial", to: "open", thread: "1" })).status, 403);
  now = await (await quietly(`/comments/${third.id}/resolve`, { to: "open", thread: "1" })).json();
  assert.equal(now.count, 2);
  assert.deepEqual(open(waiting).map((each) => each.body), ["One more thing, later.", "And an answer to it."]);
  assert.equal(now.html.match(/<details class="flag__done">/g).length, 1);
  assert.deepEqual(all(waiting).slice(0, 2).map((each) => Boolean(each.resolved_at)), [true, true]);
  // one comment can still be dealt with by itself, as where the piece is edited; it is then a thread of its own
  now = await (await quietly(`/comments/${third.id}/resolve`, { to: "resolved" })).json();
  assert.equal(now.count, 1);
  assert.equal(now.html.match(/<details class="flag__done">/g).length, 2);

  // deleted from its menu, a comment is no longer shown, and is kept, hidden, with who took it away
  const fourth = open(waiting)[0];
  assert.equal((await post(`/comments/${fourth.id}/remove`, "mira", { back: "editorial" })).status, 403);
  now = await (await quietly(`/comments/${fourth.id}/remove`, {})).json();
  assert.equal(now.count, 0);
  assert.doesNotMatch(now.html, /And an answer to it/);
  const gone = all(waiting).find((each) => each.id === fourth.id);
  assert.deepEqual([gone.body, Boolean(gone.removed_at), gone.removed_by], ["And an answer to it.", true, editor.id]);

  // what is said is said: nothing empty, nothing without the page's token
  assert.equal((await say(waiting, { body: "  " })).status, 422);
  assert.equal((await say(waiting, { body: "No token." }, "zak", { csrf: false })).status, 403);
  assert.equal((await say(999999, { body: "Of nothing." })).status, 404);
  // it is between those who edit: nobody else has a chatbox in the list, reads what was said from one, or says anything
  sentTo(await say(waiting, { body: "Between the editors only." }));
  for (const who of ["mira", "tomas"]) {
    assert.equal((await say(waiting, { body: "A member's." }, who)).status, 403, who);
    assert.doesNotMatch(await read("/", who), /data-flag|flag__|Between the editors only|data-mark|data-note/, who);
  }
  await publishing("mira", async () => {
    assert.equal((await say(waiting, { body: "A writer's." }, "mira")).status, 403);
    assert.doesNotMatch(await read("/", "mira"), /data-flag|flag__|Between the editors only/);
  });
  assert.doesNotMatch(await read(`/p/${work}`, "zak"), /Is this the right edition|data-flag/, "and nothing of it is on a work's own page");
  // the script that opens the box, and what it is drawn with
  const script = await read("/static/scribe.js", "zak");
  assert.match(script, /data-flag-act/);
  const sheet = await read("/static/forum.css", "zak");
  assert.match(sheet, /\.flag__box\s*\{[^}]*width:\s*min\(300px,[^}]*border:\s*1px solid var\(--rule\);[^}]*box-shadow:/);
  assert.match(sheet, /\.flag__box textarea::placeholder,\s*:root\[data-theme="night"\] \.flag__box textarea::placeholder\s*\{[^}]*color:\s*var\(--ink-soft\);\s*opacity:\s*1;/);

  users.setPermissions(editor.id, []);
  for (const id of [waiting, work]) sentTo(await post(`/p/${id}/delete`, "zak"));
});

test("a foundation can have several authors and be found in several places; Editorial names its first author alone", async () => {
  // each author is sent in a box of their own; empty boxes are passed over, and so are empty links
  const sent = [
    ["title", "Time Discounting and Time Preference"],
    ["creator", "Shane Frederick"],
    ["creator", "  George   Loewenstein "],
    ["creator", ""],
    ["creator", "Ted O'Donoghue"],
    ["medium", "Paper"],
    ["link", "https://example.org/first"],
    ["more_link", "https://example.org/second"],
    ["more_link", ""],
    ["more_link", "https://example.org/third?x=1&y=2"],
    ["more_link", "https://example.org/second"],
    ["more_link", "https://example.org/first"],
    ["body", "A *critical* review, and a **long** one."],
  ];
  const id = Number(sentTo(await post("/submit", "zak", sent)).match(/^\/p\/(\d+)$/)[1]);
  let work = posts.byId(id);
  assert.equal(work.creator, "Shane Frederick; George Loewenstein; Ted O'Donoghue");
  assert.equal(work.link, "https://example.org/first");
  assert.equal(work.more_links, "https://example.org/second\nhttps://example.org/third?x=1&y=2", "no link twice, and none that is the first");

  // for now Editorial names the first author alone, by their last name
  const list = await read("/", "zak");
  assert.match(list, new RegExp(`href="/p/${id}" title="Time Discounting and Time Preference"\\s*>Time Discounting and Time Preference</a\\s*></strong\\s*>\\s*<span class="ledger__more">Frederick · Paper</span>`));
  assert.doesNotMatch(list, /Loewenstein|O&#39;Donoghue|O'Donoghue/);
  // its own page names them all, and lists every place it is to be found, the first among them, under what is said of it
  const page = await read(`/p/${id}`, "tomas");
  assert.match(page, /<p class="work__by">Shane Frederick, George Loewenstein and Ted O(?:&#39;|'|’)Donoghue · Paper<\/p>/);
  assert.match(page, /<a href="https:\/\/example\.org\/first" rel="noopener noreferrer" title="Where it is to be found">Time Discounting and Time Preference<\/a>/);
  assert.deepEqual(
    [...page.match(/<ul class="work__links" aria-label="Where it is to be found">([\s\S]*?)<\/ul>/)[1].matchAll(/<li><a href="([^"]+)" rel="noopener noreferrer">/g)].map((found) => found[1]),
    ["https://example.org/first", "https://example.org/second", "https://example.org/third?x=1&amp;y=2"]
  );
  // what is said of it can be bold and italic, as it is marked
  assert.match(page, /<div class="prose annotation__text annotation__text--open">\s*<p>A <em>critical<\/em> review, and a <strong>long<\/strong> one\.<\/p>/);
  // on the corpus it is said to be theirs, all of them
  assert.match(await read("/corpus", "mira"), new RegExp(`data-id="p${id}"\\s+data-name="Time Discounting and Time Preference"\\s+data-by="Shane Frederick, George Loewenstein and Ted O(?:&#39;|'|’)Donoghue · Paper"`));

  // where it is changed each author has a box, and each further link a line, with one line more for another
  const edit = await read(`/p/${id}/edit`, "zak");
  assert.deepEqual([...edit.matchAll(/<input (?:id="creator"|aria-label="Another author") name="creator" value="([^"]*)"/g)].map((found) => found[1].replace(/&#39;/g, "'")), ["Shane Frederick", "George Loewenstein", "Ted O'Donoghue"]);
  assert.deepEqual([...edit.matchAll(/<input class="links__more" name="more_link" type="text" inputmode="url" value="([^"]*)"/g)].map((found) => found[1]), ["https://example.org/second", "https://example.org/third?x=1&amp;y=2", ""]);
  assert.equal(edit.match(/data-link-spare/g).length, 1);
  // each author is offered, by themselves, when another work is added
  const offered = await read("/submit", "zak");
  for (const name of ["Shane Frederick", "George Loewenstein"]) assert.equal(offered.match(new RegExp(`<option value="${name}"></option>`, "g"))?.length, 1, name);
  assert.doesNotMatch(offered, /<option value="[^"]*; [^"]*"><\/option>/, "and never two as one");

  // a form that says nothing of the further links leaves them; one that says them anew replaces them; one that has their
  // lines and leaves them empty takes them away
  const fields = { title: "Time Discounting and Time Preference", creator: "Shane Frederick; George Loewenstein", medium: "Paper", link: "https://example.org/first" };
  sentTo(await post(`/p/${id}/edit`, "zak", fields));
  work = posts.byId(id);
  assert.deepEqual([work.creator, work.more_links], ["Shane Frederick; George Loewenstein", "https://example.org/second\nhttps://example.org/third?x=1&y=2"]);
  assert.match(await read(`/p/${id}`, "tomas"), /<p class="work__by">Shane Frederick and George Loewenstein · Paper<\/p>/, "typed in one box with a semicolon between them, they are still two");
  sentTo(await post(`/p/${id}/edit`, "zak", [...Object.entries(fields), ["more_link", "https://example.org/fourth"]]));
  assert.equal(posts.byId(id).more_links, "https://example.org/fourth");
  // with no link of its own, the first of the others is its link
  sentTo(await post(`/p/${id}/edit`, "zak", [...Object.entries({ ...fields, link: "" }), ["more_link", "https://example.org/fifth"], ["more_link", "https://example.org/sixth"]]));
  assert.deepEqual([posts.byId(id).link, posts.byId(id).more_links], ["https://example.org/fifth", "https://example.org/sixth"]);
  // a further link must be a web address, as the first must; refused, nothing is changed
  const refused = await post(`/p/${id}/edit`, "zak", [...Object.entries(fields), ["more_link", "javascript:alert(1)"]]);
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /web address/);
  const many = await post(`/p/${id}/edit`, "zak", [...Object.entries({ ...fields, creator: "" }), ...Array.from({ length: 13 }, (_, i) => ["creator", `Author ${i + 1}`])]);
  assert.equal(many.status, 422);
  assert.match(await many.text(), /A work can have up to 12 authors\./);
  assert.deepEqual([posts.byId(id).link, posts.byId(id).more_links, posts.byId(id).creator], ["https://example.org/fifth", "https://example.org/sixth", "Shane Frederick; George Loewenstein"]);
  sentTo(await post(`/p/${id}/edit`, "zak", [...Object.entries(fields), ["more_link", ""]]));
  assert.deepEqual([posts.byId(id).link, posts.byId(id).more_links], ["https://example.org/first", null]);
  // with one place to be found, the title leads there and nothing is listed
  assert.doesNotMatch(await read(`/p/${id}`, "tomas"), /class="work__links"/);

  // "and others", where that was typed after a name, is no part of the name Editorial has; and a work can be a poem or a speech
  const poem = await addWork({ title: "Twenty-One Love Poems", creator: "Frederick et al", medium: "Poem" });
  const speech = await addWork({ title: "A speech somebody gave", creator: "Quill, Ada; Engel, Flora", medium: "Speech" });
  assert.deepEqual([posts.byId(poem).medium, posts.byId(speech).medium], ["Poem", "Speech"]);
  const later = await read("/", "zak");
  assert.match(later, new RegExp(`href="/p/${poem}" title="[^"]*"\\s*>Twenty-One Love Poems</a\\s*></strong\\s*>\\s*<span class="ledger__more">Frederick · Poem</span>`));
  assert.match(later, new RegExp(`href="/p/${speech}" title="[^"]*"\\s*>A speech somebody gave</a\\s*></strong\\s*>\\s*<span class="ledger__more">Quill · Speech</span>`));
  assert.match(await read(`/p/${speech}`, "tomas"), /<p class="work__by">Quill, Ada; Engel, Flora · Speech<\/p>/);

  for (const each of [id, poem, speech]) sentTo(await post(`/p/${each}/delete`, "zak"));
});
