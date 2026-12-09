/*
 * The house: its calendar, the board beside it and the map of its rooms.
 * First what is reckoned of days and of sums, on its own; then the pages,
 * end to end, on a real server with a scratch database. Every name and sum
 * here is made up for the test.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-house-test-"));
process.env.DATA_DIR = scratch;

const auth = await import("../src/auth.mjs");
const { db, users } = await import("../src/db.mjs");
const house = await import("../src/house.mjs");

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

before(async () => {
  for (const [username, name, role] of [
    ["lillian", "Lillian Tern", "admin"],
    ["zan", "Zan Huang", "admin"],
    ["mira", "Mira Okafor", "member"],
    ["petra", "Petra Vance", "member"],
  ]) {
    const id = users.create({ username, name, role, passwordHash: await auth.hashPassword(`${username}-password`) });
    const token = auth.createSession(id);
    people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  }
  users.setMain(people.lillian.id);
  // a sub-admin given everything there is to give is still not an admin
  users.setPermissions(people.petra.id, ["write", "edit", "moderate", "members"]);

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: scratch, PUBLIC_URL: "", LATEX: "off", PACE: "off", HOUSE: "", HOUSE_TZ: "" },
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

const get = (path, who) => fetch(base + path, { redirect: "manual", headers: who ? { Cookie: people[who].cookie } : {} });

function post(path, who, fields = {}, { csrf = true } = {}) {
  const body = new URLSearchParams(fields);
  if (who && csrf) body.set("_csrf", people[who].csrf);
  return fetch(base + path, { method: "POST", redirect: "manual", headers: { Origin: base, ...(who ? { Cookie: people[who].cookie } : {}) }, body });
}

function sentTo(response) {
  assert.ok(response.status >= 300 && response.status < 400, `expected a redirect, got ${response.status}`);
  return response.headers.get("location");
}

const read = async (path, who = "lillian") => (await get(path, who)).text();
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

/* ------------------------------------------------------------ on its own */

test("days are reckoned by the calendar: what is a day, the weeks of a month, and the day after", () => {
  assert.ok(house.isDay("2026-12-09") && house.isDay("2028-02-29"));
  for (const not of ["2026-02-30", "2026-13-01", "2026-1-1", "09/12/2026", "", null, "2026-12-09T10:00"]) assert.ok(!house.isDay(not), String(not));
  assert.ok(house.isMonth("2026-12") && !house.isMonth("2026-13") && !house.isMonth("2026-12-01") && !house.isMonth(null));
  assert.ok(house.isTime("00:00") && house.isTime("23:59") && !house.isTime("24:00") && !house.isTime("9:30") && !house.isTime(""));
  assert.equal(house.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(house.addDays("2028-03-01", -1), "2028-02-29");
  assert.deepEqual([house.addMonths("2026-12", 1), house.addMonths("2026-01", -1), house.addMonths("2026-05", 14)], ["2027-01", "2025-12", "2027-07"]);
  assert.deepEqual([house.monthName("2026-12"), house.dayName("2026-12-09"), house.dayInFull("2026-12-09")], ["December 2026", "9 Dec", "Wednesday 9 December 2026"]);
  assert.deepEqual(["18:30", "09:00", "00:05", "12:00"].map(house.timeName), ["6:30 pm", "9 am", "12:05 am", "12 pm"]);
  assert.match(house.today("Pacific/Auckland"), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(house.today("Not/A Zone"), /^\d{4}-\d{2}-\d{2}$/, "a zone that is not one does not stop the page");

  // December 2026 begins on a Tuesday and ends on a Thursday: five weeks from Sunday, filled out with the days either side
  const weeks = house.weeksOf("2026-12");
  assert.equal(weeks.length, 5);
  assert.ok(weeks.every((week) => week.length === 7));
  assert.deepEqual(weeks[0].map((each) => each.date), [29, 30, 1, 2, 3, 4, 5]);
  assert.deepEqual(weeks[0].map((each) => each.out), [true, true, false, false, false, false, false]);
  assert.deepEqual([weeks[0][0].day, weeks.at(-1).at(-1).day], ["2026-11-29", "2027-01-02"]);
  // a February of four weeks exactly is four rows, and a month that needs six has them
  assert.equal(house.weeksOf("2026-02").length, 4);
  assert.equal(house.weeksOf("2026-08").length, 6);
});

test("what repeats falls on every day it comes round to, between the days asked for and no later than its last", () => {
  const on = (event, from, to) => house.occurrences(event, from, to);
  const once = { day: "2026-12-09", repeats: null, until: null };
  assert.deepEqual(on(once, "2026-12-01", "2026-12-31"), ["2026-12-09"]);
  assert.deepEqual(on(once, "2026-12-10", "2026-12-31"), []);
  // (a last day means nothing to what does not repeat)
  assert.deepEqual(on({ ...once, until: "2026-12-01" }, "2026-12-01", "2026-12-31"), ["2026-12-09"]);

  const weekly = { day: "2026-12-01", repeats: "weekly", until: null };
  assert.deepEqual(on(weekly, "2026-11-29", "2027-01-02"), ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-22", "2026-12-29"]);
  assert.deepEqual(on(weekly, "2027-06-01", "2027-06-14"), ["2027-06-01", "2027-06-08"], "found far ahead without walking there");
  assert.deepEqual(on(weekly, "2026-11-01", "2026-11-30"), [], "not before it began");
  assert.deepEqual(on({ ...weekly, until: "2026-12-15" }, "2026-11-29", "2027-01-02"), ["2026-12-01", "2026-12-08", "2026-12-15"]);

  const fortnightly = { day: "2026-12-12", repeats: "biweekly", until: null };
  assert.deepEqual(on(fortnightly, "2026-12-01", "2027-01-31"), ["2026-12-12", "2026-12-26", "2027-01-09", "2027-01-23"]);
  assert.deepEqual(on(fortnightly, "2026-12-13", "2026-12-25"), []);

  // what is on the thirty-first of every month is on the last day of a shorter one
  const monthly = { day: "2027-01-31", repeats: "monthly", until: null };
  assert.deepEqual(on(monthly, "2027-01-01", "2027-04-30"), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(on({ ...monthly, until: "2027-03-01" }, "2027-01-01", "2027-04-30"), ["2027-01-31", "2027-02-28"]);
});

test("a sum is read as it is typed and shown as money; a guest is whoever has a star after their name", () => {
  assert.deepEqual(["1250", "1,250", "$1,250.50", " 80 ", "0", "12.5"].map(house.readMoney), [125000, 125000, 125050, 8000, 0, 1250]);
  assert.deepEqual(["", "   ", null, undefined].map(house.readMoney), [null, null, null, null]);
  for (const not of ["lots", "-5", "12.345", "1e3", "1250 a month"]) assert.equal(house.readMoney(not), undefined, not);
  assert.deepEqual([125000, 125050, 0, null, -5000].map(house.money), ["$1,250", "$1,250.50", "$0", "", "−$50"]);
  assert.deepEqual([125000, 125050, 0, null].map(house.moneyTyped), ["1250", "1250.50", "0", ""]);

  assert.deepEqual(house.residentsOf("Ada Quill, Bo Reed*"), [{ name: "Ada Quill", guest: false }, { name: "Bo Reed", guest: true }]);
  assert.deepEqual(house.residentsOf("Ada and Bo * & Cy"), [{ name: "Ada", guest: false }, { name: "Bo", guest: true }, { name: "Cy", guest: false }]);
  assert.deepEqual(house.residentsOf("Sandy"), [{ name: "Sandy", guest: false }], "a name with 'and' in it is one name");
  assert.deepEqual([house.residentsOf(""), house.residentsOf(null), house.residentsOf(" , * ")], [[], [], []]);

  const rooms = [{ rent: 125000, utilities: 8000 }, { rent: null, utilities: null }, { rent: 90050, utilities: 8000 }];
  assert.deepEqual(house.reckoning(rooms, 500000), { overall: 500000, paid: 215050, utilities: 16000, short: 284950 });
  assert.deepEqual(house.reckoning(rooms, 200000).short, -15050, "over what the house costs");
  assert.deepEqual(house.reckoning(rooms, null), { overall: null, paid: 215050, utilities: 16000, short: null });
  assert.deepEqual(house.reckoning([], null), { overall: null, paid: 0, utilities: 0, short: null });
});

/* ------------------------------------------------------------- the pages */

test("the house is the admins' to keep: to a member, to a sub-admin and to someone signed out it is not there", async () => {
  const pages = ["/house", "/house/map"];
  for (const path of pages) assert.equal(sentTo(await get(path)), `/login?next=${encodeURIComponent(path)}`);
  for (const who of ["mira", "petra"]) {
    for (const path of pages) assert.equal((await get(path, who)).status, 404, `${who} ${path}`);
    assert.equal((await post("/house/events", who, { title: "A party", day: "2026-12-12" })).status, 404);
    assert.equal((await post("/house/board", who, { kind: "alert", body: "Not hers to say" })).status, 404);
    assert.equal((await post("/house/rooms", who, { floor: "main", name: "A room" })).status, 404);
    assert.equal((await post("/house/rent", who, { rent: "1" })).status, 404);
    assert.doesNotMatch(await read("/corpus", who), /href="\/house"/);
  }
  assert.deepEqual(["house_events", "house_board", "house_rooms"].map(count), [0, 0, 0]);

  // an admin has it in the menu, between the Member Log and Stream; the main admin is one admin among them here
  for (const who of ["lillian", "zan"]) {
    const page = await get("/house", who);
    assert.equal(page.status, 200);
    const said = await page.text();
    assert.match(said, /<a href="\/invitations"\s*>Member Log<\/a>\s*<a href="\/house" aria-current="page">House Management<\/a>\s*<a href="\/stream"\s*>Stream<\/a>/);
    assert.match(said, /<h1 class="page-title page-title--house">House Management<\/h1>/);
  }
  // nothing is changed without the page's token
  assert.equal((await post("/house/events", "zan", { title: "A party", day: "2026-12-12" }, { csrf: false })).status, 403);
  assert.equal(count("house_events"), 0);
});

test("the forum puts nothing in the house: no room, no name, no sum, nothing on the calendar or the board", async () => {
  const page = await read("/house?m=2026-12");
  assert.doesNotMatch(page, /class="cal__events"|class="pin"/);
  assert.match(page, /Nothing waiting\./);
  assert.match(page, /Nothing to fix\./);
  assert.match(page, /Nothing to report\./);
  const map = await read("/house/map");
  // the four floors, from the top, each with no room on it
  assert.deepEqual([...map.matchAll(/<h2 class="section-title" id="(\w+)-title">([^<]+)<\/h2>/g)].map((found) => found[2]), ["Upper", "Main", "Lower", "Basement", "Break even"]);
  assert.equal(map.match(/<p class="floor__none">None<\/p>/g).length, 4);
  assert.doesNotMatch(map, /class="members members--log rooms"|Short of|Over the overall/);
  assert.match(map, /<input id="overall" name="rent" value=""/);
});

test("the calendar is a month of days, with what happens at the house on each; an entry is added, changed and taken out", async () => {
  const month = await read("/house?m=2026-12");
  assert.match(month, /<strong class="cal__month">December 2026<\/strong>/);
  assert.equal(month.match(/<td class="cal__day[^"]*" data-day="/g).length, 35);
  assert.match(month, /<td class="cal__day is-out" data-day="2026-11-29">/);
  assert.match(month, /<a href="\/house\?m=2026-11" title="The month before"/);
  assert.match(month, /<a href="\/house\?m=2027-01" title="The month after"/);
  // the tabs over it say which entries are shown, and the one that is shown is not a link
  assert.match(month, /<strong aria-current="true">All<\/strong>\s*<a href="\/house\?m=2026-12&amp;show=house">House<\/a>\s*<a href="\/house\?m=2026-12&amp;show=inner">Inner layer<\/a>\s*<a href="\/house\?m=2026-12&amp;show=outer">Outer layer<\/a>/);
  // a month that is not one is this month, and the page is there all the same
  assert.equal((await get("/house?m=2026-19&show=everything", "lillian")).status, 200);

  const add = (fields) => post("/house/events?m=2026-12", "lillian", fields);
  // what cannot be kept is said, and what was typed is still in the form
  for (const [fields, why] of [
    [{ title: "", day: "2026-12-12" }, /Say what it is\./],
    [{ title: "A cleaning", day: "2026-02-30" }, /Choose the day it is on\./],
    [{ title: "A cleaning", day: "2026-12-12", time: "25:00" }, /That time could not be read\./],
    [{ title: "A cleaning", day: "2026-12-12", kind: "feast" }, /That could not be read\./],
    [{ title: "A cleaning", day: "2026-12-12", until: "2026-12-20" }, /only something that repeats has one/],
    [{ title: "A cleaning", day: "2026-12-12", repeats: "weekly", until: "2026-12-01" }, /has to be a day after its first/],
    [{ title: "A salon", day: "2026-12-12", link: "javascript:alert(1)" }, /A link begins with https:\/\//],
  ]) {
    const refused = await add(fields);
    assert.equal(refused.status, 422, JSON.stringify(fields));
    const said = await refused.text();
    assert.match(said, why);
    assert.match(said, /<details class="house__add" id="add" open data-add>/);
    if (fields.title) assert.match(said, new RegExp(`name="title" value="${fields.title}"`));
  }
  assert.equal(count("house_events"), 0);

  assert.equal(sentTo(await add({ title: "Deep clean of the kitchen", day: "2026-12-12", time: "10:00", kind: "cleaning", repeats: "biweekly" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Bins out", day: "2026-12-01", kind: "trash", repeats: "weekly", until: "2026-12-15" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Water off <till noon>", day: "2026-12-15", time: "09:00", kind: "outage", note: "The whole street." })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Reading night", day: "2026-12-18", time: "19:30", layer: "inner" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Winter salon", day: "2027-01-09", time: "18:00", layer: "outer", link: "https://example.org/salon" })), "/house?m=2027-01");
  assert.equal(count("house_events"), 5);

  const day = (page, date) => page.match(new RegExp(`<td class="cal__day[^"]*" data-day="${date}">([\\s\\S]*?)</td>`))[1];
  const titles = (cell) => [...cell.matchAll(/<a\s+href="\/house\/events\/\d+"[\s\S]*?>([\s\S]*?)<\/a\s*>/g)].map((found) => found[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
  const december = await read("/house?m=2026-12");
  // what repeats is on every day it comes round to, and no later than its last; what has no time comes before what has
  assert.deepEqual(titles(day(december, "2026-12-01")), ["Bins out"]);
  assert.deepEqual(titles(day(december, "2026-12-15")), ["Bins out", "9 am Water off &lt;till noon&gt;"]);
  assert.deepEqual(titles(day(december, "2026-12-22")), []);
  assert.deepEqual(titles(day(december, "2026-12-12")), ["10 am Deep clean of the kitchen"]);
  assert.deepEqual(titles(day(december, "2026-12-26")), ["10 am Deep clean of the kitchen"]);
  assert.deepEqual(titles(day(december, "2026-12-18")), ["7:30 pm Reading night"]);
  // each is marked with what kind of thing it is, and an event with the layer it is for
  assert.match(day(december, "2026-12-15"), /<li class="cal__event cal__event--outage">/);
  assert.match(day(december, "2026-12-18"), /<li class="cal__event cal__event--event cal__event--inner">/);
  assert.doesNotMatch(december, /Winter salon/);
  const january = await read("/house?m=2027-01");
  assert.deepEqual(titles(day(january, "2027-01-09")), ["10 am Deep clean of the kitchen", "6 pm Winter salon"]);
  assert.doesNotMatch(january, /Bins out/);

  // a tab shows the household's own, or what is for one layer
  const only = async (show, month = "2026-12") => [...new Set([...(await read(`/house?m=${month}&show=${show}`)).matchAll(/<td class="cal__day[\s\S]*?<\/td>/g)].flatMap((found) => titles(found[0])).map((title) => title.replace(/^[\d:]+ [ap]m /, "")))].sort();
  assert.deepEqual(await only("house"), ["Bins out", "Deep clean of the kitchen", "Water off &lt;till noon&gt;"]);
  assert.deepEqual(await only("inner"), ["Reading night"]);
  assert.deepEqual(await only("outer"), []);
  assert.deepEqual(await only("outer", "2027-01"), ["Winter salon"]);
  assert.match(await read("/house?m=2026-12&show=inner"), /<a href="\/house\?m=2027-01&amp;show=inner" title="The month after"/);

  // an entry has a page it is changed on, which says when it is and leads to where people sign up for it
  const salon = db.prepare("SELECT id FROM house_events WHERE title = 'Winter salon'").get().id;
  const page = await read(`/house/events/${salon}`);
  assert.match(page, /<h1 class="page-title">Winter salon<\/h1>/);
  assert.match(page, /Saturday 9 January 2027, 6 pm/);
  assert.match(page, /<a href="https:\/\/example\.org\/salon" rel="noopener noreferrer" target="_blank">Sign-up page<\/a>/);
  assert.match(page, /<option value="outer" selected>Outer layer<\/option>/);
  assert.match(page, /<a href="\/house" aria-current="true">House Management<\/a>/);
  assert.equal((await get("/house/events/999999", "lillian")).status, 404);
  assert.equal((await get(`/house/events/${salon}`, "mira")).status, 404);

  // changed, it is what was typed and where it was put; refused, it is as it was
  assert.equal((await post(`/house/events/${salon}`, "zan", { title: "", day: "2027-01-16" })).status, 422);
  assert.equal(house.events.byId(salon).day, "2027-01-09");
  assert.equal(sentTo(await post(`/house/events/${salon}`, "zan", { title: "Midwinter salon", day: "2027-01-16", time: "", kind: "event", layer: "outer", link: "" })), "/house?m=2027-01");
  const changed = house.events.byId(salon);
  assert.deepEqual([changed.title, changed.day, changed.time, changed.layer, changed.link, changed.created_by], ["Midwinter salon", "2027-01-16", null, "outer", null, people.lillian.id]);

  // taken out by whoever presses for it, and nothing else goes with it
  assert.equal((await post(`/house/events/${salon}/remove`, "mira")).status, 404);
  assert.equal(sentTo(await post(`/house/events/${salon}/remove`, "zan")), "/house?m=2027-01");
  assert.equal(house.events.byId(salon), undefined);
  assert.equal(count("house_events"), 4);
  assert.equal((await post(`/house/events/${salon}/remove`, "zan")).status, 404);
});

test("the board beside the calendar keeps the post, with whom it is for, what is to be mended, with its floor, and what is to be known", async () => {
  const pin = (fields, who = "lillian") => post("/house/board", who, fields);
  assert.equal((await pin({ kind: "mail", tag: "", body: "A parcel" })).status, 422, "the post is for someone");
  assert.equal((await pin({ kind: "task", tag: "lower", body: "" })).status, 422);
  assert.equal((await pin({ kind: "task", tag: "attic", body: "Mend the stair" })).status, 422, "a task is on a floor there is");
  assert.equal((await pin({ kind: "alert", body: "" })).status, 422);
  assert.equal((await pin({ kind: "gossip", body: "Something" })).status, 400);
  assert.equal(count("house_board"), 0);

  // the post can be for someone who lives here or for any other name, and need say nothing more
  assert.equal(sentTo(await pin({ kind: "mail", tag: "Ada Quill", body: "Two parcels", m: "2027-01" })), "/house?m=2027-01#mail");
  assert.equal(sentTo(await pin({ kind: "mail", tag: "A <neighbour>", body: "" })), "/house#mail");
  assert.equal(sentTo(await pin({ kind: "task", tag: "basement", body: "Leak under the sink" }, "zan")), "/house#task");
  assert.equal(sentTo(await pin({ kind: "task", tag: "house", body: "Repaint the hall" })), "/house#task");
  assert.equal(sentTo(await pin({ kind: "alert", tag: "ignored", body: "The front door sticks" })), "/house#alert");
  assert.equal(count("house_board"), 5);
  assert.equal(db.prepare("SELECT tag FROM house_board WHERE kind = 'alert'").get().tag, null);

  const part = (page, kind) => page.match(new RegExp(`<section class="board__part board__part--${kind}" id="${kind}"[\\s\\S]*?</section>`))[0];
  const words = (section) => [...section.matchAll(/<p class="pin__words">([\s\S]*?)<\/p>/g)].map((found) => found[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
  let page = await read("/house");
  assert.match(page, /<aside class="board" aria-labelledby="board-title">\s*<h2 class="board__title" id="board-title">Bulletin board<\/h2>/);
  // the latest is first; each part says how many there are on it
  assert.deepEqual(words(part(page, "mail")), ["A &lt;neighbour&gt;", "Ada Quill · Two parcels"]);
  assert.deepEqual(words(part(page, "task")), ["Repaint the hall Whole house", "Leak under the sink Basement"]);
  assert.deepEqual(words(part(page, "alert")), ["The front door sticks"]);
  assert.match(part(page, "mail"), /<span class="board__count">2<\/span>/);
  assert.match(part(page, "task"), /<span class="pin__tag">Basement<\/span>/);
  // and the house itself leads to the map of its rooms
  assert.match(page, /<a class="board__house" href="\/house\/map" title="[^"]+"><svg[\s\S]*?<\/svg><span>House map<\/span><\/a>/);

  // a parcel that is collected is put behind the board, where it can be put back or deleted; nothing is deleted before that
  const parcel = db.prepare("SELECT id FROM house_board WHERE tag = 'Ada Quill'").get().id;
  assert.equal((await post(`/house/board/${parcel}/done`, "mira", { to: "done" })).status, 404);
  assert.equal(sentTo(await post(`/house/board/${parcel}/done`, "zan", { to: "done", m: "2026-12" })), "/house?m=2026-12#mail");
  assert.ok(house.board.byId(parcel).done_at);
  page = await read("/house");
  assert.deepEqual(words(part(page, "mail").split('<details class="board__past">')[0]), ["A &lt;neighbour&gt;"]);
  assert.match(part(page, "mail"), /<details class="board__past">\s*<summary>Collected \(1\)<\/summary>[\s\S]*Ada Quill[\s\S]*Put back[\s\S]*Delete/);
  assert.equal(sentTo(await post(`/house/board/${parcel}/done`, "zan", { to: "open" })), "/house#mail");
  assert.equal(house.board.byId(parcel).done_at, null);
  assert.equal(count("house_board"), 5);

  assert.equal(sentTo(await post(`/house/board/${parcel}/remove`, "lillian")), "/house#mail");
  assert.equal(house.board.byId(parcel), undefined);
  assert.equal(count("house_board"), 4);
  assert.equal((await post(`/house/board/${parcel}/done`, "lillian", { to: "done" })).status, 404);
});

test("the map of the house is its rooms floor by floor: who lives in each, what they pay, and how the house stands against what it costs", async () => {
  const room = async (floor, name) => {
    assert.equal(sentTo(await post("/house/rooms", "lillian", { floor, name })), `/house/map#${floor}`);
    return db.prepare("SELECT id FROM house_rooms WHERE floor = ? AND name = ?").get(floor, name).id;
  };
  assert.equal((await post("/house/rooms", "lillian", { floor: "attic", name: "A room" })).status, 400);
  assert.equal((await post("/house/rooms", "lillian", { floor: "upper", name: "  " })).status, 422);
  const north = await room("upper", "North room");
  const east = await room("lower", "East room");
  const west = await room("lower", "West room");
  const den = await room("basement", "The <den>");
  assert.equal(count("house_rooms"), 4);

  // a room begins open, with nothing paid and nothing noted
  const fresh = house.rooms.byId(east);
  assert.deepEqual([fresh.residents, fresh.rent, fresh.utilities, fresh.notes], ["", null, null, ""]);
  let map = await read("/house/map");
  assert.match(map, new RegExp(`<input class="cell__input" form="room-${east}" name="residents" value="" aria-label="Who lives in of East room" autocomplete="off" maxlength="200" placeholder="Open" />`));
  assert.match(map, /value="The &lt;den&gt;"/);

  const save = (id, fields, who = "lillian") => post(`/house/rooms/${id}`, who, fields);
  // who lives there is typed, with a star for a guest; a sum is typed as it is said
  assert.equal(sentTo(await save(east, { name: "East room", residents: "Ada Quill, Bo Reed*", rent: "1,250", utilities: "80", notes: "Lease to June." })), "/house/map?said=saved#lower");
  assert.equal(sentTo(await save(den, { name: "The den", residents: "Cy Vane", rent: "$900.50", utilities: "80", notes: "" }, "zan")), "/house/map?said=saved#basement");
  // the upper floor pays nothing here: its sums are left empty, which is not the same as nothing owed
  assert.equal(sentTo(await save(north, { name: "North room", residents: "Dee Marsh", rent: "", utilities: "", notes: "" })), "/house/map?said=saved#upper");
  const kept = house.rooms.byId(east);
  assert.deepEqual([kept.residents, kept.rent, kept.utilities, kept.notes], ["Ada Quill, Bo Reed*", 125000, 8000, "Lease to June."]);
  assert.deepEqual([house.rooms.byId(den).name, house.rooms.byId(den).rent], ["The den", 90050]);
  assert.deepEqual([house.rooms.byId(north).rent, house.rooms.byId(north).utilities], [null, null]);

  // what cannot be read as a sum is refused, the room is as it was, and what was typed is still in its row
  const refused = await save(den, { name: "The den", residents: "Cy Vane and a friend*", rent: "lots", utilities: "80", notes: "" });
  assert.equal(refused.status, 422);
  const said = await refused.text();
  assert.match(said, /A sum is a number of dollars/);
  assert.match(said, new RegExp(`form="room-${den}" name="rent" value="lots"`));
  assert.match(said, new RegExp(`form="room-${den}" name="residents" value="Cy Vane and a friend\\*"`));
  assert.deepEqual([house.rooms.byId(den).residents, house.rooms.byId(den).rent], ["Cy Vane", 90050]);
  assert.equal((await save(den, { name: "", residents: "Cy Vane", rent: "900", utilities: "", notes: "" })).status, 422);
  assert.equal((await save(999999, { name: "Nowhere" })).status, 404);

  map = await read("/house/map?said=saved");
  assert.match(map, /Saved\./);
  assert.match(map, new RegExp(`form="room-${east}" name="rent" value="1250"`));
  assert.match(map, new RegExp(`form="room-${den}" name="rent" value="900.50"`));
  assert.match(map, /<span class="rooms__guests">1 guest<\/span>/);
  // the rooms stand under their floors, from the top down
  const floors = [...map.matchAll(/<section class="floor" id="(\w+)"[\s\S]*?<\/section>/g)].map((found) => [found[1], [...found[0].matchAll(/name="name" value="([^"]+)" aria-label="Name of/g)].map((each) => each[1])]);
  assert.deepEqual(floors, [["upper", ["North room"]], ["main", []], ["lower", ["East room", "West room"]], ["basement", ["The den"]]]);

  // until the cost of the house is said, the rooms are only added up; said, the page says how far short of it they come
  const sums = (page) => Object.fromEntries([...page.matchAll(/<dt>([^<]+)<\/dt>\s*<dd[^>]*>([^<]+)<\/dd>/g)].map((found) => [found[1], found[2]]));
  assert.deepEqual(sums(map), { "Rent from the rooms": "$2,150.50", "Utilities from the rooms": "$160" });
  assert.equal((await post("/house/rent", "lillian", { rent: "a great deal" })).status, 422);
  assert.equal(house.rent.get(), null);
  assert.equal(sentTo(await post("/house/rent", "lillian", { rent: "5,000" })), "/house/map?said=saved#reckoning");
  assert.equal(house.rent.get(), 500000);
  map = await read("/house/map");
  assert.match(map, /<input id="overall" name="rent" value="5000"/);
  assert.deepEqual(sums(map), { "Rent from the rooms": "$2,150.50", "Utilities from the rooms": "$160", "Short of the overall rent by": "$2,849.50" });
  await post("/house/rent", "zan", { rent: "2150.50" });
  assert.equal(sums(await read("/house/map"))["Against the overall rent"], "Breaks even");
  await post("/house/rent", "zan", { rent: "2000" });
  assert.equal(sums(await read("/house/map"))["Over the overall rent by"], "$150.50");
  // and it can be unsaid
  await post("/house/rent", "zan", { rent: "" });
  assert.equal(house.rent.get(), null);

  // whoever lives in the house is offered by name where the post is logged, a guest among them, each once
  assert.deepEqual(house.rooms.residents(), ["Dee Marsh", "Ada Quill", "Bo Reed", "Cy Vane"]);
  const board = await read("/house");
  assert.deepEqual([...board.match(/<datalist id="residents">([\s\S]*?)<\/datalist>/)[1].matchAll(/<option value="([^"]+)">/g)].map((found) => found[1]), ["Dee Marsh", "Ada Quill", "Bo Reed", "Cy Vane"]);

  // a room is taken off the map by whoever presses for it, and the others are as they were
  assert.equal((await post(`/house/rooms/${west}/remove`, "petra")).status, 404);
  assert.equal(sentTo(await post(`/house/rooms/${west}/remove`, "lillian")), "/house/map?said=removed#lower");
  assert.equal(house.rooms.byId(west), undefined);
  assert.equal(count("house_rooms"), 3);
  assert.deepEqual([house.rooms.byId(east).residents, house.rooms.byId(east).rent], ["Ada Quill, Bo Reed*", 125000]);
});

test("nothing of the house is read by anyone but the admins, wherever else names are offered or searched for", async () => {
  // who lives where, and what they pay, is on no page a member can reach
  for (const path of ["/corpus", "/stream", "/account", "/search?q=Quill", "/suggest.json"]) {
    const response = await get(path, "mira");
    if (response.status !== 200) continue;
    assert.doesNotMatch(await response.text(), /Ada Quill|Cy Vane|Lease to June|East room/, path);
  }
});

test("switched off, the house is not there for anyone, and what was kept of it stays where it is", async () => {
  const kept = ["house_events", "house_board", "house_rooms"].map(count);
  assert.ok(kept.every((n) => n > 0));
  const port = await freePort();
  const at = `http://127.0.0.1:${port}`;
  const off = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: scratch, PUBLIC_URL: "", LATEX: "off", PACE: "off", HOUSE: "off" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((ready, fail) => {
      off.once("error", fail);
      off.once("exit", (code) => fail(new Error(`the server stopped early (${code})`)));
      off.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
    });
    const ask = (path, fields) =>
      fetch(at + path, {
        redirect: "manual",
        headers: { Cookie: people.lillian.cookie, ...(fields && { Origin: at }) },
        ...(fields && { method: "POST", body: new URLSearchParams({ ...fields, _csrf: people.lillian.csrf }) }),
      });
    for (const path of ["/house", "/house/map"]) assert.equal((await ask(path)).status, 404, path);
    assert.equal((await ask("/house/board", { kind: "alert", body: "Said to nobody" })).status, 404);
    const menu = await (await ask("/corpus")).text();
    assert.doesNotMatch(menu, /href="\/house"|House Management/);
    assert.match(menu, /<a href="\/invitations"\s*>Member Log<\/a>\s*<a href="\/stream"\s*>Stream<\/a>/);
  } finally {
    off.removeAllListeners("exit");
    const gone = new Promise((done) => off.once("exit", done));
    off.kill();
    await gone;
  }
  assert.deepEqual(["house_events", "house_board", "house_rooms"].map(count), kept);
});
