/*
 * Invitations, by a link an admin passes on and by text, end to end: a real
 * server with a scratch database and a texting service of our own on this
 * machine, which keeps what it is sent. This is where it is checked that a
 * number is seen by the admins and by nobody and nothing else.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-numbers-test-"));
process.env.DATA_DIR = scratch;
process.env.NUMBERS_KEY = "a key for these tests and for nothing else, long enough";

const auth = await import("../src/auth.mjs");
const { adminLog, db, posts, users } = await import("../src/db.mjs");
const numbers = await import("../src/numbers.mjs");
const { roleList } = await import("../src/roles.mjs");
const { inWords } = await import("../src/views-numbers.mjs");
const texts = await import("../src/texts.mjs");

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
let carrier;
let output = "";
const people = {};

/* What the texting service was sent, in order; and the numbers it refuses, with the code it refuses each with. */
const carried = [];
const refusals = new Map();

before(async () => {
  for (const [username, name, role] of [
    ["lorelei", "Lorelei Tern", "admin"],
    ["zak", "Zak Hurst", "admin"],
    ["mira", "Mira Okafor", "member"],
  ]) {
    const id = users.create({ username, name, role, shell: "core", passwordHash: await auth.hashPassword(`${username}-password`) });
    const token = auth.createSession(id);
    people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  }
  users.setMain(people.lorelei.id);
  users.setPermissions(people.mira.id, ["write", "edit", "moderate", "members"]);

  carrier = createHttpServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const fields = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      const to = fields.get("To");
      carried.push({ path: req.url, authorization: req.headers.authorization, to, from: fields.get("From"), body: fields.get("Body") });
      res.setHeader("Content-Type", "application/json");
      if (refusals.has(to)) {
        // what the service says of a refusal names the number, as the real one does
        res.writeHead(400).end(JSON.stringify({ code: refusals.get(to), message: `The number ${to} is unsubscribed.`, status: 400 }));
      } else res.writeHead(201).end(JSON.stringify({ sid: "SM0", status: "queued" }));
    });
  });
  await new Promise((ready) => carrier.listen(0, "127.0.0.1", ready));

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
      TWILIO_ACCOUNT_SID: "AC-test",
      TWILIO_AUTH_TOKEN: "a-token",
      TWILIO_FROM: "+15005550006",
      TWILIO_API: `http://127.0.0.1:${carrier.address().port}`,
      TEXT_GAP_MS: "5",
      // the texts the forum sends are put away unless they are asked for. They are asked for here, so that
      // what is kept for the day they come back is still held to what it did; a forum without them is tested apart, below
      TEXTS: "on",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  // everything the server says, to see afterwards that no number is in it
  child.stderr.on("data", (chunk) => (output += chunk));
  await new Promise((ready, fail) => {
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`the server stopped early (${code})\n${output}`)));
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (String(chunk).includes("listening")) ready();
    });
  });
});

after(async () => {
  if (child && child.exitCode === null) {
    child.removeAllListeners("exit");
    const gone = new Promise((done) => child.once("exit", done));
    child.kill();
    await gone;
  }
  carrier?.close();
  rmSync(scratch, { recursive: true, force: true });
});

/* ---------------------------------------------------------------- helpers */

const get = (path, who, cookie) =>
  fetch(base + path, { redirect: "manual", headers: who ? { Cookie: people[who].cookie } : cookie ? { Cookie: cookie } : {} });

function post(path, who, fields = {}, { cookie, csrf } = {}) {
  const body = new URLSearchParams(fields);
  if (who) body.set("_csrf", people[who].csrf);
  if (csrf) body.set("_csrf", csrf);
  return fetch(base + path, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: base, ...(who ? { Cookie: people[who].cookie } : cookie ? { Cookie: cookie } : {}) },
    body,
  });
}

function sentTo(response) {
  assert.ok(response.status >= 300 && response.status < 400, `expected a redirect, got ${response.status}`);
  return response.headers.get("location");
}

const read = async (path, who) => (await get(path, who)).text();

/**
 * Puts someone down as an admin does, and gives back their row. Those who are put down here are
 * for the hidden core, which is what these tests are about: what a member of it is told of and
 * comes to. (Left unsaid they would be sisters, of the middle shell: test/shells.test.mjs.)
 */
async function putDown(name, number) {
  assert.equal(sentTo(await post("/invitations", "lorelei", { name, number, shell: "core" })), "/invitations?done=added");
  return numbers.contacts.all().find((each) => each.name === name);
}

/** waits until the sending that is under way is over */
async function sendingOver() {
  for (let i = 0; i < 400; i++) {
    const page = await read("/invitations", "lorelei");
    if (!/so far\./.test(page)) return page;
    await new Promise((resume) => setTimeout(resume, 15));
  }
  assert.fail("the sending did not end");
}

/** the last text carried to a number, and the link in it */
function textTo(number) {
  const text = carried.findLast((each) => each.to === number);
  assert.ok(text, `no text was carried to ${number}`);
  return { ...text, link: text.body.match(/http:\/\/\S+/)?.[0] ?? null };
}

const pathOf = (link) => new URL(link).pathname;

/** every file the forum keeps, as one string: the database, and whatever stands beside it */
function everythingKept() {
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  return readdirSync(scratch, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name)).toString("latin1"))
    .join("\n");
}

/* ------------------------------------------------------- how a number is kept */

test("a number is sealed: it comes back with the key, is not read without it, and cannot be altered unnoticed", () => {
  const sealed = numbers.seal("+14155550100");
  assert.doesNotMatch(sealed, /4155550100/);
  assert.equal(numbers.open(sealed), "+14155550100");
  // sealed twice, the same number does not look the same; its mark is what says it is the same
  assert.notEqual(numbers.seal("+14155550100"), sealed);
  assert.equal(numbers.markOf("+14155550100"), numbers.markOf("+14155550100"));
  assert.notEqual(numbers.markOf("+14155550100"), numbers.markOf("+14155550101"));
  assert.doesNotMatch(numbers.markOf("+14155550100"), /4155550100/);

  const bytes = Buffer.from(sealed, "base64");
  bytes[14] ^= 1;
  assert.throws(() => numbers.open(bytes.toString("base64")));
});

test("a number is taken as it is typed, and made the one way a number is dialled", () => {
  for (const typed of ["+1 415 555 0100", "(415) 555-0100", "415.555.0100", "1 415 555 0100", "+14155550100"])
    assert.equal(numbers.dialled(typed), "+14155550100", typed);
  assert.equal(numbers.dialled("+44 20 7946 0958"), "+442079460958");
  for (const typed of ["", "555 0100", "call me", "+1 415 555 0100 ext 2", "+0 415 555 0100", "12345678901234567", "<script>"])
    assert.equal(numbers.dialled(typed), null, typed);
  assert.equal(numbers.covered("+14155550100"), "••••••• 0100");
});

test("how many parts a text is sent in is counted as a telephone counts it", () => {
  assert.equal(texts.parts("a".repeat(160)), 1);
  assert.equal(texts.parts("a".repeat(161)), 2);
  assert.equal(texts.parts("a".repeat(307)), 3);
  // one character outside the plain alphabet and a part holds 70
  assert.equal(texts.parts("“" + "a".repeat(69)), 1);
  assert.equal(texts.parts("“" + "a".repeat(70)), 2);
  for (const kind of Object.keys(texts.WORDS)) assert.equal(texts.wordsProblem(kind, texts.WORDS[kind].first), null, kind);
  assert.match(texts.wordsProblem("invite", "No link in this one."), /\{link\}/);
  assert.match(texts.wordsProblem("invite", "{title} {link}"), /Only \{link\}/);
  assert.equal(texts.wordsProblem("piece", "{title} {link}"), null);
});

/* ------------------------------------------------------------ whose it is */

test("who is invited is the admins' to see: a sub-admin who manages the members sees the members there and no more, and to anyone else it is not there", async () => {
  const ada = await putDown("Ada Quill", "+1 415 555 0101");

  for (const who of ["lorelei", "zak"]) {
    const page = await read("/invitations", who);
    assert.match(page, /<h1 class="page-title page-title--log">Member Log<\/h1>/);
    // the members are listed there, each by name, screen name, number and role, and under them whoever is invited, by the same
    assert.match(page, /Mira Okafor/);
    assert.match(page, /<td class="members__username">\s*<span\s+class="cell"[^>]*data-value="mira"[^>]*>mira<\/span\s*>\s*<\/td>/);
    for (const table of page.match(/<table class="members members--roles members--log[^"]*">[\s\S]*?<\/thead>/g))
      assert.deepEqual(
        [...table.matchAll(/<th scope="col"[^>]*>([A-Z][^<]+)/g)].map((found) => found[1]).slice(0, 4),
        ["Name", "Screen name", "Phone", "Role"]
      );
    const [members, invited] = page.split('id="invited"');
    assert.doesNotMatch(members, /Ada Quill/, "nobody put down stands among the members");
    assert.match(invited, /Ada Quill/);
    // on the list a number is shown by its end
    assert.match(invited, /0101/);
    assert.doesNotMatch(page, /4155550101|415 555 0101/);
    // and in full where it is changed
    assert.match(await read(`/invitations/${ada.id}`, who), /value="\+14155550101"/);
    // someone is invited from a page of its own, which the list leads to, and the texts are kept on another
    assert.match(page, /<a class="button button--small" href="\/invitations\/new">Add Member<\/a>/);
    assert.match(page, /href="\/invitations\/texts"/);
    for (const path of ["/invitations/new", "/invitations/texts"]) assert.equal((await get(path, who)).status, 200, path);
    // the menu leads there, and so does where the members used to be listed
    assert.match(await read("/", who), /href="\/invitations"/);
    assert.equal(sentTo(await get("/members", who)), "/invitations");
  }
  // the stream is read by everyone; the chats the main admin sends it to are still hers alone
  for (const who of ["lorelei", "zak"]) assert.match(await read("/", who), /href="\/stream"/);
  assert.equal((await get("/stream/chats", "lorelei")).status, 200);
  assert.equal((await get("/stream/chats", "zak")).status, 404);

  // a sub-admin given everything there is to give, the members included, sees the members and nobody who is only invited
  const hers = await read("/invitations", "mira");
  assert.match(hers, /<h1 class="page-title page-title--log">Member Log<\/h1>/);
  assert.match(hers, /Lorelei Tern/);
  assert.doesNotMatch(hers, /Ada Quill|0101|id="invited"|href="\/invitations\/new"|href="\/invitations\/texts"|>Phone<|numbers__number/);
  assert.match(await read("/", "mira"), /href="\/invitations"/);
  for (const path of [`/invitations/${ada.id}`, "/invitations/new", "/invitations/texts"]) assert.equal((await get(path, "mira")).status, 404, path);
  assert.equal((await post("/invitations", "mira", { name: "Someone Else", number: "+14155550199" })).status, 404);
  assert.equal((await post("/invitations", "mira", { name: "Someone Else", then: "link" })).status, 404);
  assert.equal((await post(`/invitations/${ada.id}`, "mira", { name: "Ada", number: "+14155550199", place: "1" })).status, 404);
  assert.equal((await post(`/invitations/${ada.id}/role`, "mira", { role: "Outer Party" })).status, 404);
  assert.equal((await post(`/invitations/${ada.id}/remove`, "mira")).status, 404);
  assert.equal((await post(`/invitations/${ada.id}/link`, "mira")).status, 404);
  assert.equal((await post(`/invitations/${ada.id}/tell`, "mira")).status, 404);
  assert.equal((await post("/invitations/tell", "mira", { which: "first" })).status, 404);
  assert.equal((await post("/invitations/words", "mira", { invite: "{link}", again: "{link}", piece: "{link}" })).status, 404);
  assert.equal((await post("/invitations/try", "mira", { number: "+14155550199" })).status, 404);
  assert.equal(numbers.contacts.count(), 1);
  assert.equal(numbers.contacts.byId(ada.id).link_until, null);
  assert.equal(numbers.contacts.byId(ada.id).title, null);
  assert.equal(carried.length, 0);

  // without the members to manage, it is not there for her at all, and nothing leads to it
  users.setPermissions(people.mira.id, ["write", "edit", "moderate"]);
  assert.equal((await get("/invitations", "mira")).status, 404);
  assert.doesNotMatch(await read("/", "mira"), /href="\/invitations"/);
  users.setPermissions(people.mira.id, ["write", "edit", "moderate", "members"]);

  // someone not signed in is sent to sign in, as for any page
  assert.match(sentTo(await get("/invitations")), /^\/login/);

  // a form that is not the admin's own page's is refused
  assert.equal((await post("/invitations", null, { name: "Forged", number: "+14155550198" }, { cookie: people.lorelei.cookie })).status, 403);
});

test("someone is put down with a name and a number that is one, once; and is moved, changed and taken off", async () => {
  const refused = async (fields, why) => {
    const response = await post("/invitations", "lorelei", fields);
    assert.equal(response.status, 422);
    assert.match(await response.text(), why);
  };
  await refused({ name: "", number: "+14155550102" }, /Give their name/);
  await refused({ name: "Bea Marsh", number: "tomorrow" }, /not a telephone number/);
  // the same number, however it is written
  await refused({ name: "Ada Again", number: "(415) 555-0101" }, /on the list already/);

  const bea = await putDown("Bea Marsh", "415 555 0102");
  const cy = await putDown("Cy Vane", "+14155550103");
  const order = () => numbers.contacts.all().map((each) => each.name);
  assert.deepEqual(order(), ["Ada Quill", "Bea Marsh", "Cy Vane"]);

  // moved to the first place, with the name and the number changed
  assert.equal(
    sentTo(await post(`/invitations/${cy.id}`, "lorelei", { name: "Cy Vane-Holt", number: "+14155550113", place: "1" })),
    "/invitations?done=saved"
  );
  assert.deepEqual(order(), ["Cy Vane-Holt", "Ada Quill", "Bea Marsh"]);
  assert.equal(numbers.open(numbers.contacts.byId(cy.id).number), "+14155550113");
  // a place past the end is the end
  await post(`/invitations/${cy.id}`, "lorelei", { name: "Cy Vane-Holt", number: "+14155550113", place: "40" });
  assert.deepEqual(order(), ["Ada Quill", "Bea Marsh", "Cy Vane-Holt"]);

  // not to a number someone else has, nor to a place that is not one
  const taken = await post(`/invitations/${cy.id}`, "lorelei", { name: "Cy Vane-Holt", number: "+14155550102", place: "3" });
  assert.equal(taken.status, 422);
  assert.match(await taken.text(), /on the list already/);
  assert.equal((await post(`/invitations/${cy.id}`, "lorelei", { name: "Cy Vane-Holt", number: "+14155550113", place: "first" })).status, 422);

  assert.equal(sentTo(await post(`/invitations/${bea.id}/remove`, "lorelei")), "/invitations?done=removed");
  assert.deepEqual(order(), ["Ada Quill", "Cy Vane-Holt"]);
  assert.equal((await get(`/invitations/${bea.id}`, "lorelei")).status, 404);
  // nothing has been sent by any of this
  assert.equal(carried.length, 0);
});

/* ------------------------------------------------------- the announcement */

let centre;

test("the announcement goes to everyone not yet written to, in order, each with a link of their own", async () => {
  centre = posts.create({ authorId: people.lorelei.id, title: "The centre of it", body: "What everything else is about.", status: "published" });
  posts.pin(centre);
  await putDown("Dov Hale", "+14155550104");

  assert.equal(sentTo(await post("/invitations/tell", "lorelei", { which: "first" })), "/invitations?done=begun");
  const page = await sendingOver();
  assert.match(page, /The announcement: 3 texts sent\./);

  assert.deepEqual(
    carried.map((each) => each.to),
    ["+14155550101", "+14155550113", "+14155550104"]
  );
  for (const text of carried) {
    assert.equal(text.path, "/2010-04-01/Accounts/AC-test/Messages.json");
    assert.equal(text.authorization, `Basic ${Buffer.from("AC-test:a-token").toString("base64")}`);
    assert.equal(text.from, "+15005550006");
    assert.match(text.body, /Reply STOP/);
  }
  const links = carried.map((each) => each.body.match(/http:\/\/\S+/)[0]);
  assert.equal(new Set(links).size, 3);
  for (const link of links) assert.match(link, new RegExp(`^${base}/welcome/[\\w-]{24}$`));

  // each has been written to once; there is nobody left to announce it to
  assert.deepEqual(
    numbers.contacts.all().map((each) => each.told),
    [1, 1, 1]
  );
  assert.equal((await post("/invitations/tell", "lorelei", { which: "first" })).status, 409);
  assert.match(page, /Texted once/);
});

test("a link leads to a page where the account is taken up with a password, and from there to the centre of the corpus", async () => {
  const { link } = textTo("+14155550101");
  const path = pathOf(link);

  // looking spends nothing, however often: a telephone fetches a link to show a picture of it
  for (let i = 0; i < 3; i++) {
    const welcome = await get(path);
    assert.equal(welcome.status, 200);
    const page = await welcome.text();
    assert.match(page, /Welcome, Ada Quill/);
    assert.match(page, /value="ada\.quill"/);
    // the page says nothing of the number it was sent to
    assert.doesNotMatch(page, /0101/);
  }
  assert.equal(users.byUsername("ada.quill"), undefined);

  const refused = async (fields, why) => {
    const response = await post(path, null, fields);
    assert.equal(response.status, 422);
    assert.match(await response.text(), why);
  };
  await refused({ username: "ada.quill", password: "short" }, /at least|characters/i);
  await refused({ username: "lorelei", password: "four unrelated words here" }, /taken/);
  await refused({ username: "ada quill", password: "four unrelated words here" }, /screen name is 2 to 32/);
  assert.equal(numbers.contacts.all()[0].accepted_at, null);

  const taken = await post(path, null, { username: "ada.quill", password: "four unrelated words here" });
  assert.equal(sentTo(taken), `/p/${centre}`);
  const cookie = taken.headers.get("set-cookie").split(";")[0];
  const landed = await get(`/p/${centre}`, null, cookie);
  assert.equal(landed.status, 200);
  assert.match(await landed.text(), /The centre of it/);

  // the account is a member's, and is theirs to sign in to from then on
  const ada = users.byUsername("ada.quill");
  assert.equal(ada.name, "Ada Quill");
  assert.equal(ada.role, "member");
  assert.equal(ada.permissions, "");
  const signedIn = await post("/login", null, { username: "ada.quill", password: "four unrelated words here" });
  assert.equal(sentTo(signedIn), "/");
  people.ada = { id: ada.id, cookie, csrf: auth.findSession(cookie.split("=")[1]).csrf };

  // the link is spent
  assert.equal((await get(path)).status, 404);
  assert.equal((await post(path, null, { username: "ada.second", password: "four unrelated words here" })).status, 404);
  assert.equal(users.byUsername("ada.second"), undefined);
  // she is among the members from then on, with the end of the number she was invited by, and no longer among those invited
  const [members, invited = ""] = (await read("/invitations", "lorelei")).split('id="invited"');
  assert.match(members, /<strong><a href="\/m\/ada\.quill">Ada Quill<\/a><\/strong[\s\S]*?<td class="members__username">\s*<span\s+class="cell"[^>]*data-value="ada\.quill"[^>]*>ada\.quill<\/span\s*>\s*<\/td>\s*<td class="numbers__number"><span\s+class="cell cell--number"[^>]*data-fetch[^>]*>•+ 0101/);
  assert.doesNotMatch(invited, /Ada Quill/);
  // and she is not written to about it again
  assert.equal((await post(`/invitations/${numbers.contacts.all()[0].id}/tell`, "lorelei")).status, 409);

  // a link that was never sent leads nowhere, and says no more than one that has ended
  for (const made of ["/welcome/abcdefghijklmnopqrstuvwx", "/welcome/x", "/welcome/..%2F..%2Fnumbers"]) {
    const response = await get(made);
    assert.equal(response.status, 404);
    assert.match(await response.text(), /This invitation has ended|could not be found/);
  }
});

test("nobody is written to more than twice about an account they have not taken up, and a newer link ends the older", async () => {
  const first = textTo("+14155550113").link;
  const before = carried.length;

  assert.equal(sentTo(await post("/invitations/tell", "lorelei", { which: "again" })), "/invitations?done=begun");
  assert.match(await sendingOver(), /The second message: 2 texts sent\./);
  // to the two who have not come, and not to the one who has
  assert.deepEqual(
    carried.slice(before).map((each) => each.to),
    ["+14155550113", "+14155550104"]
  );
  const second = textTo("+14155550113");
  assert.match(second.body, /still waiting/);
  assert.notEqual(second.link, first);
  assert.equal((await get(pathOf(first))).status, 404);
  assert.equal((await get(pathOf(second.link))).status, 200);

  // a third time there is nobody to write to, all at once or one by one
  const cy = numbers.contacts.all().find((each) => each.name === "Cy Vane-Holt");
  assert.equal(cy.told, 2);
  assert.equal((await post("/invitations/tell", "lorelei", { which: "again" })).status, 409);
  assert.equal((await post(`/invitations/${cy.id}/tell`, "lorelei")).status, 409);
  assert.equal(carried.length, before + 2);
  const page = await read("/invitations", "lorelei");
  assert.match(page, /Texted twice/);
  assert.doesNotMatch(page, /Text once more/);
});

test("an invitation not taken up in ninety days lapses: its link ends, and nothing of an account is left", async () => {
  const cy = numbers.contacts.all().find((each) => each.name === "Cy Vane-Holt");
  const { link } = textTo("+14155550113");
  const members = users.count();

  // an invitation is given ninety days: eighty-nine days on it still stands
  const DAY = 24 * 60 * 60 * 1000;
  const at = (days) => new Date(Date.now() + (90 - days) * DAY).toISOString();
  db.prepare("UPDATE invitations SET expires_at = ? WHERE contact_id = ?").run(at(89), cy.id);
  assert.equal(numbers.lapse(), 0);
  assert.equal((await get(pathOf(link))).status, 200);

  db.prepare("UPDATE invitations SET expires_at = ? WHERE contact_id = ?").run(at(90.01), cy.id);
  // the link has ended whether or not anything has swept it away yet
  assert.equal((await get(pathOf(link))).status, 404);
  assert.equal((await post(pathOf(link), null, { username: "cy.vane", password: "four unrelated words here" })).status, 404);
  assert.equal(numbers.lapse(), 1);
  assert.equal(numbers.lapse(), 0);
  assert.ok(numbers.contacts.byId(cy.id).lapsed_at);
  assert.equal(users.count(), members);
  assert.equal(users.byUsername("cy.vane"), undefined);
  // they stay on the list, and the page says how they stand
  assert.match(await read("/invitations", "lorelei"), /not taken up; lapsed/);
});

test("someone who has asked the carrier for nothing more is written to no more, and what is kept of a refusal names no number", async () => {
  const eve = await putDown("Eve Lund", "+14155550105");
  refusals.set("+14155550105", 21610);
  const response = await post(`/invitations/${eve.id}/tell`, "lorelei");
  assert.equal(response.status, 422);
  assert.match(await response.text(), /asked to be sent nothing more/);

  const now = numbers.contacts.byId(eve.id);
  assert.ok(now.stopped_at);
  assert.equal(now.told, 0);
  // the link that was made for the text that did not go leads nowhere
  assert.equal((await get(pathOf(textTo("+14155550105").link))).status, 404);
  assert.equal((await post(`/invitations/${eve.id}/tell`, "lorelei")).status, 409);
  assert.match(await read("/invitations", "lorelei"), /Asked for nothing more/);

  // another refusal: what is kept is the forum's own words for it
  const fay = await putDown("Fay Orr", "+14155550106");
  refusals.set("+14155550106", 99999);
  assert.equal((await post(`/invitations/${fay.id}/tell`, "lorelei")).status, 422);
  const kept = db.prepare("SELECT detail FROM texts WHERE contact_id IN (?, ?)").all(eve.id, fay.id);
  assert.equal(kept.length, 2);
  for (const { detail } of kept) assert.doesNotMatch(detail, /\d{7}|unsubscribed/);
  assert.match(await read("/invitations", "lorelei"), /refused it \(code 99999\)/);
  // refused for a reason that may pass, they can be tried again
  refusals.delete("+14155550106");
  assert.equal(sentTo(await post(`/invitations/${fay.id}/tell`, "lorelei")), "/invitations?done=told");
  assert.equal(numbers.contacts.byId(fay.id).told, 1);
});

/* ------------------------------------------------ texts about what is published */

test("a member is told of new pieces unless they say otherwise, and of every change to the corpus if they ask; only the main admin sends", async () => {
  // new pieces are ticked to begin with, and changes to the corpus are not
  const preferences = await read("/account", "ada");
  assert.match(preferences, /<span>New Pieces<\/span>/);
  assert.match(preferences, /<span>All additions, including Foundations<\/span>/);
  assert.match(preferences, /value="pieces" checked/);
  assert.doesNotMatch(preferences, /value="corpus" checked/);
  assert.match(preferences, /Sent as a text to the number you were invited by/);
  assert.equal(users.byId(people.ada.id).texts, "pieces");
  // a member who did not come by an invitation chooses as well; nothing is said of there being no number to reach them by
  assert.doesNotMatch(await read("/account", "mira"), /There is no number for you here|Sent as a text/);
  assert.equal(sentTo(await post("/account/texts", "mira", { texts: "corpus" })), "/account?done=texts#notifications");
  assert.equal(users.byId(people.mira.id).texts, "corpus");
  assert.match(await read("/account", "mira"), /value="corpus" checked/);

  const piece = posts.create({ authorId: people.lorelei.id, title: "A second piece", body: "More.", status: "published" });
  // only the main admin sends it, and is the only one shown the way to
  assert.match(await read(`/p/${piece}`, "lorelei"), new RegExp(`href="/p/${piece}/text"`));
  for (const who of ["zak", "mira", "ada"]) {
    assert.doesNotMatch(await read(`/p/${piece}`, who), /\/text"/);
    assert.equal((await get(`/p/${piece}/text`, who)).status, 404);
    assert.equal((await post(`/p/${piece}/text`, who)).status, 404);
  }
  // Ada, who has said nothing, is to be told of it; Mira, who asked, has no number here
  assert.match(await read(`/p/${piece}/text`, "lorelei"), /1 member is to be sent it\./);

  // Dov takes up his account too, and asks to be told of nothing; Ada asks for everything there is
  const dov = await post(pathOf(textTo("+14155550104").link), null, { username: "dov", password: "another four words entirely" });
  const dovCookie = dov.headers.get("set-cookie").split(";")[0];
  const dovCsrf = auth.findSession(dovCookie.split("=")[1]).csrf;
  const dovId = users.byUsername("dov").id;
  assert.equal(users.byId(dovId).texts, "pieces");
  assert.equal(sentTo(await post("/account/texts", null, {}, { cookie: dovCookie, csrf: dovCsrf })), "/account?done=texts#notifications");
  assert.equal(users.byId(dovId).texts, "");
  const asked = new URLSearchParams([["texts", "corpus"], ["texts", "pieces"], ["texts", "everything"], ["_csrf", people.ada.csrf]]);
  await fetch(`${base}/account/texts`, { method: "POST", redirect: "manual", headers: { Origin: base, Cookie: people.ada.cookie }, body: asked });
  assert.equal(users.byId(people.ada.id).texts, "pieces corpus");

  const page = await read(`/p/${piece}/text`, "lorelei");
  assert.match(page, /New at Gesserit: A second piece/);
  assert.match(page, /1 member is to be sent it\./);

  // sent, it goes to Ada and not to Dov
  const before = carried.length;
  assert.equal(sentTo(await post(`/p/${piece}/text`, "lorelei")), `/p/${piece}/text`);
  await sendingOver();
  assert.deepEqual(
    carried.slice(before).map((each) => [each.to, each.body]),
    [["+14155550101", `New at Gesserit: A second piece ${base}/p/${piece}`]]
  );
  assert.equal((await post(`/p/${piece}/text`, "lorelei")).status, 422);
  // whoever is told of every change to the corpus is told of a new piece, which is one: sent again, it goes to Dov and not to Ada twice
  await post("/account/texts", null, { texts: "corpus" }, { cookie: dovCookie, csrf: dovCsrf });
  assert.match(await read(`/p/${piece}/text`, "lorelei"), /1 member has been sent this one already/);
  await post(`/p/${piece}/text`, "lorelei");
  await sendingOver();
  assert.deepEqual(
    carried.slice(before + 1).map((each) => each.to),
    ["+14155550104"]
  );
  assert.equal((await post(`/p/${piece}/text`, "lorelei")).status, 422);

  // a work added to the foundations is a change to the corpus, and goes to those who asked for that: not to whoever is told of new pieces alone
  const work = posts.create({ authorId: people.lorelei.id, title: "An older book", body: "", status: "published", work: { creator: "Someone", medium: "Book (whole)" } });
  assert.match(await read(`/p/${work}`, "lorelei"), new RegExp(`href="/p/${work}/text"`));
  assert.match(await read(`/p/${work}/text`, "lorelei"), /2 members are to be sent it\./);
  await post("/account/texts", "ada", { texts: "pieces" });
  assert.match(await read(`/p/${work}/text`, "lorelei"), /1 member is to be sent it\./);
  await post(`/p/${work}/text`, "lorelei");
  await sendingOver();
  assert.deepEqual(
    carried.slice(before + 2).map((each) => [each.to, each.body]),
    [["+14155550104", `New at Gesserit: An older book ${base}/p/${work}`]]
  );

  // unticked, nothing more comes; nor to someone taken off the list, whose account stays
  await post("/account/texts", "ada", {});
  assert.equal(users.byId(people.ada.id).texts, "");
  const dovContact = numbers.contacts.all().find((each) => each.name === "Dov Hale");
  await post(`/invitations/${dovContact.id}/remove`, "lorelei");
  assert.ok(users.byUsername("dov").active);
  const third = posts.create({ authorId: people.lorelei.id, title: "A third", body: "More still.", status: "published" });
  assert.match(await read(`/p/${third}/text`, "lorelei"), /Nobody who has not been sent it is to be told of it/);
  assert.equal((await post(`/p/${third}/text`, "lorelei")).status, 422);
  assert.equal(carried.length, before + 3);

  // a piece under review is not one to send a text about
  const draft = posts.create({ authorId: people.lorelei.id, title: "Not yet", body: "Under review.", status: "draft" });
  assert.equal((await get(`/p/${draft}/text`, "lorelei")).status, 404);
});

test("the words of each text are the admins' to write, and must carry the link", async () => {
  const words = {
    invite: "Something is up at last. Yours: {link} Reply STOP to hear no more.",
    again: "Still here: {link}",
    piece: "{title}, new: {link}",
  };
  assert.equal(sentTo(await post("/invitations/words", "lorelei", words)), "/invitations/texts?done=words#words");
  assert.match(await read("/invitations/texts", "lorelei"), /Something is up at last\./);
  const without = await post("/invitations/words", "lorelei", { ...words, again: "Still here." });
  assert.equal(without.status, 422);
  assert.equal(texts.wordsFor("again"), "Still here: {link}");

  // the new words are what is sent
  const gil = await putDown("Gil Roe", "+14155550107");
  await post(`/invitations/${gil.id}/tell`, "lorelei");
  assert.match(textTo("+14155550107").body, /^Something is up at last\. Yours: http:\/\/\S+\/welcome\/[\w-]{24} Reply STOP/);

  // sent to a number of her own to see how it reads, the number is not kept and the link opens no account
  const count = numbers.contacts.count();
  assert.equal(sentTo(await post("/invitations/try", "lorelei", { number: "415 555 0190" })), "/invitations/texts?done=tried#try");
  assert.equal(textTo("+14155550190").link, `${base}/login`);
  assert.equal(numbers.contacts.count(), count);
});

/* ------------------------------------------------------- a link passed on by hand */

/** the link on a page that has just issued one */
function issuedOn(page) {
  const link = page.match(/<code id="issued-link">([^<]+)<\/code>/)?.[1];
  assert.ok(link, "the page shows no link");
  assert.match(link, new RegExp(`^${base}/welcome/[\\w-]{24}$`));
  return link;
}

let handed;

test("an admin puts someone down without a number and is given their link, once, to pass on", async () => {
  const before = carried.length;
  const made = await post("/invitations", "zak", { name: "Ivo Kern", shell: "core", then: "link" });
  assert.equal(made.status, 201);
  const page = await made.text();
  handed = issuedOn(page);
  assert.match(page, /A link for <strong>Ivo Kern<\/strong>/);
  assert.match(page, /data-copy="issued-link"/);

  const ivo = numbers.contacts.all().find((each) => each.name === "Ivo Kern");
  assert.equal(ivo.number, null);
  assert.equal(ivo.told, 0);
  assert.ok(ivo.linked_at);
  // the list says how they stand, and does not show the link again
  const list = await read("/invitations", "lorelei");
  assert.match(list, /Given a link/);
  assert.match(list, /Their link is good until/);
  assert.ok(!list.includes(pathOf(handed)));
  assert.ok(!everythingKept().includes(handed.split("/").pop()), "a link is kept as it was issued");

  // nothing was sent, and nothing can be: with no number they are passed over by the texts
  assert.equal((await post(`/invitations/${ivo.id}/tell`, "lorelei")).status, 409);
  assert.equal((await post("/invitations/tell", "lorelei", { which: "first" })).status, 409);
  assert.equal(carried.length, before);

  // someone put down with nothing more is on the list and has no link
  assert.equal(sentTo(await post("/invitations", "zak", { name: "Kit Vale" })), "/invitations?done=added");
  const kit = numbers.contacts.all().find((each) => each.name === "Kit Vale");
  assert.equal(kit.link_until, null);
  assert.match(await read("/invitations", "zak"), /Not invited yet/);
  // a number given them later is kept as any is, and taken away again by leaving it empty
  await post(`/invitations/${kit.id}`, "zak", { name: "Kit Vale", number: "415 555 0110", place: "99" });
  assert.equal(numbers.open(numbers.contacts.byId(kit.id).number), "+14155550110");
  await post(`/invitations/${kit.id}`, "zak", { name: "Kit Vale", number: "", place: "99" });
  assert.equal(numbers.contacts.byId(kit.id).number, null);
  assert.equal(numbers.contacts.byId(kit.id).number_mark, null);
  assert.equal(sentTo(await post(`/invitations/${kit.id}/remove`, "zak")), "/invitations?done=removed");

  // a new link ends the one before it
  const again = await post(`/invitations/${ivo.id}/link`, "lorelei");
  assert.equal(again.status, 200);
  const newer = issuedOn(await again.text());
  assert.notEqual(newer, handed);
  assert.equal((await get(pathOf(handed))).status, 404);
  assert.equal((await get(pathOf(newer))).status, 200);
  handed = newer;

  // who did what is on the record, by name and never by number
  const record = adminLog.latest(50).filter((entry) => entry.action.startsWith("invite-"));
  const did = (action, by, detail) => record.some((entry) => entry.action === action && entry.by_username === by && entry.detail === detail);
  // (and that he was invited to the hidden core, which is more than is given unless it is said)
  assert.ok(did("invite-added", "zak", "Ivo Kern, for the core"));
  assert.ok(did("invite-link", "zak", "Ivo Kern"));
  assert.ok(did("invite-link", "lorelei", "Ivo Kern"));
  assert.ok(did("invite-removed", "zak", "Kit Vale"));
  assert.ok(did("invite-texts", "lorelei", "the announcement to 3 people"));
  for (const entry of record) assert.doesNotMatch(entry.detail ?? "", /\d{4}/);
});

test("a link passed on by hand is taken up as one in a text is, and whoever came by it says what they would be told of, though there is no number to tell them by", async () => {
  const welcome = await get(pathOf(handed));
  assert.match(await welcome.text(), /Welcome, Ivo Kern/);
  const taken = await post(pathOf(handed), null, { username: "ivo", password: "some other four words" });
  assert.equal(sentTo(taken), `/p/${centre}`);
  const cookie = taken.headers.get("set-cookie").split(";")[0];
  const ivo = users.byUsername("ivo");
  assert.equal(ivo.name, "Ivo Kern");
  assert.equal(ivo.role, "member");
  people.ivo = { id: ivo.id, cookie, csrf: auth.findSession(cookie.split("=")[1]).csrf };

  // spent, and there is no making another for someone who is in
  assert.equal((await get(pathOf(handed))).status, 404);
  const contact = numbers.contacts.byUser(ivo.id);
  assert.ok(contact.accepted_at);
  assert.equal((await post(`/invitations/${contact.id}/link`, "zak")).status, 409);
  const list = await read("/invitations", "zak");
  const [among, waiting = ""] = list.split('id="invited"');
  assert.match(among, new RegExp(`<a href="/m/${ivo.username}">${ivo.name}</a>`), "they are among the members");
  assert.doesNotMatch(waiting, new RegExp(ivo.name));
  assert.doesNotMatch(list, new RegExp(`action="/invitations/${contact.id}/link"`));

  // they say what they would be told of, as any member does; nothing is said of there being no number to tell them by
  const account = await read("/account", "ivo");
  assert.match(account, /value="pieces" checked/);
  assert.doesNotMatch(account, /There is no number for you here|Sent as a text/);
  assert.equal(sentTo(await post("/account/texts", "ivo", {})), "/account?done=texts#notifications");
  assert.equal(users.byId(ivo.id).texts, "");
});

test("a text that does not go leaves the link someone was handed as it was, and one that goes takes its place", async () => {
  const jo = await putDown("Jo Pell", "+14155550109");
  const first = issuedOn(await (await post(`/invitations/${jo.id}/link`, "zak")).text());
  assert.equal(numbers.contacts.byId(jo.id).told, 0);
  // holding a link, they are passed over when the announcement goes to everyone, and can be texted by themselves
  assert.doesNotMatch(await read("/invitations/texts", "zak"), /Text the announcement to/);
  assert.equal((await post("/invitations/tell", "zak", { which: "first" })).status, 409);
  assert.equal(carried.filter((each) => each.to === "+14155550109").length, 0);

  refusals.set("+14155550109", 30007);
  const refused = await post(`/invitations/${jo.id}/tell`, "zak");
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /took it for spam/);
  assert.equal((await get(pathOf(textTo("+14155550109").link))).status, 404);
  assert.equal((await get(pathOf(first))).status, 200);

  refusals.delete("+14155550109");
  assert.equal(sentTo(await post(`/invitations/${jo.id}/tell`, "zak")), "/invitations?done=told");
  assert.equal((await get(pathOf(first))).status, 404);
  assert.equal((await get(pathOf(textTo("+14155550109").link))).status, 200);
  // a link made by hand is not a text: they have been texted once, and can be once more
  assert.equal(numbers.contacts.byId(jo.id).told, 1);
  assert.match(await read("/invitations", "zak"), /Text once more/);
});

/* ------------------------------------------- a screen name, an address and a role */

test("someone is invited with a screen name proposed for them, an address and a role, which are theirs when they come in", async () => {
  const refused = async (fields, why) => {
    const response = await post("/invitations", "lorelei", { name: "Nel Ward", ...fields });
    assert.equal(response.status, 422);
    assert.match(await response.text(), why);
  };
  await refused({ screen_name: "not a name!" }, /A screen name is 2 to 32 letters/);
  await refused({ screen_name: "mira" }, /is a member’s already/);
  await refused({ email: "not an address" }, /That is not an email address/);
  await refused({ role: "A role nobody has" }, /There is no such role/);
  await refused({ role: "+", new_role: "x".repeat(41) }, /Keep a role under 40/);
  assert.equal(numbers.contacts.all().filter((each) => each.name === "Nel Ward").length, 0);

  const before = carried.length;
  const made = await post("/invitations", "lorelei", { name: "Nel Ward", screen_name: "SisterNel", email: "nel@example.org", role: "Sister (QUB)", shell: "core", then: "link" });
  assert.equal(made.status, 201);
  const page = await made.text();
  const link = issuedOn(page);
  // the link is hers to send, and can be written to the address from her own mail
  assert.match(page, /href="mailto:nel@example\.org\?subject=/);
  assert.equal(carried.length, before);

  const nel = numbers.contacts.all().find((each) => each.name === "Nel Ward");
  assert.equal(nel.screen_name, "SisterNel");
  assert.equal(nel.title, "Sister (QUB)");
  assert.equal(nel.number, null);
  // an address is sealed as a number is, shown on the list by its ends and in full only where it is changed
  assert.equal(numbers.open(nel.email), "nel@example.org");
  assert.ok(!everythingKept().includes("nel@example.org"), "the address is in what the forum keeps");
  const list = await read("/invitations", "zak");
  assert.match(list, /n•••@example\.org/);
  assert.doesNotMatch(list, /nel@example\.org/);
  assert.match(list, /<td class="members__username">\s*<span\s+class="cell"[^>]*data-value="SisterNel"[^>]*>SisterNel<\/span\s*>\s*<\/td>/);
  assert.match(await read(`/invitations/${nel.id}`, "zak"), /value="nel@example\.org"/);

  // a role there is not yet is made by typing it, and is in every list from then on
  assert.doesNotMatch(await read("/invitations/new", "zak"), /Acolyte/);
  assert.equal(sentTo(await post(`/invitations/${nel.id}/role`, "zak", { role: "+", new_role: "  Acolyte " })), "/invitations");
  assert.equal(numbers.contacts.byId(nel.id).title, "Acolyte");
  assert.match(await read("/invitations/new", "zak"), /<option value="Acolyte"\s*>Acolyte<\/option>/);
  // chosen from the list, it is saved without the page being left
  const quiet = await fetch(`${base}/invitations/${nel.id}/role`, {
    method: "POST",
    headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
    body: new URLSearchParams({ role: "outer party", _csrf: people.zak.csrf }),
  });
  assert.equal(quiet.status, 200);
  assert.deepEqual(await quiet.json(), { ok: true });
  assert.equal(numbers.contacts.byId(nel.id).title, "Outer Party");
  // a role that was typed is one from then on, though nobody has it any longer: it is offered, and can be chosen again
  assert.match(await read("/invitations/new", "zak"), /<option value="Acolyte"\s*>Acolyte<\/option>/);
  assert.equal(sentTo(await post(`/invitations/${nel.id}/role`, "zak", { role: "acolyte" })), "/invitations");
  assert.equal(numbers.contacts.byId(nel.id).title, "Acolyte");
  // the last thing on the list is not a role: it leads to where the roles are renamed and deleted, and changes nothing
  assert.match(await read("/invitations", "zak"), /<option value="~" data-href="\/invitations\/roles">Edit roles…<\/option>/);
  assert.equal(sentTo(await post(`/invitations/${nel.id}/role`, "zak", { role: "~" })), "/invitations/roles");
  assert.equal(numbers.contacts.byId(nel.id).title, "Acolyte");

  // there an admin renames a role, for everyone who has it and everyone who is to, or deletes it, which leaves them with none
  const roleId = (name) => roleList().find((role) => role.name === name)?.id;
  const roles = await read("/invitations/roles", "zak");
  assert.match(roles, /<h1 class="page-title">Roles<\/h1>/);
  // how many have each is written out as a word, never as a figure
  assert.deepEqual(
    [...roles.matchAll(/<td class="roles__held">(?:<span class="members__none">)?([^<]+)/g)].map((found) => found[1]),
    roleList().map((role) => (role.held === 0 ? "None" : inWords(role.held)))
  );
  assert.match(roles, /<td class="roles__held">One<\/td>/);
  assert.doesNotMatch(roles, /<td class="roles__held">\d/);
  assert.deepEqual([1, 2, 12, 19, 20, 21, 40, 99, 100, 104, 320, 999].map(inWords), [
    "One", "Two", "Twelve", "Nineteen", "Twenty", "Twenty-one", "Forty", "Ninety-nine", "One hundred", "One hundred and four", "Three hundred and twenty", "Nine hundred and ninety-nine",
  ]);
  assert.deepEqual([1000, -1, 2.5].map(inWords), ["1000", "-1", "2.5"], "past what is written out, it is left in figures");
  assert.match(roles, new RegExp(`<form class="roles__name" method="post" action="/invitations/roles/${roleId("Acolyte")}">[\\s\\S]*?name="name" value="Acolyte"`));
  assert.equal(roleList().find((role) => role.name === "Acolyte").held, 1);
  for (const [name, why] of [["", /Give the role a name/], ["x".repeat(41), /under 40 characters/], ["outer party", /a role of that name already/]]) {
    const refused = await post(`/invitations/roles/${roleId("Acolyte")}`, "zak", { name });
    assert.equal(refused.status, 422, name);
    assert.match(await refused.text(), why);
  }
  assert.equal(sentTo(await post(`/invitations/roles/${roleId("Acolyte")}`, "zak", { name: " Acolyte  of the Order " })), "/invitations/roles?done=role");
  assert.equal(numbers.contacts.byId(nel.id).title, "Acolyte of the Order");
  // typed over where it stands, it is saved without the page being left, and what is the matter with it is said
  const typed = (name) =>
    fetch(`${base}/invitations/roles/${roleId("Acolyte of the Order") ?? roleId("Acolyte")}`, {
      method: "POST",
      headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
      body: new URLSearchParams({ name, _csrf: people.zak.csrf }),
    });
  assert.deepEqual(await (await typed("Sister (QUB)")).json(), { error: "There is a role of that name already." });
  assert.deepEqual(await (await typed("Acolyte")).json(), { ok: true, value: "Acolyte", shown: "Acolyte" });
  assert.equal(numbers.contacts.byId(nel.id).title, "Acolyte");
  // a new one is added at the foot of the list, by its name, and is offered from then on
  assert.match(roles, /<label class="visually-hidden" for="new-role">Role name<\/label>\s*<input id="new-role" name="name" value="" maxlength="40" autocomplete="off" placeholder="Role name" required \/>/);
  assert.doesNotMatch(roles, /A new role/);
  assert.equal(sentTo(await post("/invitations/roles", "zak", { name: "Novice" })), "/invitations/roles?done=role");
  assert.equal((await post("/invitations/roles", "zak", { name: "novice" })).status, 422);
  assert.deepEqual(roleList().map((role) => role.name).slice(-2), ["Acolyte", "Novice"]);

  // the roles are put in order by dragging them: each row has a handle, and the order they are left in is the one they
  // are listed in and offered in from then on. Nothing else of a role is changed by it, and nobody's role
  const order = () => roleList().map((role) => role.id);
  const offered = async () => [...(await read("/invitations/new", "zak")).match(/<select id="role"[\s\S]*?<\/select>/)[0].matchAll(/<option value="([^"+~]+)"/g)].map((found) => found[1]);
  const began = order();
  const names = roleList().map((role) => role.name);
  const listed = await read("/invitations/roles", "zak");
  assert.match(listed, /<tbody data-order>\s*<tr data-id="\d+">\s*<td class="ledger__move">\s*<button class="ledger__grip" type="button" data-grip aria-label="Move [^"]+: drag it, or use the arrow keys" hidden>/);
  assert.deepEqual([...listed.matchAll(/<tr data-id="(\d+)">/g)].map((found) => Number(found[1])), began);
  assert.match(listed, /<form method="post" action="\/invitations\/roles\/order" data-order-form hidden>/);
  assert.match(listed, /<script src="\/static\/scribe\.js\?v=\w+" defer><\/script>/);
  const turned = [...began].reverse();
  const put = await fetch(`${base}/invitations/roles/order`, {
    method: "POST",
    headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
    body: new URLSearchParams({ ids: turned.join(" "), _csrf: people.zak.csrf }),
  });
  assert.deepEqual([put.status, await put.json()], [200, { ok: true }]);
  assert.deepEqual(order(), turned);
  assert.deepEqual(await offered(), [...names].reverse());
  assert.deepEqual([...(await read("/invitations/roles", "zak")).matchAll(/<tr data-id="(\d+)">/g)].map((found) => Number(found[1])), turned);
  assert.equal(numbers.contacts.byId(nel.id).title, "Acolyte");
  // an order that cannot be read is refused, and so is anyone who does not keep the members; the roles are as they were
  for (const ids of ["", "1 1", "one two", "0"]) assert.equal((await post("/invitations/roles/order", "zak", { ids })).status, 400, ids);
  assert.equal((await post("/invitations/roles/order", "mira", { ids: began.join(" ") })).status, 404);
  assert.equal((await post("/invitations/roles/order", null, { ids: began.join(" ") }, { cookie: people.zak.cookie, csrf: "not-the-token" })).status, 403);
  assert.deepEqual(order(), turned);
  // with no script, the same is sent by a form, and leads back to the page
  assert.equal(sentTo(await post("/invitations/roles/order", "zak", { ids: began.join(" ") })), "/invitations/roles");
  assert.deepEqual(order(), began);
  assert.deepEqual(roleList().map((role) => role.name), names);
  // deleted, a role is offered no longer, and whoever had it has none; the three the forum began with can be deleted as any can
  const asked = await read("/invitations/roles", "zak");
  assert.match(asked, /data-confirm="Delete the role Acolyte\? The one person who has it is left with no role\."/);
  assert.match(asked, /data-confirm="Delete the role Novice\? Nobody has it\."/);
  assert.equal(sentTo(await post(`/invitations/roles/${roleId("Acolyte")}/remove`, "zak")), "/invitations/roles?done=role-gone");
  assert.equal(numbers.contacts.byId(nel.id).title, null);
  for (const name of ["Novice", "Reverend Mother"]) sentTo(await post(`/invitations/roles/${roleId(name)}/remove`, "zak"));
  assert.doesNotMatch(await read("/invitations/new", "zak"), /<option[^>]*>\s*(Acolyte|Novice|Reverend Mother)/);
  assert.equal((await post(`/invitations/${nel.id}/role`, "zak", { role: "Acolyte" })).status, 422);
  assert.equal((await post("/invitations/roles/999999", "zak", { name: "Nothing" })).status, 404);
  // the roles are the admins' to change: to anyone else the page is not there
  assert.equal((await get("/invitations/roles", "mira")).status, 404);
  assert.equal((await post("/invitations/roles", "mira", { name: "Hers" })).status, 404);
  sentTo(await post("/invitations/roles", "zak", { name: "Reverend Mother" }));
  sentTo(await post(`/invitations/${nel.id}/role`, "zak", { role: "Outer Party" }));

  // what is kept of someone invited is typed over where they stand in the log, one thing at a time: the screen name proposed
  // for them and their number, each saved as it is left, and what is the matter with what was typed said in the answer
  const cell = (path, fields, who = "zak") =>
    fetch(`${base}${path}`, {
      method: fields ? "POST" : "GET",
      headers: { Origin: base, Cookie: people[who].cookie, Accept: "application/json" },
      ...(fields && { body: new URLSearchParams({ ...fields, _csrf: people[who].csrf }) }),
    });
  const name = `/invitations/${nel.id}/screen-name`;
  for (const [typed, error] of [["no spaces", numbers.SCREEN_NAME_SAYS], ["mira", "That screen name is a member’s already. Propose another."]]) {
    const refused = await cell(name, { screen_name: typed });
    assert.equal(refused.status, 422);
    assert.deepEqual(await refused.json(), { error });
  }
  assert.equal(numbers.contacts.byId(nel.id).screen_name, "SisterNel");
  assert.deepEqual(await (await cell(name, { screen_name: "Sister.Nel" })).json(), { ok: true, value: "Sister.Nel", shown: "Sister.Nel" });
  assert.equal(numbers.contacts.byId(nel.id).screen_name, "Sister.Nel");
  assert.equal((await cell(name, { screen_name: "SisterNel" })).status, 200);
  // the log shows only the end of a number: the whole of it is asked for by the admin who is about to type over it
  const number = `/invitations/${nel.id}/number`;
  assert.deepEqual(await (await cell(number)).json(), { value: "", unread: false, keeps: true });
  const wrong = await cell(number, { number: "not a number" });
  assert.equal(wrong.status, 422);
  assert.match((await wrong.json()).error, /not a telephone number/);
  assert.deepEqual(await (await cell(number, { number: "+1 415 555 0190" })).json(), { ok: true, shown: "••••••• 0190" });
  assert.equal(numbers.open(numbers.contacts.byId(nel.id).number), "+14155550190");
  assert.deepEqual(await (await cell(number)).json(), { value: "+14155550190", unread: false, keeps: true });
  assert.match(await read("/invitations", "zak"), /<span\s+class="cell cell--number"\s+data-cell\s+data-action="\/invitations\/\d+\/number"\s+data-name="number"\s+data-fetch\s+data-label="Phone number of Nel Ward"\s*>•+ 0190<\/span/);
  // emptied, none is kept; and nothing else of her is touched by any of it
  assert.deepEqual(await (await cell(number, { number: "" })).json(), { ok: true, shown: null });
  const after = numbers.contacts.byId(nel.id);
  assert.deepEqual([after.number, after.name, after.screen_name, after.title, numbers.open(after.email)], [null, "Nel Ward", "SisterNel", "Outer Party", "nel@example.org"]);
  // it is the admins' to do, with the page's own token
  for (const path of [name, number]) {
    assert.equal((await cell(path, { screen_name: "Hers", number: "+14155550191" }, "mira")).status, 404, path);
    assert.equal((await fetch(`${base}${path}`, { method: "POST", headers: { Origin: base, Cookie: people.zak.cookie }, body: new URLSearchParams({ number: "+14155550191" }) })).status, 403);
  }
  assert.equal((await cell(number, undefined, "mira")).status, 404);

  // the page the link leads to proposes the screen name, which is hers to keep or to change
  assert.match(await read(pathOf(link)), /name="username"\s+value="SisterNel"/);
  const taken = await post(pathOf(link), null, { username: "SisterNel", password: "four words for nel ward" });
  assert.equal(sentTo(taken), `/p/${centre}`);
  const user = users.byUsername("SisterNel");
  assert.equal(user.name, "Nel Ward");
  assert.equal(user.title, "Outer Party");
  assert.equal(user.texts, "pieces");

  // in, her role is changed among the members, by an admin and nobody else
  const among = (await read("/invitations", "zak")).split('id="invited"')[0];
  assert.match(among, new RegExp(`action="/members/${user.id}/role"`));
  assert.equal(sentTo(await post(`/members/${user.id}/role`, "zak", { role: "Reverend Mother" })), "/invitations");
  assert.equal(users.byId(user.id).title, "Reverend Mother");
  assert.equal((await post(`/members/${user.id}/role`, "mira", { role: "Outer Party" })).status, 403);
  assert.equal(users.byId(user.id).title, "Reverend Mother");
  // and no role is one too
  await post(`/members/${user.id}/role`, "zak", { role: "" });
  assert.equal(users.byId(user.id).title, null);
});

/* ------------------------------------------------------- nothing gives a number away */

test("no number is kept as it is, said by the server, or shown on any page but the admins' own", async () => {
  const all = ["0101", "0113", "0104", "0105", "0106", "0107", "0102", "0103", "0190", "0109", "0110"].map((end) => `415555${end}`);

  // not in the database, nor in anything beside it
  const kept = everythingKept();
  // (it is the forum's own database that is read here: the names are in it, as they were typed)
  assert.ok(kept.includes("Cy Vane-Holt"));
  for (const number of all) assert.ok(!kept.includes(number), `${number} is in what the forum keeps`);
  // not what a link was either: only what it comes to
  for (const { body } of carried) {
    const token = body.match(/\/welcome\/([\w-]+)/)?.[1];
    if (token) assert.ok(!kept.includes(token), "a link is kept as it was sent");
  }
  // nor in anything the server has said
  for (const number of all) assert.ok(!output.includes(number), `${number} is in what the server said`);

  // nor on any page anyone else can ask for: a sub-admin, a member who came by a text, one who came by a link
  const piece = posts.create({ authorId: people.lorelei.id, title: "Ordinary", body: "A page like any other.", status: "published" });
  const pages = ["/", "/corpus", "/members", "/account", `/p/${piece}`, "/m/ada.quill", "/search?q=415", "/search?q=Quill", "/submit"];
  for (const who of ["mira", "ada", "ivo"]) {
    for (const path of [...pages, "/invitations"]) {
      const page = await read(path, who);
      for (const number of all) assert.ok(!page.includes(number), `${number} is on ${path} for ${who}`);
      assert.doesNotMatch(page, /\+1415|Cy Vane|Fay Orr|Gil Roe|Jo Pell/, `${path} for ${who}`);
    }
  }
  // nor, for an admin, anywhere but the list
  for (const path of pages) {
    const page = await read(path, "zak");
    for (const number of all) assert.ok(!page.includes(number), `${number} is on ${path} for zak`);
    assert.doesNotMatch(page, /\+1415|Cy Vane|Fay Orr|Gil Roe|Jo Pell/, `${path} for zak`);
  }
  // and the list shows an admin the ends of them, and no more
  for (const who of ["lorelei", "zak"]) {
    const list = await read("/invitations", who);
    for (const number of all) assert.ok(!list.includes(number));
    assert.match(list, /•+ 0113/);
  }
});

test("the log keeps a number for a member as it does for someone invited: an admin gives one, changes it and takes it away", async () => {
  const edit = `/members/${people.mira.id}/edit`;
  const save = (fields, who = "zak") => post(edit, who, { name: "Mira Okafor", username: "mira", ...fields });
  const hers = () => numbers.contacts.byUser(people.mira.id);
  const count = numbers.contacts.count();
  // she came by no invitation, so there is none yet; the page she is changed on asks for one
  assert.equal(hers(), null);
  assert.match(await read(edit, "zak"), /<label for="number">Phone number<\/label>\s*<input id="number" name="number" value=""/);
  // what is typed must be a number, and nobody else's
  for (const [number, said] of [
    ["tomorrow", /not a telephone number/],
    ["+1 415 555 0101", /in the log already/],
  ]) {
    const refused = await save({ number });
    assert.equal(refused.status, 422, number);
    assert.match(await refused.text(), said);
  }
  assert.equal(hers(), null);
  // given, it is kept sealed with her account, as one who has come in
  assert.equal(sentTo(await save({ number: "415 555 0177" })), "/invitations?done=saved");
  assert.equal(numbers.open(hers().number), "+14155550177");
  assert.ok(hers().accepted_at, "she is not someone still to be invited");
  assert.equal(numbers.contacts.count(), count + 1);
  assert.ok(!everythingKept().includes("4155550177"), "the number is not in what the forum keeps as it is");
  // the log shows its end in her row, and not among those invited; in full it is only on the page it is changed on
  for (const who of ["lorelei", "zak"]) {
    const [members, invited = ""] = (await read("/invitations", who)).split('id="invited"');
    assert.match(members, /<td class="members__username">\s*<span\s+class="cell"[^>]*data-value="mira"[^>]*>mira<\/span\s*>\s*<\/td>\s*<td class="numbers__number"><span\s+class="cell cell--number"[^>]*data-fetch[^>]*>•+ 0177/);
    assert.doesNotMatch(members + invited, /4155550177/);
    assert.doesNotMatch(invited, /Mira Okafor/);
  }
  assert.match(await read(edit, "zak"), /name="number" value="\+14155550177"/);
  // a form that does not ask for it leaves it as it is, and so does the same number again
  assert.equal(sentTo(await post(edit, "zak", { name: "Mira Okafor", username: "mira" })), "/invitations?done=saved");
  sentTo(await save({ number: "+14155550177" }));
  assert.equal(numbers.open(hers().number), "+14155550177");
  // changed, it is the new one; emptied, none is kept, and nothing else of her is touched
  sentTo(await save({ number: "+1 415 555 0178" }));
  assert.equal(numbers.open(hers().number), "+14155550178");
  sentTo(await save({ number: "" }));
  assert.equal(hers().number, null);
  assert.equal(users.byId(people.mira.id).name, "Mira Okafor");
  assert.match(await read("/invitations", "zak"), /<td class="members__username">\s*<span\s+class="cell"[^>]*data-value="mira"[^>]*>mira<\/span\s*>\s*<\/td>\s*<td class="numbers__number"><span\s+class="cell cell--number"[^>]*data-fetch[^>]*><span class="members__none">—<\/span>/);
  // it is also typed over where it stands in the log: the whole of it is asked for by the admin about to, and saved as it is left
  const cell = (fields, who = "zak") =>
    fetch(`${base}/members/${people.mira.id}/number`, {
      method: fields ? "POST" : "GET",
      headers: { Origin: base, Cookie: people[who].cookie, Accept: "application/json" },
      ...(fields && { body: new URLSearchParams({ ...fields, _csrf: people[who].csrf }) }),
    });
  assert.deepEqual(await (await cell()).json(), { value: "", unread: false, keeps: true });
  const wrong = await cell({ number: "12" });
  assert.equal(wrong.status, 422);
  assert.match((await wrong.json()).error, /not a telephone number/);
  assert.equal(hers().number, null);
  assert.deepEqual(await (await cell({ number: "+1 (415) 555-0179" })).json(), { ok: true, shown: "••••••• 0179" });
  assert.equal(numbers.open(hers().number), "+14155550179");
  assert.deepEqual(await (await cell()).json(), { value: "+14155550179", unread: false, keeps: true });
  assert.deepEqual(await (await cell({ number: "" })).json(), { ok: true, shown: null });
  assert.equal(hers().number, null);
  assert.equal((await cell(undefined, "mira")).status, 403);
  assert.equal((await cell({ number: "+14155550179" }, "mira")).status, 403);
  // it is an admin's to do: a sub-admin who manages the members has no way to
  assert.equal((await get(edit, "mira")).status, 403);
  assert.equal((await save({ number: "+14155550179" }, "mira")).status, 403);
  assert.equal(hers().number, null);
  // (and so that what follows finds no one it does not expect, she is taken off again)
  db.prepare("DELETE FROM contacts WHERE id = ?").run(hers().id);
});

test("unless they are asked for the forum sends no texts: the pages they are written and sent from are not there, and whoever is invited is handed a link", async () => {
  const port = await freePort();
  const quiet = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: scratch, PUBLIC_URL: "", LATEX: "off", PACE: "off", TEXTS: "" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((ready, fail) => {
      quiet.once("error", fail);
      quiet.once("exit", (code) => fail(new Error(`the forum without texts stopped early (${code})`)));
      quiet.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
    });
    const at = `http://127.0.0.1:${port}`;
    const ask = (path, fields, who = "lorelei") => {
      const headers = { Origin: at, Cookie: people[who].cookie };
      if (!fields) return fetch(at + path, { redirect: "manual", headers });
      return fetch(at + path, { method: "POST", redirect: "manual", headers, body: new URLSearchParams({ ...fields, _csrf: people[who].csrf }) });
    };
    const before = carried.length;
    const piece = posts.create({ authorId: people.lorelei.id, title: "Told of by hand", body: "No text goes out.", status: "published" });
    const waiting = numbers.contacts.all().find((each) => !each.accepted_at && each.number);
    assert.ok(waiting, "someone with a number is still to come");

    // the log is there as it was, with everyone in it and the ends of their numbers; nothing in it leads to a text
    const log = await (await ask("/invitations")).text();
    assert.match(log, /<h1 class="page-title page-title--log">Member Log<\/h1>/);
    assert.match(log, new RegExp(waiting.name));
    assert.match(log, /•+ \d{4}/);
    assert.match(log, /<a class="button button--small" href="\/invitations\/new">Add Member<\/a>/);
    assert.doesNotMatch(log, /href="\/invitations\/texts"|\/tell"|Text them|Text once more/);
    // the pages the texts were written and sent from are not there, even for the main admin
    assert.equal((await ask("/invitations/texts")).status, 404);
    assert.equal((await ask("/invitations/words", { invite: "{link}", again: "{link}", piece: "{link}" })).status, 404);
    assert.equal((await ask("/invitations/try", { number: "+14155550199" })).status, 404);
    assert.equal((await ask("/invitations/tell", { which: "first" })).status, 404);
    assert.equal((await ask(`/invitations/${waiting.id}/tell`, {})).status, 404);
    // nor is a piece texted about: its page does not offer it, and the address is not there
    assert.doesNotMatch(await (await ask(`/p/${piece}`)).text(), /\/text"|Text it/);
    assert.equal((await ask(`/p/${piece}/text`)).status, 404);
    assert.equal((await ask(`/p/${piece}/text`, {})).status, 404);
    // preferences say nothing of a text
    assert.doesNotMatch(await (await ask("/account", null, "ada")).text(), /Sent as a text/);
    // someone is still invited, and given a link to be passed on by hand
    const told = numbers.contacts.byId(waiting.id).told;
    const made = await ask(`/invitations/${waiting.id}/link`, {});
    assert.equal(made.status, 200);
    assert.match(await made.text(), new RegExp(`<code id="issued-link">${at}/welcome/[\\w-]{24}</code>`));
    assert.equal(numbers.contacts.byId(waiting.id).told, told);
    // nothing was sent, and nothing that was kept of the texts has gone
    assert.equal(carried.length, before);
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM contacts WHERE told > 0").get().n > 0, "who was texted before is still on record");
  } finally {
    quiet.removeAllListeners("exit");
    const gone = new Promise((done) => quiet.once("exit", done));
    quiet.kill();
    await gone;
  }
});

test("without a key no number is taken, and without a texting account nothing is sent; a link can still be made and taken up", async () => {
  const port = await freePort();
  const bare = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      DATA_DIR: scratch,
      PUBLIC_URL: "",
      LATEX: "off",
      PACE: "off",
      NUMBERS_KEY: "",
      TWILIO_ACCOUNT_SID: "",
      TWILIO_AUTH_TOKEN: "",
      TWILIO_FROM: "",
      TEXTS: "on",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((ready, fail) => {
      bare.once("error", fail);
      bare.once("exit", (code) => fail(new Error(`the second server stopped early (${code})`)));
      bare.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
    });
    const at = `http://127.0.0.1:${port}`;
    const ask = (path, fields) => {
      const headers = { Origin: at, Cookie: people.lorelei.cookie };
      if (!fields) return fetch(at + path, { redirect: "manual", headers });
      return fetch(at + path, { method: "POST", redirect: "manual", headers, body: new URLSearchParams({ ...fields, _csrf: people.lorelei.csrf }) });
    };
    const page = await ask("/invitations");
    assert.equal(page.status, 200);
    const said = await page.text();
    // those on the list are named, but nothing of a number is shown, since none can be read. Where a number stands is
    // typed over all the same, as a screen name is; what is typed is not kept, and why is said where it was typed
    assert.match(said, /Cy Vane/);
    assert.match(said, /<td class="numbers__number"><span\s+class="cell cell--number"\s+data-cell\s+data-action="\/invitations\/\d+\/number"\s+data-name="number"\s+data-fetch\s+data-label="[^"]+"\s*>sealed<\/span\s*>/);
    assert.doesNotMatch(said, /•|\sname="number"|\/tell"/);
    const sealed = numbers.contacts.all().find((each) => each.name === "Cy Vane-Holt");
    const looked = await fetch(`${at}/invitations/${sealed.id}/number`, { headers: { Cookie: people.lorelei.cookie, Accept: "application/json" } });
    assert.deepEqual(await looked.json(), { value: "", unread: true, keeps: false });
    const typedOver = await fetch(`${at}/invitations/${sealed.id}/number`, {
      method: "POST",
      headers: { Origin: at, Cookie: people.lorelei.cookie, Accept: "application/json" },
      body: new URLSearchParams({ number: "+14155550199", _csrf: people.lorelei.csrf }),
    });
    assert.equal(typedOver.status, 422);
    assert.match((await typedOver.json()).error, /NUMBERS_KEY is not set/);
    assert.equal(numbers.open(numbers.contacts.byId(sealed.id).number), "+14155550113");
    const ofMember = await fetch(`${at}/members/${people.mira.id}/number`, {
      method: "POST",
      headers: { Origin: at, Cookie: people.lorelei.cookie, Accept: "application/json" },
      body: new URLSearchParams({ number: "+14155550177", _csrf: people.lorelei.csrf }),
    });
    assert.equal(ofMember.status, 422);
    assert.match((await ofMember.json()).error, /NUMBERS_KEY is not set/);
    assert.equal(numbers.contacts.byUser(people.mira.id), null);
    // where someone is added there is nowhere to type a number or an address, and nothing is said of it: they are added by a
    // link alone. Where the texts are kept says why
    const inviting = await (await ask("/invitations/new")).text();
    assert.match(inviting, /<h1 class="page-title">Add Member<\/h1>/);
    assert.doesNotMatch(inviting, /name="number"|name="email"|NUMBERS_KEY/);
    assert.match(await (await ask("/invitations/texts")).text(), /NUMBERS_KEY is not set/);
    const before = numbers.contacts.count();
    assert.equal((await ask("/invitations", { name: "Hal Ives", number: "+14155550108" })).status, 422);
    assert.equal((await ask("/invitations", { name: "Hal Ives", email: "hal@example.org" })).status, 422);
    assert.equal((await ask("/invitations/tell", { which: "first" })).status, 409);
    assert.equal(numbers.contacts.count(), before);
    // someone whose number is sealed can be renamed, and their number is as it was
    const cy = numbers.contacts.all().find((each) => each.name === "Cy Vane-Holt");
    const edit = await (await ask(`/invitations/${cy.id}`)).text();
    assert.doesNotMatch(edit, /name="number"|0113/);
    await ask(`/invitations/${cy.id}`, { name: "Cy Vane-Holt", place: "1" });
    assert.equal(numbers.open(numbers.contacts.byId(cy.id).number), "+14155550113");

    // a link needs neither a key nor a texting account
    const made = await ask("/invitations", { name: "Hal Ives", shell: "core", then: "link" });
    assert.equal(made.status, 201);
    const link = (await made.text()).match(/<code id="issued-link">([^<]+)<\/code>/)?.[1];
    assert.match(link, new RegExp(`^${at}/welcome/[\\w-]{24}$`));
    assert.match(await (await fetch(link)).text(), /Welcome, Hal Ives/);
    const taken = await fetch(link, { method: "POST", redirect: "manual", headers: { Origin: at }, body: new URLSearchParams({ username: "hal", password: "four words for hal ives" }) });
    assert.equal(taken.status, 303);
    assert.equal(users.byUsername("hal").name, "Hal Ives");
    // a member who came by an invitation is not told that anything will be sent them, and what they choose is kept all the same
    const was = users.byId(people.mira.id).title;
    const account = await fetch(`${at}/account`, { headers: { Cookie: people.ada.cookie } });
    assert.doesNotMatch(await account.text(), /There is no number for you here|Sent as a text/);
    // the page a member's line is changed on asks for their number all the same, and says why it cannot be kept only when one is typed
    const member = await (await ask(`/members/${people.mira.id}/edit`)).text();
    assert.match(member, /<label for="number">Phone number<\/label>\s*<input id="number" name="number" value=""/);
    assert.doesNotMatch(member, /NUMBERS_KEY|class="hint"/);
    const refused = await ask(`/members/${people.mira.id}/edit`, { name: "Mira Okafor", username: "mira", number: "+14155550177", role: "Outer Party" });
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), /NUMBERS_KEY is not set/);
    assert.equal(numbers.contacts.byUser(people.mira.id), null);
    assert.equal(users.byId(people.mira.id).title, was, "and nothing else on the form is saved while it is refused");
    // with no number typed the rest is saved, the role among it
    assert.equal((await ask(`/members/${people.mira.id}/edit`, { name: "Mira Okafor", username: "mira", number: "", role: "Outer Party" })).status, 303);
    assert.equal(users.byId(people.mira.id).title, "Outer Party");
    users.setTitle(people.mira.id, was);
    // someone whose number is sealed is asked for it too, and is told what leaving it empty does; left empty, it is as it was
    const ada = numbers.contacts.byUser(people.ada.id);
    if (ada?.number) {
      const sealed = await (await ask(`/members/${people.ada.id}/edit`)).text();
      assert.match(sealed, /<input id="number" name="number" value=""[^>]*\/>\s*<p class="hint">A number is kept for them that cannot be read here\./);
      const kept = ada.number;
      const adaNow = users.byId(people.ada.id);
      assert.equal((await ask(`/members/${people.ada.id}/edit`, { name: adaNow.name, username: adaNow.username, number: "" })).status, 303);
      assert.equal(numbers.contacts.byUser(people.ada.id).number, kept, "nothing typed over a number that cannot be read is not a wish to be rid of it");
    }
  } finally {
    bare.removeAllListeners("exit");
    const gone = new Promise((done) => bare.once("exit", done));
    bare.kill();
    await gone;
  }
});
