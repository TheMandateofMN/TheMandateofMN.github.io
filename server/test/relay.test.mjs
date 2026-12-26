/*
 * Sending to the group chats kept elsewhere, end to end: a real server with
 * a scratch database, and stand-ins for the two programs that are the main
 * admin's linked devices (test/fake-signal-cli.mjs, test/fake-whatsapp.mjs),
 * which write down what they are asked. What Signal and WhatsApp themselves
 * do with any of it is not something a test here can see.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = resolve(HERE, "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-relay-test-"));
process.env.DATA_DIR = scratch;

const auth = await import("../src/auth.mjs");
const { db, users } = await import("../src/db.mjs");
const relay = await import("../src/relay.mjs");
const { replies, thoughts, SHOWN } = await import("../src/stream.mjs");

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

/* what each stand-in was asked, in order */
const asked = (which) => {
  const file = join(scratch, `fake-${which}`, "log.jsonl");
  return existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
};
const signalSends = () => asked("signal").filter((each) => each.command === "send");
const whatsappSends = () => asked("whatsapp").filter((each) => each.did === "send");

/* what a test tells a stand-in: that the code was scanned, or that sending is to fail */
const tell = (which, what) => writeFileSync(join(scratch, `fake-${which}`, what), "");
const untell = (which, what) => rmSync(join(scratch, `fake-${which}`, what), { force: true });

before(async () => {
  for (const [username, name, role] of [
    ["lillian", "Lillian Tern", "admin"],
    ["zan", "Zan Huang", "admin"],
    ["mira", "Mira Okafor", "member"],
  ]) {
    const id = users.create({ username, name, role, shell: "core", passwordHash: await auth.hashPassword(`${username}-password`) });
    const token = auth.createSession(id);
    people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  }
  users.setMain(people.lillian.id);
  users.setPermissions(people.mira.id, ["write", "edit", "moderate", "members"]);

  // signal-cli is a program on the PATH: here, one that runs the stand-in
  const cli = join(scratch, "signal-cli");
  writeFileSync(cli, `#!/bin/sh\nexec "${process.execPath}" "${join(HERE, "fake-signal-cli.mjs")}" "$@"\n`);
  chmodSync(cli, 0o755);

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
      SIGNAL_CLI: cli,
      WHATSAPP_CLIENT: join(HERE, "fake-whatsapp.mjs"),
      // secrets of the forum's own, to see that the program it runs is not handed them
      NUMBERS_KEY: "a key for these tests and for nothing else, long enough",
      TWILIO_AUTH_TOKEN: "not for signal-cli to know",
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
    child.removeAllListeners("exit");
    const gone = new Promise((done) => child.once("exit", done));
    child.kill();
    await gone;
  }
  rmSync(scratch, { recursive: true, force: true });
});

/* ---------------------------------------------------------------- helpers */

const get = (path, who) => fetch(base + path, { redirect: "manual", headers: who ? { Cookie: people[who].cookie } : {} });

/** posts a form as a browser would; `fields` may be pairs, for a name that comes more than once */
function post(path, who, fields = {}) {
  const body = new URLSearchParams(fields);
  if (who) body.set("_csrf", people[who].csrf);
  return fetch(base + path, { method: "POST", redirect: "manual", headers: { Origin: base, ...(who ? { Cookie: people[who].cookie } : {}) }, body });
}

function sentTo(response) {
  assert.ok(response.status >= 300 && response.status < 400, `expected a redirect, got ${response.status}`);
  return response.headers.get("location");
}

const read = async (path, who = "lillian") => (await get(path, who)).text();

/** sends a file up as the page's script does: the file is the body, its name and the token in headers */
function upload(who, bytes, name, type = "application/octet-stream", { csrf = true } = {}) {
  return fetch(base + "/stream/files", {
    method: "POST",
    redirect: "manual",
    headers: {
      Origin: base,
      Accept: "application/json",
      "Content-Type": type,
      "X-File-Name": encodeURIComponent(name),
      ...(who ? { Cookie: people[who].cookie } : {}),
      ...(who && csrf ? { "X-CSRF-Token": people[who].csrf } : {}),
    },
    body: bytes,
  });
}

async function uploaded(bytes, name, type) {
  const response = await upload("lillian", bytes, name, type);
  assert.equal(response.status, 201);
  return (await response.json()).id;
}

/** waits until `test` says so, asking every few moments */
async function until(test, what) {
  for (let i = 0; i < 400; i++) {
    const found = await test();
    if (found) return found;
    await new Promise((resume) => setTimeout(resume, 20));
  }
  assert.fail(`${what} did not come about`);
}

/** waits until nothing that was sent is still on its way, and gives back how each went */
const settled = () =>
  until(async () => {
    const { deliveries } = await (await get("/stream/state", "lillian")).json();
    return deliveries.every((each) => each.state !== "waiting") && deliveries;
  }, "the sending");

/** the chats on the list, by name: { id, platform } */
const chatsByName = () => Object.fromEntries(relay.chats.all().map((chat) => [chat.name, chat]));

/** every file under the outbox */
const inOutbox = () =>
  existsSync(join(scratch, "outbox"))
    ? readdirSync(join(scratch, "outbox"), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name)
    : [];

/** the smallest PNG there is: one transparent dot */
const DOT = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const PDF = Buffer.from("%PDF-1.4\n% a file that is not a picture\n");

/* ------------------------------------------------------------ whose it is */

test("the stream is read by every member, and writing it and sending to the chats is the main admin's: to another admin or a sub-admin that is not there", async () => {
  for (const who of ["zan", "mira"]) {
    // the page is theirs to read, with nothing on it to write in, to send by, or that leads to the chats
    const page = await get("/stream", who);
    assert.equal(page.status, 200, `/stream for ${who}`);
    const said = await page.text();
    assert.match(said, /<h1 class="page-title">Stream<\/h1>/);
    assert.match(said, /Nothing has been written here yet\./);
    assert.doesNotMatch(said, /data-send|name="to"|href="\/stream\/chats"|relay\.js|action="\/stream"|data-forget/);
    for (const path of ["/stream/chats", "/stream/state", "/send", "/send/chats"]) assert.equal((await get(path, who)).status, 404, `${path} for ${who}`);
    assert.equal((await post("/stream", who, { body: "As someone else" })).status, 404);
    assert.equal((await post("/stream/chats", who, { platform: "signal", address: "x" })).status, 404);
    assert.equal((await post("/stream/accounts/signal/link", who)).status, 404);
    assert.equal((await post("/stream/accounts/whatsapp/unlink", who)).status, 404);
    assert.equal((await post("/stream/deliveries/1/again", who)).status, 404);
    assert.equal((await post("/stream/thoughts/1/forget", who)).status, 404);
    assert.equal((await upload(who, DOT, "dot.png", "image/png")).status, 404);
    assert.match(await read("/", who), /<a href="\/stream"\s*>Stream<\/a>/);
  }
  assert.match(await read("/"), /href="\/stream"/);
  // behind it all, still, is the picture: the court of Gayumars, which stays where it is as the page is read
  assert.match(await read("/stream", "mira"), /<img class="stream__court" src="\/static\/gayumars\.webp\?v=\w+" alt="" width="1000" height="1449" aria-hidden="true" \/>/);
  const picture = await fetch(`${base}/static/gayumars.webp`);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get("content-type"), "image/webp");
  // it is read by those who are signed in, and nobody else
  assert.match(sentTo(await get("/stream")), /^\/login/);
  assert.equal(thoughts.count(), 0);
  // nothing was begun by any of that
  assert.deepEqual(asked("signal"), []);
  assert.deepEqual(asked("whatsapp"), []);
  assert.deepEqual(inOutbox(), []);
});

test("until an account is linked there is nothing to send to: what is written is kept in the stream, and the page says where the chats are", async () => {
  const page = await read("/stream");
  assert.match(page, /<form class="form send" method="post" action="\/stream" data-send data-most="\d+" data-kept>/);
  assert.match(page, /<button class="button" type="submit">Keep<\/button>/);
  assert.match(page, /It is kept in the stream below, where every member reads it\./);
  assert.match(page, /<a href="\/stream\/chats">The chats and their accounts<\/a>/);
  assert.doesNotMatch(page, /name="to"|Send to/);
  assert.match(page, /Nothing has been written yet\./);
  // nothing written is nothing kept
  const refused = await post("/stream", "lillian", { body: "  " });
  assert.equal(refused.status, 422);
  assert.match(await refused.text(), /There is nothing to send/);
  // a file is not kept here, only its name, so with no chat for it to go to it is not taken
  const file = await uploaded(DOT, "for no chat.png", "image/png");
  const none = await post("/stream", "lillian", [["body", "With a picture"], ["file", file]]);
  assert.equal(none.status, 422);
  assert.match(await none.text(), /Files go to a chat and are not kept here/);
  assert.equal(thoughts.count(), 0);
  db.prepare("UPDATE dispatch_files SET created_at = ? WHERE id = ?").run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), file);
  assert.equal(relay.files.sweep(), 1);
  assert.deepEqual(inOutbox(), []);
  // what is written is kept, as it was typed, and is there for every member; nothing is sent anywhere
  assert.equal(sentTo(await post("/stream", "lillian", { body: " Into the air,\n\nand <kept> there. " })), "/stream#sent");
  const [kept] = thoughts.page().thoughts;
  assert.deepEqual([kept.body, kept.sent_to, kept.files, kept.dispatch_id, kept.origin, kept.sending], ["Into the air,\n\nand <kept> there.", [], [], null, null, null]);
  for (const who of ["lillian", "zan", "mira"])
    assert.match(await read("/stream", who), /<p class="sent__body" data-typed>Into the air,\n\nand &lt;kept&gt; there\.<\/p>/, who);
  assert.deepEqual([...signalSends(), ...whatsappSends()], []);
  // and is forgotten by her, as anything in the stream is
  assert.equal((await post(`/stream/thoughts/${kept.id}/forget`, "zan")).status, 404);
  assert.equal(sentTo(await post(`/stream/thoughts/${kept.id}/forget`, "lillian")), "/stream#sent");
  assert.equal(thoughts.count(), 0);

  const chats = await read("/stream/chats");
  assert.match(chats, /<section class="account" id="signal">[\s\S]*Not linked[\s\S]*<section class="account" id="whatsapp">[\s\S]*Not linked/);
  assert.doesNotMatch(chats, /class="qr"/);
  // WhatsApp is not connected to at all for an account that is not linked
  assert.deepEqual(asked("whatsapp"), []);
});

/* ---------------------------------------------------------------- linking */

test("Signal is linked by a code the telephone scans, and after that its groups can be made chats", async () => {
  assert.equal(sentTo(await post("/stream/accounts/signal/link", "lillian")), "/stream/chats#signal");
  const showing = await read("/stream/chats");
  assert.match(showing, /Signal, Settings, Linked devices, Link new device/);
  assert.match(showing, /<svg class="qr"[^>]*>[\s\S]*<path d="M/);
  // the page watches for the change
  assert.match(showing, /data-accounts="\w+" data-watch/);
  const stamp = showing.match(/data-accounts="(\w+)"/)[1];
  assert.equal((await (await get("/stream/state", "lillian")).json()).stamp, stamp);

  tell("signal", "scan");
  const linked = await until(async () => {
    const page = await read("/stream/chats");
    return /<section class="account" id="signal">[\s\S]*?Linked<\/span> to the account ending •••• 0142/.test(page) && page;
  }, "the link");
  assert.notEqual((await (await get("/stream/state", "lillian")).json()).stamp, stamp);
  // the account's number is not on the page beyond its end
  assert.doesNotMatch(linked, /4155550142/);

  // its groups are offered: the ones it is in
  assert.match(linked, /<option value="SEFSRU0tQ0hJQy1ncm91cC1pZA==">HAREM CHIC<\/option>/);
  assert.match(linked, /<option value="[^"]+">Family<\/option>/);
  assert.doesNotMatch(linked, /A group she left/);

  // one that is not the account's cannot be added, nor one on a service there is not
  assert.equal((await post("/stream/chats", "lillian", { platform: "signal", address: "bm90LWhlcnM=" })).status, 422);
  assert.equal((await post("/stream/chats", "lillian", { platform: "telegram", address: "x" })).status, 400);
  assert.equal(sentTo(await post("/stream/chats", "lillian", { platform: "signal", address: "SEFSRU0tQ0hJQy1ncm91cC1pZA==" })), "/stream/chats?done=added");
  // twice is once
  await post("/stream/chats", "lillian", { platform: "signal", address: "SEFSRU0tQ0hJQy1ncm91cC1pZA==" });
  assert.deepEqual(
    relay.chats.all().map((chat) => [chat.platform, chat.name]),
    [["signal", "HAREM CHIC"]]
  );
  // on the list, it is no longer offered
  const after = await read("/stream/chats");
  assert.match(after, /<td><strong>HAREM CHIC<\/strong><\/td>\s*<td>Signal/);
  assert.doesNotMatch(after, /<option[^>]*>HAREM CHIC/);
});

test("signal-cli is handed none of the forum's secrets, and what it fetches of the account's messages is not read", async () => {
  await until(() => asked("signal").some((each) => each.command === "receive"), "the first fetch");
  const all = asked("signal");
  assert.ok(all.length > 0);
  for (const each of all) {
    assert.ok(!each.env.includes("NUMBERS_KEY") && !each.env.includes("TWILIO_AUTH_TOKEN"), "it was handed a secret");
    assert.ok(each.env.includes("PATH"));
  }
  const fetched = all.filter((each) => each.command === "receive");
  for (const each of fetched) {
    // what it prints goes nowhere, and it is told to leave what is attached where it is
    assert.equal(each.read, false);
    for (const flag of ["--ignore-attachments", "--ignore-stories"]) assert.ok(each.rest.includes(flag));
  }
  // what it is asked a question for, it is read
  assert.ok(all.filter((each) => each.command === "listGroups").every((each) => each.read && each.json));
});

test("WhatsApp is linked the same way, without asking for what came before or showing the account online", async () => {
  assert.equal(sentTo(await post("/stream/accounts/whatsapp/link", "lillian")), "/stream/chats#whatsapp");
  const showing = await read("/stream/chats");
  assert.match(showing, /WhatsApp, Settings, Linked devices, Link a device/);
  assert.match(showing, /<section class="account" id="whatsapp">[\s\S]*<svg class="qr"/);

  tell("whatsapp", "scan");
  const linked = await until(async () => {
    const page = await read("/stream/chats");
    return /<section class="account" id="whatsapp">[\s\S]*?Linked<\/span> to the account ending •••• 0177\./.test(page) && page;
  }, "the link");
  assert.doesNotMatch(linked, /4155550177/);

  // every connection made was made quietly
  const connections = asked("whatsapp").filter((each) => each.did === "connect");
  assert.ok(connections.length >= 2);
  for (const each of connections) {
    assert.equal(each.online, false);
    assert.equal(each.history, false);
    assert.equal(each.syncs, false);
    assert.equal(each.logs, "silent");
  }

  // its groups, less what is not one
  assert.match(linked, /<option value="120363000000000001@g\.us">EVOANTHRO SUPPORT GROUP<\/option>/);
  assert.doesNotMatch(linked, /A community/);
  assert.equal(
    sentTo(await post("/stream/chats", "lillian", { platform: "whatsapp", address: "120363000000000001@g.us" })),
    "/stream/chats?done=added"
  );
  assert.deepEqual(
    relay.chats.all().map((chat) => [chat.platform, chat.name]),
    [
      ["signal", "HAREM CHIC"],
      ["whatsapp", "EVOANTHRO SUPPORT GROUP"],
    ]
  );
});

/* ---------------------------------------------------------------- sending */

test("what is written goes to every chat unless one is unticked", async () => {
  const { "HAREM CHIC": signal, "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  const page = await read("/stream");
  // every chat is ticked to begin with
  assert.match(page, new RegExp(`name="to"\\s+value="${signal.id}"\\s+checked`));
  assert.match(page, new RegExp(`name="to"\\s+value="${whatsapp.id}"\\s+checked`));
  assert.match(page, /Nothing has been written yet\./);
  assert.match(page, /<button class="button" type="submit">Send<\/button>/);
  assert.doesNotMatch(page, /data-kept/);

  const thought = "Anisogamy is not a metaphor.\n\n“It's” typed as it's typed — and -m is not a flag.";
  const both = new URLSearchParams([["body", thought], ["to", signal.id], ["to", whatsapp.id], ["_csrf", people.lillian.csrf]]);
  const response = await fetch(`${base}/stream`, { method: "POST", redirect: "manual", headers: { Origin: base, Cookie: people.lillian.cookie }, body: both });
  assert.match(sentTo(response), /^\/stream\?sent=\d+$/);
  assert.deepEqual((await settled()).map((each) => each.state), ["sent", "sent"]);

  // Signal was given the words by its input, not among its arguments, and the group they were for
  const [toSignal] = signalSends();
  assert.equal(toSignal.message, thought);
  assert.equal(toSignal.group, "SEFSRU0tQ0hJQy1ncm91cC1pZA==");
  assert.equal(toSignal.account, "+14155550142");
  assert.ok(!toSignal.rest.join(" ").includes("Anisogamy"));
  assert.deepEqual(toSignal.attachments, []);
  // and WhatsApp the same words, as a message of words
  const [toWhatsapp] = whatsappSends();
  assert.deepEqual([toWhatsapp.jid, toWhatsapp.as, toWhatsapp.text], ["120363000000000001@g.us", "text", thought]);

  // the page it comes back to says, above the box for the next thing, how this one went
  const back = await read(sentTo(response));
  assert.match(back, /class="notice notice--ok send__just"[\s\S]*?HAREM CHIC[\s\S]*?Sent[\s\S]*?EVOANTHRO SUPPORT GROUP[\s\S]*?Sent[\s\S]*?<textarea/);
  // and so does the list of what was sent, with the words as they were typed
  const sent = await read("/stream");
  assert.doesNotMatch(sent, /stream__just/);
  assert.match(sent, /data-state="sent">\s*<span class="sent__chat">HAREM CHIC<\/span>/);
  assert.match(sent, /data-state="sent">\s*<span class="sent__chat">EVOANTHRO SUPPORT GROUP<\/span>/);
  assert.match(sent, /<p class="sent__body" data-typed>Anisogamy is not a metaphor\./);
  // it is kept in the stream of thought: its words, and the chats it was for by name
  assert.match(sent, /<h2 class="section-title" id="sent">Stream of thought<\/h2>/);
  const [written] = thoughts.page().thoughts;
  assert.deepEqual(
    [written.body, written.user_id, written.files, written.sent_to],
    [thought, people.lillian.id, [], [{ name: "HAREM CHIC", platform: "signal" }, { name: "EVOANTHRO SUPPORT GROUP", platform: "whatsapp" }]]
  );
  assert.equal(thoughts.count(), 1);

  // one unticked: it goes to the other alone
  assert.match(sentTo(await post("/stream", "lillian", { body: "For the one chat only.", to: whatsapp.id })), /^\/stream\?sent=\d+$/);
  await settled();
  assert.equal(signalSends().length, 1);
  assert.equal(whatsappSends().at(-1).text, "For the one chat only.");

  // with nothing to send, nothing goes
  const nothing = await post("/stream", "lillian", { body: "   ", to: signal.id });
  assert.equal(nothing.status, 422);
  assert.match(await nothing.text(), /There is nothing to send/);
  // with every chat unticked it is written only to be kept: it is in the stream, and goes nowhere
  assert.match(page, /With none ticked it is only kept here\./);
  const sends = [signalSends().length, whatsappSends().length];
  assert.equal(sentTo(await post("/stream", "lillian", { body: "For the stream alone." })), "/stream#sent");
  const [alone] = thoughts.page().thoughts;
  assert.deepEqual([alone.body, alone.sent_to, alone.dispatch_id], ["For the stream alone.", [], null]);
  assert.deepEqual([signalSends().length, whatsappSends().length], sends);
  const shown = entry(await read("/stream"), "For the stream alone.");
  assert.doesNotMatch(shown, /sent__to|data-delivery|Send it again/);
  assert.match(shown, /data-forget/);
  // a file has to have a chat to go to, and what was written with it is still in the box
  const picture = await uploaded(DOT, "nowhere to go.png", "image/png");
  const nowhere = await post("/stream", "lillian", [["body", "Kept in the box."], ["file", picture]]);
  assert.equal(nowhere.status, 422);
  const kept = await nowhere.text();
  assert.match(kept, /Files go to a chat and are not kept here: choose a chat for them, or take them off\./);
  assert.match(kept, /<textarea[^>]*>\s*Kept in the box\.<\/textarea/);
  assert.match(kept, /<input type="hidden" name="file" value="\d+" \/>\s*<span class="send__name">nowhere to go\.png<\/span>/);
  db.prepare("UPDATE dispatch_files SET created_at = ? WHERE id = ?").run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), picture);
  assert.equal(relay.files.sweep(), 1);
  // a chat that is not on the list is not one: what was meant for it is not kept instead, since it was meant to go
  const gone = await post("/stream", "lillian", { body: "To a chat there is not.", to: "999" });
  assert.equal(gone.status, 422);
  assert.match(await gone.text(), /That chat is not on the list any longer/);
  assert.equal(signalSends().length, 1);
  assert.equal(whatsappSends().length, 2);
  // and nothing that was refused is in the stream
  assert.deepEqual(thoughts.page().thoughts.map((each) => each.body), ["For the stream alone.", "For the one chat only.", thought]);
});

test("pictures and files go with it, under their own names, and are deleted here once they have gone", async () => {
  const { "HAREM CHIC": signal, "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  const to = [["to", signal.id], ["to", whatsapp.id]];
  const send = (fields) =>
    fetch(`${base}/stream`, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Cookie: people.lillian.cookie },
      body: new URLSearchParams([...fields, ...to, ["_csrf", people.lillian.csrf]]),
    });

  // a file is the main admin's page's to send up, and has something in it
  assert.equal((await upload("lillian", DOT, "dot.png", "image/png", { csrf: false })).status, 403);
  assert.equal((await upload("lillian", Buffer.alloc(0), "empty.png", "image/png")).status, 422);
  assert.deepEqual(inOutbox(), []);

  // one picture: it carries the words
  const shot = await uploaded(DOT, "Screenshot 2026-11-23 09.15.02.png", "image/png");
  assert.deepEqual(inOutbox(), ["Screenshot 2026-11-23 09.15.02.png"]);
  assert.match(sentTo(await send([["body", "From the margin of page 40."], ["file", shot]])), /^\/stream\?sent=\d+$/);
  await settled();
  const toSignal = signalSends().at(-1);
  assert.equal(toSignal.message, "From the margin of page 40.");
  assert.deepEqual(toSignal.attachments, [{ name: "Screenshot 2026-11-23 09.15.02.png", bytes: DOT.length, head: "89504e470d0a1a0a" }]);
  const toWhatsapp = whatsappSends().at(-1);
  assert.deepEqual(
    [toWhatsapp.as, toWhatsapp.caption, toWhatsapp.mimetype, toWhatsapp.file.bytes],
    ["image", "From the margin of page 40.", "image/png", DOT.length]
  );
  // gone everywhere it was to go, it is no longer kept here
  assert.deepEqual(inOutbox(), []);
  assert.ok(relay.files.byId(shot).removed_at);
  assert.match(await read("/stream"), /1 file: Screenshot 2026-11-23 09\.15\.02\.png/);

  // several, with no words: Signal takes them together, WhatsApp one by one; what is not a picture goes as a file, by name
  const before = whatsappSends().length;
  const picture = await uploaded(DOT, "a photo.jpg", "image/jpeg");
  // a name cannot reach out of its folder, whatever it is
  const paper = await uploaded(PDF, "../../../etc/the paper.pdf", "application/pdf");
  assert.deepEqual(inOutbox().sort(), ["a photo.jpg", "the paper.pdf"]);
  assert.match(sentTo(await send([["file", picture], ["file", paper]])), /^\/stream\?sent=\d+$/);
  await settled();
  assert.equal(signalSends().at(-1).message, null);
  assert.deepEqual(
    signalSends().at(-1).attachments.map((each) => each.name),
    ["a photo.jpg", "the paper.pdf"]
  );
  assert.deepEqual(
    whatsappSends().slice(before).map((each) => [each.as, each.fileName, each.mimetype, each.caption]),
    [
      ["image", null, "image/jpeg", null],
      ["document", "the paper.pdf", "application/pdf", null],
    ]
  );
  assert.deepEqual(inOutbox(), []);

  // a file that has been sent is not sent again by naming it; nor one that never was
  const again = await send([["file", shot], ["file", "424242"]]);
  assert.equal(again.status, 422);
  assert.match(await again.text(), /There is nothing to send/);
});

test("what did not go says so, without a number in it, and can be sent again", async () => {
  const { "HAREM CHIC": signal, "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  tell("signal", "fail-send");
  tell("whatsapp", "fail-send");
  const file = await uploaded(DOT, "kept for the second try.png", "image/png");
  const body = new URLSearchParams([["body", "Second time lucky."], ["file", file], ["to", signal.id], ["to", whatsapp.id], ["_csrf", people.lillian.csrf]]);
  await fetch(`${base}/stream`, { method: "POST", redirect: "manual", headers: { Origin: base, Cookie: people.lillian.cookie }, body });
  const went = (await settled()).slice(-2);
  assert.deepEqual(went.map((each) => each.state), ["failed", "failed"]);
  assert.match(went[0].detail, /^Failed to send message to …: Rate limit exceeded$/);
  assert.match(went[1].detail, /^rate-overlimit for …$/);

  const page = await read("/stream");
  assert.match(page, /data-state="failed">[\s\S]*?Did not go[\s\S]*?Rate limit exceeded/);
  assert.doesNotMatch(page, /4155550142|4155550177/);
  // its file is kept for the second try
  assert.deepEqual(inOutbox(), ["kept for the second try.png"]);

  // what has gone, or is not there, is not sent again
  assert.equal((await post(`/stream/deliveries/${went[0].id - 1}/again`, "lillian")).status, 409);
  assert.equal((await post("/stream/deliveries/424242/again", "lillian")).status, 409);

  untell("signal", "fail-send");
  const sends = signalSends().length;
  assert.equal(sentTo(await post(`/stream/deliveries/${went[0].id}/again`, "lillian")), "/stream#sent");
  assert.deepEqual((await settled()).slice(-2).map((each) => each.state), ["sent", "failed"]);
  assert.equal(signalSends().length, sends + 1);
  assert.equal(signalSends().at(-1).attachments[0].name, "kept for the second try.png");
  // one of the two chats is still owed it, so the file is still kept
  assert.deepEqual(inOutbox(), ["kept for the second try.png"]);

  untell("whatsapp", "fail-send");
  await post(`/stream/deliveries/${went[1].id}/again`, "lillian");
  assert.deepEqual((await settled()).slice(-2).map((each) => each.state), ["sent", "sent"]);
  assert.deepEqual(inOutbox(), []);
});

test("what was sent can be forgotten here, and a file sent up and never sent is not kept for long", async () => {
  const all = thoughts.count();
  const one = thoughts.page().thoughts.find((each) => each.body === "For the one chat only.");
  assert.ok(relay.dispatches.byId(one.sending.id));
  assert.equal(sentTo(await post(`/stream/thoughts/${one.id}/forget`, "lillian")), "/stream#sent");
  assert.doesNotMatch(await read("/stream"), /For the one chat only\./);
  // it is out of the stream, and so is what was remembered of how it went; nothing else is
  assert.equal(thoughts.byId(one.id), null);
  assert.equal(relay.dispatches.byId(one.sending.id), null);
  assert.equal(thoughts.count(), all - 1);
  assert.equal((await post(`/stream/thoughts/${one.id}/forget`, "lillian")).status, 404);
  // a thought is forgotten by its own number alone: a page left open from before, which asked by another, takes nothing
  const other = thoughts.page().thoughts[0];
  assert.equal((await post(`/stream/${other.id}/forget`, "lillian")).status, 404);
  assert.equal((await post(`/stream/${other.sending.id}/forget`, "lillian")).status, 404);
  assert.equal(thoughts.count(), all - 1);

  // sent up and then thought better of
  const stray = await uploaded(DOT, "thought better of.png", "image/png");
  assert.equal(relay.files.sweep(), 0);
  assert.deepEqual(inOutbox(), ["thought better of.png"]);
  db.prepare("UPDATE dispatch_files SET created_at = ? WHERE id = ?").run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), stray);
  assert.equal(relay.files.sweep(), 1);
  assert.deepEqual(inOutbox(), []);
  assert.equal(relay.files.byId(stray), null);
});

test("a file too large to send is refused, and nothing of it is left", async () => {
  const { config } = await import("../src/config.mjs");
  const response = await upload("lillian", Buffer.alloc(config.maxSendBytes + 1, 1), "too much.bin");
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /A file can be up to 50 MB/);
  assert.deepEqual(inOutbox(), []);
});

/* -------------------------------------------------------------- unlinking */

test("unlinked, an account's keys are deleted here, and its chats cannot be sent to until it is linked again", async () => {
  assert.ok(existsSync(join(scratch, "signal", "account.json")));
  assert.equal(sentTo(await post("/stream/accounts/signal/unlink", "lillian")), "/stream/chats?done=unlinked");
  assert.ok(!existsSync(join(scratch, "signal")));
  const chats = await read("/stream/chats");
  assert.match(chats, /<td>Signal <span class="tag tag--quiet">Not linked<\/span><\/td>/);

  // the chat stays on the list, unticked and not to be ticked
  const { "HAREM CHIC": signal, "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  const page = await read("/stream");
  assert.match(page, new RegExp(`name="to"\\s+value="${signal.id}"\\s+disabled`));
  assert.match(page, /its account is not linked just now/);
  // sent to all the same, it does not go, and says why; the other chat gets it
  const sends = signalSends().length;
  const body = new URLSearchParams([["body", "To both, though one is gone."], ["to", signal.id], ["to", whatsapp.id], ["_csrf", people.lillian.csrf]]);
  await fetch(`${base}/stream`, { method: "POST", redirect: "manual", headers: { Origin: base, Cookie: people.lillian.cookie }, body });
  const went = (await settled()).slice(-2);
  assert.deepEqual(went.map((each) => [each.state, each.detail]), [["failed", "Signal is not linked."], ["sent", null]]);
  assert.equal(signalSends().length, sends);

  // WhatsApp is told the device is gone, and what was kept of the account is deleted
  assert.equal(sentTo(await post("/stream/accounts/whatsapp/unlink", "lillian")), "/stream/chats?done=unlinked");
  assert.ok(asked("whatsapp").some((each) => each.did === "logout"));
  assert.ok(!existsSync(join(scratch, "whatsapp")));

  // taken off the list, a chat is gone from the page that sends
  assert.equal(sentTo(await post(`/stream/chats/${signal.id}/remove`, "lillian")), "/stream/chats?done=removed");
  assert.doesNotMatch(await read("/stream"), new RegExp(`name="to"\\s+value="${signal.id}"`));
  // what was sent to it still says where it went
  assert.match(await read("/stream"), /<span class="sent__chat">HAREM CHIC<\/span>/);
});

test("WhatsApp can be linked by a code to type instead, and is not taken to be linked until it is", async () => {
  const wrong = await post("/stream/accounts/whatsapp/link", "lillian", { phone: "not a number" });
  assert.equal(wrong.status, 422);
  assert.match(await wrong.text(), /not a telephone number/);

  assert.equal(sentTo(await post("/stream/accounts/whatsapp/link", "lillian", { phone: "+1 (415) 555-0177" })), "/stream/chats#whatsapp");
  const showing = await read("/stream/chats");
  assert.match(showing, /Link with phone\s+number instead/);
  assert.match(showing, /<p class="account__code" data-typed>ABCD-2345<\/p>/);
  assert.doesNotMatch(showing, /class="qr"/);
  assert.deepEqual(asked("whatsapp").findLast((each) => each.did === "pairing code"), { did: "pairing code", phone: "14155550177" });
  // who the account is to be is written down by then, but it is not linked
  assert.doesNotMatch(showing, /<section class="account" id="whatsapp">[\s\S]*?Linked<\/span>/);
  const { "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  assert.match(await read("/stream"), new RegExp(`name="to"\\s+value="${whatsapp.id}"\\s+disabled`));

  tell("whatsapp", "scan");
  await until(async () => /id="whatsapp">[\s\S]*?Linked<\/span> to the account ending •••• 0177/.test(await read("/stream/chats")), "the link");
  // linked again, the chat that was there can be sent to again
  assert.match(await read("/stream"), new RegExp(`name="to"\\s+value="${whatsapp.id}"\\s+checked`));
});

test("what was on its way when the forum stopped did not go, and is not sent again unasked", async () => {
  const { "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  const at = new Date().toISOString();
  const id = Number(db.prepare("INSERT INTO dispatches (user_id, body, created_at) VALUES (?, 'Cut short.', ?)").run(people.lillian.id, at).lastInsertRowid);
  db.prepare("INSERT INTO deliveries (dispatch_id, chat_id, chat_name, platform, updated_at) VALUES (?, ?, ?, 'whatsapp', ?)").run(id, whatsapp.id, whatsapp.name, at);
  const sends = whatsappSends().length;

  // a forum starting on the same database, as after a restart
  const port = await freePort();
  const second = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: scratch, PUBLIC_URL: "", LATEX: "off", PACE: "off", SIGNAL_CLI: "/nowhere/signal-cli", WHATSAPP_CLIENT: "a-package-that-is-not-installed" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((ready, fail) => {
      second.once("error", fail);
      second.once("exit", (code) => fail(new Error(`the second server stopped early (${code})`)));
      second.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
    });
    const [delivery] = relay.deliveries.of(id);
    assert.deepEqual([delivery.state, delivery.detail], ["failed", "The forum was restarted before it went."]);
    assert.equal(whatsappSends().length, sends);

    // and a forum without the programs says so, and offers nothing it cannot do
    const page = await (await fetch(`http://127.0.0.1:${port}/stream/chats`, { headers: { Cookie: people.lillian.cookie } })).text();
    assert.match(page, /signal-cli is not installed on the server/);
    assert.match(page, /The WhatsApp client is not installed on the server/);
    assert.doesNotMatch(page, /Link by scanning a code/);
  } finally {
    second.removeAllListeners("exit");
    const gone = new Promise((done) => second.once("exit", done));
    second.kill();
    await gone;
  }
});

test("a code to scan is drawn in black on white, whatever it says", async () => {
  const { qrSvg } = await import("../src/qr.mjs");
  const drawn = qrSvg("sgnl://linkdevice?uuid=abc&pub_key=<def>", 'The code for "Signal" & more');
  assert.match(drawn, /^<svg class="qr"[^>]*viewBox="0 0 (\d+) \1"/);
  assert.match(drawn, /<rect width="\d+" height="\d+" fill="#fff"\/><path d="(M\d+ \d+h1v1h-1z)+" fill="#000"\/><\/svg>$/);
  // nothing of what it says is written in it as text
  assert.doesNotMatch(drawn, /sgnl|<def>/);
  assert.notEqual(qrSvg("one"), qrSvg("two"));
});

/* ------------------------------------------------------ the stream kept */

/** the entry of the stream, on a page, that has these words in it */
function entry(page, words) {
  return page.split('<li class="sent__one"').slice(1).find((part) => part.includes(words));
}

test("everything sent stays in the stream of thought, after how it went is no longer remembered", async () => {
  const { config } = await import("../src/config.mjs");
  const { "EVOANTHRO SUPPORT GROUP": whatsapp } = chatsByName();
  const before = thoughts.page().thoughts;
  assert.ok(before.length >= 4 && before.length < SHOWN);
  assert.ok(before.some((each) => each.sending));

  // as many things sent since as are remembered, and one more
  const at = new Date().toISOString();
  for (let i = 1; i < config.sendsKept; i++) {
    const id = Number(db.prepare("INSERT INTO dispatches (user_id, body, created_at) VALUES (?, ?, ?)").run(people.lillian.id, `Sent since, ${i}.`, at).lastInsertRowid);
    db.prepare("INSERT INTO deliveries (dispatch_id, chat_id, chat_name, platform, state, updated_at) VALUES (?, ?, ?, 'whatsapp', 'sent', ?)").run(id, whatsapp.id, whatsapp.name, at);
  }
  assert.match(sentTo(await post("/stream", "lillian", { body: "The latest of them.", to: whatsapp.id })), /^\/stream\?sent=\d+$/);
  await settled();
  // how the earlier ones went is forgotten, as it always was
  for (const each of before) if (each.dispatch_id) assert.equal(relay.dispatches.byId(each.dispatch_id), null);

  // but every one of them is still in the stream, under the latest, exactly as it was written
  const now = thoughts.page().thoughts;
  assert.deepEqual(now.map((each) => each.body), ["The latest of them.", ...before.map((each) => each.body)]);
  const page = await read("/stream");
  assert.ok(page.indexOf("The latest of them.") < page.indexOf("Anisogamy is not a metaphor."));
  // the latest says how it went, and can be sent again were it not to go
  assert.match(entry(page, "The latest of them."), /data-delivery="\d+" data-state="sent">\s*<span class="sent__chat">EVOANTHRO SUPPORT GROUP<\/span>/);
  // an earlier one says its words, the chats it was for and the names of its files, and offers nothing that can no longer be done
  const first = entry(page, "Anisogamy is not a metaphor.");
  assert.match(first, /<p class="sent__body" data-typed>Anisogamy is not a metaphor\.\n\n“It&#39;s” typed as it&#39;s typed — and -m is not a flag\.<\/p>/);
  assert.match(first, /<span class="sent__chat">HAREM CHIC<\/span>\s*<span class="sent__on">Signal<\/span>/);
  assert.match(first, /<span class="sent__chat">EVOANTHRO SUPPORT GROUP<\/span>\s*<span class="sent__on">WhatsApp<\/span>/);
  assert.doesNotMatch(first, /data-delivery|Send it again|Did not go|data-state/);
  assert.match(entry(page, "From the margin of page 40."), /1 file: Screenshot 2026-11-23 09\.15\.02\.png/);
  assert.match(page, /2 files: a photo\.jpg, the paper\.pdf/);
  // no file is kept for it: only the name
  assert.deepEqual(inOutbox(), []);

  // it is shown so many at a time, the newest first, with the way to the earlier ones under them
  assert.doesNotMatch(page, /class="sent__earlier"/);
  for (let i = 1; i <= SHOWN; i++) thoughts.keep({ userId: people.lillian.id, body: `Thought ${i} of a long day.`, chats: [whatsapp] });
  const latest = await read("/stream");
  assert.equal(latest.split('<li class="sent__one"').length - 1, SHOWN);
  assert.match(latest, new RegExp(`Thought ${SHOWN} of a long day\\.[\\s\\S]*Thought 1 of a long day\\.`));
  assert.doesNotMatch(latest, /Anisogamy/);
  const [, earlier] = latest.match(/<p class="sent__earlier"><a href="(\/stream\?before=\d+)#sent">Earlier<\/a><\/p>/);
  const rest = await read(earlier);
  assert.equal(rest.split('<li class="sent__one"').length - 1, now.length);
  assert.match(rest, /The latest of them\.[\s\S]*Anisogamy is not a metaphor\./);
  assert.doesNotMatch(rest, /of a long day|class="sent__earlier"/);
  // an address that asks for nothing that can be read gives the latest
  assert.match(await read("/stream?before=the-beginning"), new RegExp(`Thought ${SHOWN} of a long day\\.`));

  // one whose sending is no longer remembered can still be forgotten, and takes nothing else with it
  const all = thoughts.count();
  const old = now.find((each) => each.body === "From the margin of page 40.");
  assert.equal(sentTo(await post(`/stream/thoughts/${old.id}/forget`, "lillian")), "/stream#sent");
  assert.equal(thoughts.byId(old.id), null);
  assert.equal(thoughts.count(), all - 1);
  assert.doesNotMatch(await read(earlier), /From the margin of page 40\./);
  assert.match(await read(earlier), /Anisogamy is not a metaphor\./);

  // and one that is still on its way cannot, until it has gone or not
  const going = Number(db.prepare("INSERT INTO dispatches (user_id, body, created_at) VALUES (?, 'Still going.', ?)").run(people.lillian.id, at).lastInsertRowid);
  const delivery = Number(
    db.prepare("INSERT INTO deliveries (dispatch_id, chat_id, chat_name, platform, updated_at) VALUES (?, ?, ?, 'whatsapp', ?)").run(going, whatsapp.id, whatsapp.name, at).lastInsertRowid
  );
  const waiting = thoughts.keep({ userId: people.lillian.id, body: "Still going.", chats: [whatsapp], dispatchId: going });
  assert.match(entry(await read("/stream"), "Still going."), /data-state="waiting"[\s\S]*data-forget hidden/);
  assert.equal((await post(`/stream/thoughts/${waiting}/forget`, "lillian")).status, 409);
  assert.ok(thoughts.byId(waiting) && relay.dispatches.byId(going));
  db.prepare("UPDATE deliveries SET state = 'failed', detail = 'It did not go.' WHERE id = ?").run(delivery);
  assert.match(entry(await read("/stream"), "Still going."), /data-state="failed"[\s\S]*Did not go[\s\S]*Send it again/);
  assert.equal(sentTo(await post(`/stream/thoughts/${waiting}/forget`, "lillian")), "/stream#sent");
  assert.equal(thoughts.byId(waiting), null);
  assert.equal(relay.dispatches.byId(going), null);
});

/* -------------------------------------------------------------- answering */

test("any member says something under a thought, and takes back what they said; the keeper of the stream may take any of it", async () => {
  const thought = thoughts.keep({ userId: people.lillian.id, body: "A thought to be answered." });
  const under = async (who) => entry(await read("/stream", who), "A thought to be answered.");
  // under every thought there is the way to answer it, for whoever reads it
  for (const who of ["lillian", "zan", "mira"])
    assert.match(await under(who), new RegExp(`<details class="fold replies__add">\\s*<summary>Reply</summary>\\s*<form class="form replies__form" method="post" action="/stream/thoughts/${thought}/replies">`), who);
  assert.doesNotMatch(await under("mira"), /class="replies"/);

  // what is said is kept as it was typed, under the thought, the oldest first, with who said it
  const said = sentTo(await post(`/stream/thoughts/${thought}/replies`, "mira", { body: "  Is it <so>?\n\nI had thought otherwise. " }));
  const [first] = replies.of(thought);
  assert.equal(said, `/stream#reply-${first.id}`);
  assert.deepEqual([first.body, first.user_id, first.author], ["Is it <so>?\n\nI had thought otherwise.", people.mira.id, "Mira Okafor"]);
  sentTo(await post(`/stream/thoughts/${thought}/replies`, "zan", { body: "It is." }));
  const second = replies.of(thought)[1];
  const shown = await under("zan");
  assert.match(shown, new RegExp(`<li class="replies__one" id="reply-${first.id}">[\\s\\S]*<a href="/m/mira">Mira Okafor</a>[\\s\\S]*<p class="replies__body" data-typed>Is it &lt;so&gt;\\?\\n\\nI had thought otherwise\\.</p>[\\s\\S]*<li class="replies__one" id="reply-${second.id}">[\\s\\S]*It is\\.`));
  // nothing said is nothing kept, nor is too much, nor what is said under a thought there is not
  assert.equal((await post(`/stream/thoughts/${thought}/replies`, "mira", { body: " \n " })).status, 422);
  assert.equal((await post(`/stream/thoughts/${thought}/replies`, "mira", { body: "x".repeat(4001) })).status, 422);
  assert.equal((await post("/stream/thoughts/999999/replies", "mira", { body: "To nothing." })).status, 404);
  assert.ok((await post(`/stream/thoughts/${thought}/replies`, null, { body: "From outside." })).status >= 300);
  assert.equal(replies.of(thought).length, 2);
  // it goes to no chat: it is said here
  const sends = [signalSends().length, whatsappSends().length];

  // a reply is taken away by whoever wrote it, or by the keeper of the stream, and by nobody else: an admin has no more say than a member
  const offered = async (who) => [...(await under(who)).matchAll(/action="\/stream\/replies\/(\d+)\/remove"/g)].map((found) => Number(found[1]));
  assert.deepEqual(await offered("zan"), [second.id], "an admin is offered the taking away of his own alone");
  assert.deepEqual(await offered("mira"), [first.id]);
  assert.deepEqual(await offered("lillian"), [first.id, second.id]);
  assert.equal((await post(`/stream/replies/${first.id}/remove`, "zan")).status, 403);
  assert.equal((await post(`/stream/replies/${second.id}/remove`, "mira")).status, 403);
  assert.equal((await post("/stream/replies/999999/remove", "mira")).status, 404);
  assert.equal(replies.of(thought).length, 2);
  assert.equal(sentTo(await post(`/stream/replies/${first.id}/remove`, "mira")), `/stream#thought-${thought}`);
  assert.deepEqual(replies.of(thought).map((each) => each.id), [second.id]);
  assert.equal(sentTo(await post(`/stream/replies/${second.id}/remove`, "lillian")), `/stream#thought-${thought}`);
  assert.deepEqual(replies.of(thought), []);

  // from an earlier page of the stream, one is brought back to that page
  sentTo(await post(`/stream/thoughts/${thought}/replies`, "mira", { body: "From further back.", before: "7" }));
  const [back] = replies.of(thought);
  assert.equal(sentTo(await post(`/stream/replies/${back.id}/remove`, "mira", { before: "7" })), `/stream?before=7#thought-${thought}`);

  // a thought that is forgotten takes what was said under it with it, which the keeper is told before she does; nothing else goes
  sentTo(await post(`/stream/thoughts/${thought}/replies`, "mira", { body: "Soon gone." }));
  const other = thoughts.keep({ userId: people.lillian.id, body: "Another, which stays." });
  sentTo(await post(`/stream/thoughts/${other}/replies`, "zan", { body: "And so does this." }));
  assert.match(await under("lillian"), /data-confirm="Forget this here\? It is taken out of the stream for good, and the reply under it goes with it\./);
  assert.equal(sentTo(await post(`/stream/thoughts/${thought}/forget`, "lillian")), "/stream#sent");
  assert.deepEqual(replies.of(thought), []);
  assert.deepEqual(replies.of(other).map((each) => each.body), ["And so does this."]);
  // someone who is no longer a member leaves what they said, without their name
  db.prepare("UPDATE thought_replies SET user_id = NULL WHERE thought_id = ?").run(other);
  assert.match(entry(await read("/stream", "mira"), "Another, which stays."), /someone no longer here[\s\S]*And so does this\./);
  assert.deepEqual([signalSends().length, whatsappSends().length], sends);
  sentTo(await post(`/stream/thoughts/${other}/forget`, "lillian"));
});

/* ------------------------------------------------------------- bringing over */

test("a chat kept elsewhere is brought into the stream, each thought at the time it was written, and brought twice is kept once", async () => {
  const run = (...args) => {
    const done = spawnSync(process.execPath, [join(HERE, "..", "bin", "stream-import.mjs"), ...args], { env: { ...process.env, DATA_DIR: scratch }, encoding: "utf8" });
    return { code: done.status, said: done.stdout + done.stderr };
  };
  const chat = join(scratch, "chat.md");
  writeFileSync(
    chat,
    [
      "[2025-03-01 21:14] Me: The first thing said there,",
      "which ran over two lines.",
      "(- Mira: 👍 -)",
      "[2025-03-01 21:16] Mira: An answer, which is not a thought of hers.",
      "[2025-03-02 08:05] Me: ![a photo.jpg](./media/a photo.jpg)",
      "[2025-03-02 08:06] Me: Words with a picture ![margin.png](./media/margin.png) and a [link](https://example.org/paper).",
      "[2025-03-02 08:06] Me: ",
      "",
    ].join("\n")
  );
  const before = thoughts.page().thoughts;
  const count = thoughts.count();

  // asked without --write it says what would be kept, and keeps nothing
  const dry = run(chat);
  assert.equal(dry.code, 0, dry.said);
  assert.match(dry.said, /5 messages, from Me, Mira/);
  assert.match(dry.said, /2 would be thoughts of Lillian Tern's; 0 of them are in the stream already\./);
  assert.match(dry.said, /Nothing was kept\. Run it again with --write/);
  assert.equal(thoughts.count(), count);

  // kept, they are the main admin's, said to be from Signal, at the time each was written: so they stand before what was written here since
  const kept = run(chat, "--write");
  assert.equal(kept.code, 0, kept.said);
  assert.match(kept.said, new RegExp(`2 kept\\. The stream has ${count + 2} thoughts\\.`));
  const brought = db.prepare("SELECT * FROM thoughts WHERE origin = 'signal' ORDER BY created_at").all();
  assert.deepEqual(
    brought.map((each) => [each.body, each.user_id, JSON.parse(each.files), JSON.parse(each.sent_to), each.dispatch_id, each.created_at]),
    [
      ["The first thing said there,\nwhich ran over two lines.", people.lillian.id, [], [], null, new Date("2025-03-01T21:14").toISOString()],
      // a picture is not brought over, only its name; a link is words
      ["Words with a picture  and a [link](https://example.org/paper).", people.lillian.id, ["margin.png"], [], null, new Date("2025-03-02T08:06").toISOString()],
    ]
  );
  // nothing that was in the stream is changed by it, and it is still in the order it was in
  const everything = db.prepare("SELECT id FROM thoughts ORDER BY created_at DESC, id DESC").all().map((each) => each.id);
  assert.deepEqual(everything.slice(0, -2), db.prepare("SELECT id FROM thoughts WHERE origin IS NULL ORDER BY created_at DESC, id DESC").all().map((each) => each.id));
  assert.deepEqual(everything.slice(-2), [brought[1].id, brought[0].id]);
  assert.deepEqual(thoughts.page().thoughts.map((each) => each.id), before.map((each) => each.id));
  for (const each of before) assert.deepEqual({ ...thoughts.byId(each.id), replies: each.replies }, each);
  // every member reads them where they fall, and may answer them as any other
  const shown = entry(await read(`/stream?before=${everything.at(-3)}`, "mira"), "The first thing said there,");
  assert.match(shown, /<span class="sent__from">· from Signal<\/span>/);
  assert.match(shown, new RegExp(`action="/stream/thoughts/${brought[0].id}/replies"`));

  // brought over again, nothing is kept twice; with more in the file, only what is new is
  writeFileSync(chat, `${readFileSync(chat, "utf8")}[2025-03-03 10:00] Me: One more, since.\n`);
  const again = run(chat, "--write");
  assert.match(again.said, /3 would be thoughts of Lillian Tern's; 2 of them are in the stream already\./);
  assert.match(again.said, /1 kept\./);
  assert.equal(thoughts.count(), count + 3);
  assert.match(run(chat, "--write").said, /There is nothing new to keep\.|0 kept\./);
  assert.equal(thoughts.count(), count + 3);

  // whose messages are the thoughts can be said; and where none of them is anybody's, nothing is kept and it says so
  const none = run(chat, "--from", "Nobody", "--write");
  assert.equal(none.code, 1);
  assert.match(none.said, /None of them is from nobody/);
  assert.equal(thoughts.count(), count + 3);

  // a file of JSON is read as well: an array of messages, each with when, who and what
  const json = join(scratch, "messages.json");
  writeFileSync(
    json,
    JSON.stringify([
      { sent_at: Date.parse("2025-04-01T12:00:00Z"), sender: "Lillian", body: "From the other kind of file." },
      { sent_at: Date.parse("2025-04-01T12:01:00Z"), sender: "Mira", body: "Not hers." },
      { timestamp: "not a time", sender: "Lillian", body: "Never written at any time." },
    ])
  );
  const other = run(json, "--from", "lillian", "--write");
  assert.equal(other.code, 0, other.said);
  assert.match(other.said, /1 kept\./);
  const last = db.prepare("SELECT body, created_at, origin FROM thoughts WHERE body = 'From the other kind of file.'").get();
  assert.deepEqual({ ...last }, { body: "From the other kind of file.", created_at: "2025-04-01T12:00:00.000Z", origin: "signal" });
  assert.equal(thoughts.count(), count + 4);
});
