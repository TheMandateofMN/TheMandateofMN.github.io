/*
 * What the admin portal may ask of a forum (src/admin.mjs), and how the
 * asking travels (src/admin-wire.mjs, bin/admin.mjs).
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-admin-test-"));
process.env.DATA_DIR = scratch;

const { perform } = await import("../src/admin.mjs");
const { decodeReply, decodeRequest, encodeReply, encodeRequest, PROTOCOL } = await import("../src/admin-wire.mjs");
const auth = await import("../src/auth.mjs");
const { adminLog, notes, posts, revisions, users } = await import("../src/db.mjs");

after(() => rmSync(scratch, { recursive: true, force: true }));

/** asks, and expects to be answered well */
async function done(request) {
  const reply = await perform(request);
  assert.equal(reply.ok, true, reply.error);
  return reply;
}

/** asks, and expects to be refused; gives back why */
async function refused(request) {
  const reply = await perform(request);
  assert.equal(reply.ok, false, `${JSON.stringify(request)} should have been refused`);
  return reply.error;
}

const listed = async (id) => (await done({ do: "members" })).members.find((member) => member.id === id);

test("a request and its reply come through the journey whole, and nothing else is taken for one", () => {
  const request = { do: "add", name: "Tomás “the quiet” Lindqvist; $(rm -rf /)", username: "tomas", role: "member" };
  const word = encodeRequest(request);
  assert.match(word, /^[A-Za-z0-9_-]+$/, "a request is one plain word, with nothing in it a shell or ssh would read");
  assert.deepEqual(decodeRequest(word), request);

  for (const junk of [undefined, "", "{}", "not base64!", encodeRequest("a string"), encodeRequest([1]), Buffer.from("{oops").toString("base64url")])
    assert.equal(decodeRequest(junk), null, `${junk} is no request`);

  // whatever else is printed on the way (a banner, a warning), the reply is what is between the marks
  const reply = { ok: true, v: PROTOCOL, name: "Mira" };
  assert.deepEqual(decodeReply(`Connecting to fdaa:0:1...\r\n${encodeReply(reply)}\nbye`), reply);
  assert.equal(decodeReply("Error: no access token available."), null);
  assert.equal(decodeReply("<<<gesserit\n{not json\ngesserit>>>"), null);
});

test("an empty forum says so, and is given its first admin", async () => {
  const empty = await done({ do: "overview" });
  assert.equal(empty.members.active, 0);
  assert.equal(empty.mainAdmin, null);
  assert.equal(empty.v, PROTOCOL);

  const { issued } = await done({ do: "add", name: "  Zan   Huang ", username: "zan", role: "admin" });
  assert.equal(issued.name, "Zan Huang");
  assert.equal(issued.role, "admin");
  const stored = users.byId(issued.id);
  assert.ok(await auth.verifyPassword(issued.password, stored.password_hash), "the password shown is the one that signs in");

  const after = await done({ do: "overview" });
  assert.equal(after.members.admins, 1);
  assert.equal(after.mainAdmin.username, "zan");
});

test("nobody is added with a name the forum would not take, or twice", async () => {
  assert.match(await refused({ do: "add", name: "", username: "nobody" }), /name/);
  assert.match(await refused({ do: "add", name: "Someone", username: "has spaces" }), /screen name/);
  assert.match(await refused({ do: "add", name: "Another Zan", username: "zan" }), /taken/);
  // anything but "admin" is a member: a role is not taken on trust
  const { issued } = await done({ do: "add", name: "Mira Okafor", username: "mira", role: "owner", shell: "core" });
  assert.equal(issued.role, "member");
  assert.equal((await listed(issued.id)).standing, "Member");
});

test("whoever is added is a sister unless it is said that they are of the core; a sister holds nothing, and the Mentat is one of the core", async () => {
  // which layer is not taken on trust either: anything but "core" is the middle shell
  const { issued } = await done({ do: "add", name: "Darwi Odrade", username: "odrade", shell: "innermost" });
  assert.equal(issued.shell, "middle");
  let odrade = await listed(issued.id);
  assert.deepEqual([odrade.standing, odrade.shell, odrade.mentat], ["Sister", "middle", false]);
  const mira = users.byUsername("mira");
  const zan = users.byUsername("zan");
  assert.deepEqual([(await listed(mira.id)).shell, (await listed(zan.id)).shell], ["core", "core"]);

  // a sister is given nothing of the core's, and is not named the Mentat; an admin is not made a sister
  assert.match(await refused({ do: "permissions", id: issued.id, keys: ["edit"] }), /A sister holds nothing in the core/);
  assert.match(await refused({ do: "mentat", id: issued.id }), /one of the hidden core/);
  assert.match(await refused({ do: "shell", id: zan.id, shell: "middle" }), /An admin is of the hidden core/);
  assert.match(await refused({ do: "shell", id: issued.id, shell: "outer" }), /of the core or of the middle shell/);

  // brought into the core she can be given what a sub-admin holds, and be the Mentat: one, whoever was
  await done({ do: "mentat", id: zan.id });
  await done({ do: "shell", id: issued.id, shell: "core" });
  await done({ do: "permissions", id: issued.id, keys: ["edit"] });
  await done({ do: "mentat", id: issued.id });
  odrade = await listed(issued.id);
  assert.deepEqual([odrade.standing, odrade.shell, odrade.mentat, odrade.permissions], ["Sub-admin", "core", true, ["edit"]]);
  assert.equal((await listed(zan.id)).mentat, false);
  assert.equal(users.mentat().id, issued.id);

  // made a sister again, she holds none of it, and does not find it waiting if she is brought back
  await done({ do: "shell", id: issued.id, shell: "middle" });
  odrade = await listed(issued.id);
  assert.deepEqual([odrade.standing, odrade.shell, odrade.mentat, odrade.permissions], ["Sister", "middle", false, []]);
  assert.equal(users.mentat(), null);
  await done({ do: "shell", id: issued.id, shell: "core" });
  odrade = await listed(issued.id);
  assert.deepEqual([odrade.standing, odrade.mentat, odrade.permissions], ["Member", false, []]);

  // nor does one who was removed: the Mentat is to be named again
  await done({ do: "mentat", id: issued.id });
  await done({ do: "remove", id: issued.id });
  await done({ do: "restore", id: issued.id });
  assert.equal((await listed(issued.id)).mentat, false);
  assert.equal(users.mentat(), null);

  // a sister made an admin is of the core, and stays of it when she is a member again
  await done({ do: "shell", id: issued.id, shell: "middle" });
  await done({ do: "role", id: issued.id, role: "admin" });
  assert.equal((await listed(issued.id)).shell, "core");
  await done({ do: "role", id: issued.id, role: "member" });
  assert.deepEqual([(await listed(issued.id)).standing, (await listed(issued.id)).shell], ["Member", "core"]);

  await done({ do: "mentat", id: zan.id });
  await done({ do: "mentat", id: zan.id, mentat: false });
  assert.equal(users.mentat(), null);
  // and what was done is in the record, as what admins do is
  assert.deepEqual(
    adminLog.latest(60).filter((line) => line.action === "shell" && line.member_id === issued.id).map((line) => line.detail).reverse(),
    ["into the hidden core", "to the middle shell", "into the hidden core", "to the middle shell"]
  );
  assert.equal(adminLog.latest(60).find((line) => line.action === "added" && line.member_id === issued.id).detail, "as a sister");
});

test("a member is made a sub-admin with what the forum knows how to give, and no more", async () => {
  const mira = users.byUsername("mira");
  const reply = await done({ do: "permissions", id: mira.id, keys: ["moderate", "everything", "members", "moderate"] });
  assert.deepEqual([...reply.permissions].sort(), ["members", "moderate"]);
  const now = await listed(mira.id);
  assert.equal(now.standing, "Sub-admin");
  assert.deepEqual([...now.permissions].sort(), ["members", "moderate"]);

  await done({ do: "permissions", id: mira.id, keys: [] });
  assert.equal((await listed(mira.id)).standing, "Member");

  const zan = users.byUsername("zan");
  assert.match(await refused({ do: "permissions", id: zan.id, keys: ["write"] }), /already do everything/);
  assert.match(await refused({ do: "permissions", id: 99999, keys: ["write"] }), /no such member/);
});

test("there is always an admin", async () => {
  const zan = users.byUsername("zan");
  const mira = users.byUsername("mira");
  assert.match(await refused({ do: "role", id: zan.id, role: "member" }), /only admin/);
  assert.match(await refused({ do: "remove", id: zan.id }), /admin cannot be removed/);
  assert.match(await refused({ do: "role", id: mira.id, role: "emperor" }), /admin or a member/);

  // with a second admin the first may step down; permissions held as a sub-admin do not wait for them
  await done({ do: "permissions", id: mira.id, keys: ["write"] });
  await done({ do: "role", id: mira.id, role: "admin" });
  assert.equal((await listed(mira.id)).standing, "Admin");
  await done({ do: "role", id: mira.id, role: "member" });
  assert.deepEqual((await listed(mira.id)).permissions, []);

  assert.match(await refused({ do: "main", id: mira.id }), /Only an admin/);
});

test("a new password signs them out everywhere and is the only one that works", async () => {
  const mira = users.byUsername("mira");
  const before = mira.password_hash;
  auth.createSession(mira.id, "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0");
  auth.createSession(mira.id);
  assert.equal((await listed(mira.id)).sessions, 2);

  const { issued } = await done({ do: "password", id: mira.id });
  assert.equal(issued.username, "mira");
  const stored = users.byId(mira.id).password_hash;
  assert.notEqual(stored, before);
  assert.ok(await auth.verifyPassword(issued.password, stored));
  assert.equal((await listed(mira.id)).sessions, 0);
});

test("a member is signed out of one place or of all, removed, and restored", async () => {
  const mira = users.byUsername("mira");
  auth.createSession(mira.id);
  auth.createSession(mira.id);
  const { sessions } = await done({ do: "activity", id: mira.id });
  assert.equal(sessions.length, 2);

  assert.equal((await done({ do: "sign-out", id: mira.id, session: sessions[0].id })).ended, 1);
  // a session is ended only for the member it is said to be of
  const zan = users.byUsername("zan");
  assert.equal((await done({ do: "sign-out", id: zan.id, session: sessions[1].id })).ended, 0);
  assert.equal((await listed(mira.id)).sessions, 1);
  assert.equal((await done({ do: "sign-out", id: mira.id })).ended, 1);
  assert.equal((await done({ do: "sign-out", id: mira.id })).ended, 0);

  await done({ do: "permissions", id: mira.id, keys: ["moderate"] });
  auth.createSession(mira.id);
  await done({ do: "remove", id: mira.id });
  const gone = await listed(mira.id);
  assert.equal(gone.active, false);
  assert.equal(gone.sessions, 0, "someone removed is signed out");
  assert.deepEqual(gone.permissions, [], "and holds nothing");
  assert.match(await refused({ do: "permissions", id: mira.id, keys: ["write"] }), /Restore them first/);
  assert.match(await refused({ do: "role", id: mira.id, role: "admin" }), /Restore them first/);

  await done({ do: "restore", id: mira.id });
  const back = await listed(mira.id);
  assert.equal(back.active, true);
  assert.equal(back.standing, "Member", "restored as a member, whatever they were");
});

test("activity tells what members did by its title, never by its text, and who did what to whom", async () => {
  const zan = users.byUsername("zan");
  const mira = users.byUsername("mira");
  const postId = posts.create({ authorId: zan.id, title: "On the mandate", body: "The secret body of the post.", status: "published" });
  revisions.add({ postId, title: "On the mandate", body: "The secret body of the post.", userId: zan.id });
  posts.create({ authorId: zan.id, title: "An unfinished thought", body: "Nobody's business yet.", status: "draft" });
  notes.create({ postId, userId: mira.id, body: "A private-ish margin note." });

  const all = await done({ do: "activity" });
  const printed = JSON.stringify(all);
  assert.ok(all.events.some((event) => event.kind === "published" && event.title === "On the mandate" && event.username === "zan"));
  assert.ok(all.events.some((event) => event.kind === "noted" && event.username === "mira"));
  assert.ok(!printed.includes("secret body"), "what was written is not told");
  assert.ok(!printed.includes("margin note"), "nor what was noted");
  assert.ok(!printed.includes("unfinished thought"), "and a draft is not mentioned at all");
  assert.ok(!printed.includes("password_hash") && !printed.includes("scrypt"), "no hash leaves the forum");

  const ofMira = await done({ do: "activity", id: mira.id });
  assert.equal(ofMira.member.username, "mira");
  assert.ok(ofMira.events.every((event) => event.user_id === mira.id));
  assert.ok(ofMira.log.every((entry) => entry.member_id === mira.id));
  // everything done above was done from the server, and is on record as that
  const actions = ofMira.log.map((entry) => entry.action);
  for (const action of ["added", "permissions", "role", "password", "signed-out", "removed", "restored"])
    assert.ok(actions.includes(action), `the record has “${action}”`);
  assert.ok(ofMira.log.every((entry) => entry.by_id === null && entry.by_name === null));

  // what an admin does in the forum itself is in the same record, under their name
  adminLog.record({ by: zan.id, action: "password", member: mira.id });
  const [latest] = (await done({ do: "activity", id: mira.id })).log;
  assert.equal(latest.by_name, "Zan Huang");

  assert.equal((await done({ do: "activity", limit: 2 })).events.length, 2);
  assert.match(await refused({ do: "activity", id: 99999 }), /no such member/);
});

test("the members' list has no hashes in it, and the overview counts what is there", async () => {
  const { members, permissions } = await done({ do: "members" });
  assert.ok(!JSON.stringify(members).includes("hash"));
  assert.deepEqual(permissions.map((permission) => permission.key), ["write", "edit", "moderate", "members", "projects"]);
  const zan = members.find((member) => member.username === "zan");
  assert.equal(zan.main, true);
  assert.equal(zan.posts, 1, "drafts are not counted");

  const overview = await done({ do: "overview" });
  assert.equal(overview.writing.posts, 1);
  assert.equal(overview.writing.drafts, 1);
  assert.equal(overview.writing.notes, 1);
  assert.ok(overview.storage.database > 0);
  assert.ok(overview.latest);
});

test("what the forum does not know how to do it says, rather than guess", async () => {
  assert.match(await refused({ do: "drop-everything" }), /does not know how/);
  assert.match(await refused({}), /does not know how/);
  assert.match(await refused({ do: "constructor" }), /does not know how/);
});

test("bin/admin.mjs answers between the marks, whatever it is sent", () => {
  const run = (...args) =>
    decodeReply(execFileSync(process.execPath, ["bin/admin.mjs", ...args], { cwd: SERVER_ROOT, env: { ...process.env, DATA_DIR: scratch }, encoding: "utf8" }));

  const overview = run(encodeRequest({ do: "overview" }));
  assert.equal(overview.ok, true);
  assert.equal(overview.members.admins, 1);

  assert.equal(run(encodeRequest({ do: "remove", id: users.byUsername("zan").id })).ok, false);
  assert.match(run("; echo pwned").error, /not a request/);
  assert.match(run().error, /not a request/);
});
