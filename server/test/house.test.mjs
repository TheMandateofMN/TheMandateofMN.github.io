/*
 * The house: its calendar, the board beside it, the log of the tasks that
 * have been done and the map of its rooms.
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
    ["lorelei", "Lorelei Tern", "admin"],
    ["zak", "Zak Hurst", "admin"],
    ["mira", "Mira Okafor", "member"],
    ["petra", "Petra Vance", "member"],
  ]) {
    const id = users.create({ username, name, role, shell: "core", passwordHash: await auth.hashPassword(`${username}-password`) });
    const token = auth.createSession(id);
    people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  }
  users.setMain(people.lorelei.id);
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

const read = async (path, who = "lorelei") => (await get(path, who)).text();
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
  assert.deepEqual([house.monthName("2026-12"), house.dayName("2026-12-09"), house.dayInFull("2026-12-09")], ["December 2026", "9 Dec", "Wednesday, December 9"]);
  assert.equal(house.dayInFull("2027-01-09"), "Saturday, January 9");
  // how far it is from one day to another, as an entry is carried in the calendar
  assert.deepEqual([house.daysBetween("2026-12-09", "2026-12-23"), house.daysBetween("2026-12-31", "2027-01-01"), house.daysBetween("2028-03-01", "2028-02-28"), house.daysBetween("2026-12-09", "2026-12-09")], [14, 1, -2, 0]);
  assert.deepEqual(["18:30", "09:00", "00:05", "12:00"].map(house.timeName), ["6:30 pm", "9 am", "12:05 am", "12 pm"]);
  // when something starts and when it ends, the half of the day said once where it is the same for both
  assert.deepEqual(
    [["18:30", "20:00"], ["11:00", "13:00"], ["09:00", null], [null, "10:00"], ["09:00", "09:45"]].map(([from, to]) => house.timeRange(from, to)),
    ["6:30 – 8 pm", "11 am – 1 pm", "9 am", "", "9 – 9:45 am"]
  );
  // the day it is at the house at a moment that was kept, which is not always the day it is in Greenwich
  assert.deepEqual([house.dayAt("2026-12-01T03:00:00.000Z", "America/Los_Angeles"), house.dayAt("2026-12-01T03:00:00.000Z", "UTC")], ["2026-11-30", "2026-12-01"]);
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

  // a custom one comes round every so many days, weeks or months
  const custom = (every, unit, rest = {}) => ({ day: "2026-12-03", repeats: "custom", repeat_every: every, repeat_unit: unit, until: null, ...rest });
  assert.deepEqual(on(custom(3, "day"), "2026-12-01", "2026-12-14"), ["2026-12-03", "2026-12-06", "2026-12-09", "2026-12-12"]);
  assert.deepEqual(on(custom(3, "day"), "2027-03-01", "2027-03-07"), ["2027-03-03", "2027-03-06"], "found far ahead without walking there");
  assert.deepEqual(on(custom(3, "week"), "2026-12-01", "2027-01-31"), ["2026-12-03", "2026-12-24", "2027-01-14"]);
  assert.deepEqual(on(custom(2, "month"), "2026-12-01", "2027-06-30"), ["2026-12-03", "2027-02-03", "2027-04-03", "2027-06-03"]);
  assert.deepEqual(on(custom(2, "month", { until: "2027-03-01" }), "2026-12-01", "2027-06-30"), ["2026-12-03", "2027-02-03"]);
  // (what was not said of one is every week, and no number makes it never come round or never stop being reckoned)
  assert.deepEqual(on(custom(null, null), "2026-12-01", "2026-12-20"), ["2026-12-03", "2026-12-10", "2026-12-17"]);
  assert.deepEqual(on(custom(0, "day"), "2026-12-01", "2026-12-05"), ["2026-12-03", "2026-12-04", "2026-12-05"]);
  assert.deepEqual(
    [{ repeats: null }, { repeats: "weekly" }, custom(1, "month"), custom(3, "day"), custom(2, "week")].map(house.repeatName),
    ["", "every week", "every month", "every 3 days", "every 2 weeks"]
  );
});

test("the types an entry can be, and what the board's parts are called; a type from before is shown as the one it became", () => {
  assert.deepEqual(house.KINDS.map(([, name]) => name), ["Event (BG)", "Event (Other)", "Cleaning", "Trash", "Maintenance", "Other"]);
  assert.deepEqual(["event", "event-other", "trash", "outage", "feast", null].map(house.kindOf), ["event", "event-other", "trash", "maintenance", "other", "other"]);
  assert.equal(house.REPEATS.at(-1)[1], "Custom");
  // what is pinned comes first, then the post, then the tasks
  assert.deepEqual(Object.entries(house.BOARD).map(([kind, part]) => [kind, part.name]), [["alert", "Pinned"], ["mail", "Mail"], ["task", "Tasks"]]);
});

test("the tasks that have been done are logged month by month, the latest month first, and within a month from the first to the last", () => {
  const done = (id, done_at) => ({ id, body: `Task ${id}`, tag: "house", done_at });
  const log = house.taskLog([done(1, "2026-12-20T12:00:00.000Z"), done(2, "2026-01-05T12:00:00.000Z"), done(3, "2026-12-02T12:00:00.000Z"), done(4, "2026-12-02T09:00:00.000Z"), done(5, "2025-11-30T12:00:00.000Z")]);
  assert.deepEqual(log.map(({ month, name, items }) => [month, name, items.map((item) => item.id)]), [
    ["2026-12", "December 2026", [4, 3, 1]],
    ["2026-01", "January 2026", [2]],
    ["2025-11", "November 2025", [5]],
  ]);
  assert.deepEqual(log[0].items.map((item) => item.day), ["2026-12-02", "2026-12-02", "2026-12-20"]);
  assert.deepEqual(house.taskLog([]), []);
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
  assert.deepEqual(house.reckoning(rooms, 500000, null), { overall: 500000, paid: 215050, short: 284950, bills: null, utilities: 16000, lacking: null });
  assert.deepEqual(house.reckoning(rooms, 200000, null).short, -15050, "over what the house costs");
  assert.deepEqual(house.reckoning(rooms, null, null), { overall: null, paid: 215050, short: null, bills: null, utilities: 16000, lacking: null });
  assert.deepEqual(house.reckoning([], null, null), { overall: null, paid: 0, short: null, bills: null, utilities: 0, lacking: null });
  // the bills of the whole house are set against what the rooms pay towards them, as the rent is
  assert.deepEqual(house.reckoning(rooms, null, 24000), { overall: null, paid: 215050, short: null, bills: 24000, utilities: 16000, lacking: 8000 });
  assert.deepEqual([house.reckoning(rooms, null, 16000).lacking, house.reckoning(rooms, null, 15000).lacking], [0, -1000]);
});

/* ------------------------------------------------------------- the pages */

test("the house is the admins' to keep: to a member, to a sub-admin and to someone signed out it is not there", async () => {
  const pages = ["/house", "/house/overview", "/house/map", "/house/tasks", "/house/events/new"];
  for (const path of pages) assert.equal(sentTo(await get(path)), `/login?next=${encodeURIComponent(path)}`);
  for (const who of ["mira", "petra"]) {
    for (const path of pages) assert.equal((await get(path, who)).status, 404, `${who} ${path}`);
    assert.equal((await post("/house/events", who, { title: "A party", day: "2026-12-12" })).status, 404);
    assert.equal((await post("/house/board", who, { kind: "alert", body: "Not hers to say" })).status, 404);
    assert.equal((await post("/house/rooms", who, { floor: "main", name: "A room" })).status, 404);
    assert.equal((await post("/house/rent", who, { rent: "1" })).status, 404);
    assert.equal((await post("/house/utilities", who, { utilities: "1" })).status, 404);
    assert.equal((await post("/house/events/1/move", who, { day: "2026-12-12" })).status, 404);
    assert.doesNotMatch(await read("/corpus", who), /href="\/house"/);
  }
  assert.deepEqual(["house_events", "house_board", "house_rooms"].map(count), [0, 0, 0]);

  // an admin has it in the menu, between the Member Log and Stream; the main admin is one admin among them here
  for (const who of ["lorelei", "zak"]) {
    const page = await get("/house", who);
    assert.equal(page.status, 200);
    const said = await page.text();
    assert.match(said, /<a href="\/invitations"\s*>Member Log<\/a>\s*<a href="\/house" aria-current="page">House Management<\/a>\s*<a href="\/stream"\s*>Stream<\/a>/);
    assert.match(said, /<h1 class="page-title page-title--house">House Management<\/h1>/);
  }
  // nothing is changed without the page's token
  assert.equal((await post("/house/events", "zak", { title: "A party", day: "2026-12-12" }, { csrf: false })).status, 403);
  assert.equal(count("house_events"), 0);
});

test("the forum puts nothing in the house: no room, no name, no sum, nothing on the calendar or the board", async () => {
  const page = await read("/house?m=2026-12");
  assert.doesNotMatch(page, /class="cal__events"|class="pin /);
  // a part of the board with nothing on it says nothing of that: its name stands over what it is added to with
  assert.doesNotMatch(page, /board__none|Nothing pinned|No mail|Nothing to fix/);
  for (const kind of ["alert", "mail", "task"]) assert.match(page, new RegExp(`<h3 class="board__name" id="${kind}-title">[\\s\\S]*?</h3>\\s*<form class="board__add" method="post" action="/house/board">`), kind);
  const log = await read("/house/tasks");
  // the log with nothing in it says so under its name, small and at the left, and the way back stands at the foot of the page
  assert.match(log, /<div class="task-log task-log--bare">\s*<h1 class="page-title page-title--house">Task Log<\/h1>\s*<p class="empty task-log__none">Nothing has been fixed yet\.<\/p>\s*<p class="page-foot"><a class="button button--quiet button--small" href="\/house#task">Return to House Management<\/a><\/p>\s*<\/div>/);
  assert.doesNotMatch(log, /is kept here/);
  const map = await read("/house/map");
  // the four floors, from the top, each with no room on it
  assert.deepEqual([...map.matchAll(/<h2 class="section-title" id="(\w+)-title">([^<]+)<\/h2>/g)].map((found) => found[2]), ["Upper", "Main", "Lower", "Basement", "Break even"]);
  assert.equal(map.match(/<p class="floor__none">None<\/p>/g).length, 4);
  assert.doesNotMatch(map, /class="members members--log rooms"|Short of|Over the total/);
  assert.match(map, /<input id="overall" name="rent" value=""/);
  assert.match(map, /<input id="bills" name="utilities" value=""/);
  assert.equal(house.bills.get(), null);
});

test("the calendar is a month of days, with what happens at the house on each; an entry is created, changed and taken out", async () => {
  const month = await read("/house?m=2026-12");
  assert.match(month, /<strong class="cal__month">December 2026<\/strong>/);
  assert.equal(month.match(/<td class="cal__day[^"]*" data-day="/g).length, 35);
  assert.match(month, /<td class="cal__day is-out" data-day="2026-11-29">/);
  assert.match(month, /<a href="\/house\?m=2026-11" title="The month before"/);
  assert.match(month, /<a href="\/house\?m=2027-01" title="The month after"/);
  // there are no tabs over it and no key under it: every entry is shown, in the colour of its type
  assert.doesNotMatch(month, /cal__tabs|cal__key|show=|Inner layer|Outer layer/);
  // a month that is not one is this month, and the page is there all the same
  assert.equal((await get("/house?m=2026-19&show=everything", "lorelei")).status, 200);

  // an entry is made in a box over the calendar, shut until it is asked for; the button leads, with no script, to a page of its own
  // (from a month that is not this one, the page begins on the first of the month that was being looked at)
  assert.match(month, /<a class="button button--quiet button--small" href="\/house\/events\/new(\?day=2026-12-01)?" data-create>Create event<\/a>/);
  assert.match(await read("/house?m=2031-05"), /<a class="button button--quiet button--small" href="\/house\/events\/new\?day=2031-05-01" data-create>Create event<\/a>/);
  const box = month.match(/<dialog class="event-box" id="create" aria-labelledby="create-title" data-add\s*>[\s\S]*?<\/dialog>/)[0];
  assert.match(box, /<h2 class="event-box__title" id="create-title">Create event<\/h2>/);
  const labels = (form) => [...form.matchAll(/<label for="[^"]+">([^<]+)<\/label>/g)].map((found) => found[1]);
  assert.deepEqual(labels(box), ["Title", "Day", "Start", "End", "Type", "Repeats", "Every", "Until", "Link", "Description"]);
  assert.deepEqual(
    [...box.match(/<select id="event-kind" name="kind">([\s\S]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)].map((found) => [found[1], found[2]]),
    [["event", "Event (BG)"], ["event-other", "Event (Other)"], ["cleaning", "Cleaning"], ["trash", "Trash"], ["maintenance", "Maintenance"], ["other", "Other"]]
  );
  assert.deepEqual(
    [...box.match(/<select id="event-repeats" name="repeats" data-repeats>([\s\S]*?)<\/select>/)[1].matchAll(/<option value="[^"]*"[^>]*>([^<]+)<\/option>/g)].map((found) => found[1]),
    ["Does not repeat", "Every week", "Every two weeks", "Every month", "Custom"]
  );
  assert.match(box, /<p class="hint">Sign-up page for outer layer events<\/p>/);
  // whom it is for is not asked
  assert.doesNotMatch(box, /name="layer"|>For</);
  const fresh = await read("/house/events/new?day=2026-12-24");
  assert.match(fresh, /<h1 class="page-title">Create event<\/h1>/);
  assert.match(fresh, /<form class="form house-form" method="post" action="\/house\/events\?m=2026-12">/);
  assert.match(fresh, /name="day" type="date" value="2026-12-24"/);
  assert.deepEqual(labels(fresh), labels(box));

  const add = (fields) => post("/house/events?m=2026-12", "lorelei", fields);
  // what cannot be kept is said, and what was typed is still in the box, which is open as the page arrives
  for (const [fields, why] of [
    [{ title: "", day: "2026-12-12" }, /Give it a title\./],
    [{ title: "A cleaning", day: "2026-02-30" }, /Choose the day it is on\./],
    [{ title: "A cleaning", day: "2026-12-12", time: "25:00" }, /That time could not be read\./],
    [{ title: "A cleaning", day: "2026-12-12", time: "10:00", end_time: "noon" }, /That time could not be read\./],
    [{ title: "A cleaning", day: "2026-12-12", end_time: "11:00" }, /Say when it starts as well as when it ends\./],
    [{ title: "A cleaning", day: "2026-12-12", time: "10:00", end_time: "10:00" }, /It has to end after it starts\./],
    [{ title: "A cleaning", day: "2026-12-12", kind: "feast" }, /That could not be read\./],
    [{ title: "A cleaning", day: "2026-12-12", repeats: "hourly" }, /That could not be read\./],
    [{ title: "A cleaning", day: "2026-12-12", repeats: "custom", repeat_every: "0", repeat_unit: "day" }, /a number from 1 to 99/],
    [{ title: "A cleaning", day: "2026-12-12", repeats: "custom", repeat_every: "2", repeat_unit: "year" }, /every so many days, weeks or months/],
    [{ title: "A cleaning", day: "2026-12-12", until: "2026-12-20" }, /only something that repeats has one/],
    [{ title: "A cleaning", day: "2026-12-12", repeats: "weekly", until: "2026-12-01" }, /has to be a day after its first/],
    [{ title: "A salon", day: "2026-12-12", link: "javascript:alert(1)" }, /A link begins with https:\/\//],
  ]) {
    const refused = await add(fields);
    assert.equal(refused.status, 422, JSON.stringify(fields));
    const said = await refused.text();
    assert.match(said, why);
    assert.match(said, /<dialog class="event-box" id="create" aria-labelledby="create-title" data-add open>/);
    if (fields.title) assert.match(said, new RegExp(`name="title" value="${fields.title}"`));
  }
  assert.equal(count("house_events"), 0);

  assert.equal(sentTo(await add({ title: "Deep clean of the kitchen", day: "2026-12-12", time: "10:00", kind: "cleaning", repeats: "biweekly" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Bins out", day: "2026-12-01", kind: "trash", repeats: "weekly", until: "2026-12-15" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Water off <till noon>", day: "2026-12-15", time: "09:00", kind: "maintenance", note: "The whole street." })), "/house?m=2026-12");
  // an event starts and ends; whom it is for is no longer read, whatever is sent
  assert.equal(sentTo(await add({ title: "Reading night", day: "2026-12-18", time: "19:30", end_time: "21:00", layer: "inner" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Winter salon", day: "2027-01-09", time: "18:00", kind: "event-other", link: "https://example.org/salon" })), "/house?m=2027-01");
  // one that repeats as is said of it alone, every third day; what is typed beside another way of repeating is not kept
  assert.equal(sentTo(await add({ title: "Water the garden", day: "2026-12-20", kind: "other", repeats: "custom", repeat_every: "3", repeat_unit: "day", until: "2026-12-27" })), "/house?m=2026-12");
  assert.equal(sentTo(await add({ title: "Rent is due", day: "2026-12-02", kind: "other", repeats: "monthly", repeat_every: "5", repeat_unit: "day" })), "/house?m=2026-12");
  assert.equal(count("house_events"), 7);
  const kept = (title) => db.prepare("SELECT * FROM house_events WHERE title = ?").get(title);
  assert.deepEqual([kept("Reading night").time, kept("Reading night").end_time, kept("Reading night").kind, kept("Reading night").layer], ["19:30", "21:00", "event", null]);
  assert.deepEqual([kept("Water the garden").repeats, kept("Water the garden").repeat_every, kept("Water the garden").repeat_unit], ["custom", 3, "day"]);
  assert.deepEqual([kept("Rent is due").repeats, kept("Rent is due").repeat_every, kept("Rent is due").repeat_unit], ["monthly", null, null]);

  const day = (page, date) => page.match(new RegExp(`<td class="cal__day[^"]*" data-day="${date}">([\\s\\S]*?)</td>`))[1];
  const titles = (cell) => [...cell.matchAll(/<a\s+href="\/house\/events\/\d+"[\s\S]*?>([\s\S]*?)<\/a\s*>/g)].map((found) => found[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
  const december = await read("/house?m=2026-12");
  // what repeats is on every day it comes round to, and no later than its last; what has no time comes before what has
  assert.deepEqual(titles(day(december, "2026-12-01")), ["Bins out"]);
  assert.deepEqual(titles(day(december, "2026-12-15")), ["Bins out", "9 am Water off &lt;till noon&gt;"]);
  assert.deepEqual(titles(day(december, "2026-12-22")), []);
  assert.deepEqual(titles(day(december, "2026-12-12")), ["10 am Deep clean of the kitchen"]);
  assert.deepEqual(titles(day(december, "2026-12-26")), ["Water the garden", "10 am Deep clean of the kitchen"]);
  assert.deepEqual(titles(day(december, "2026-12-18")), ["7:30 – 9 pm Reading night"]);
  for (const date of ["2026-12-20", "2026-12-23"]) assert.deepEqual(titles(day(december, date)), ["Water the garden"], date);
  for (const date of ["2026-12-21", "2026-12-29"]) assert.deepEqual(titles(day(december, date)), [], date);
  // each is marked with the type it is, which is what gives it its colour
  assert.match(day(december, "2026-12-15"), /<li\s+class="cal__event cal__event--maintenance"\s+data-event="\d+"\s/);
  assert.match(day(december, "2026-12-18"), /<li\s+class="cal__event cal__event--event"\s+data-event="\d+"\s/);
  assert.match(day(december, "2026-12-01"), /<li\s+class="cal__event cal__event--trash"\s+data-event="\d+"\s/);
  // each says of itself what is shown of it when it is pressed, before its form is gone to: what it is, when, its type, how
  // it comes round, and what is noted of it; and nothing of what it has not
  const entry = (cell, title) => cell.match(new RegExp(`<li\\s+class="cal__event[^"]*"\\s+data-event="\\d+"\\s+data-title="${title}"[^>]*>`))[0];
  const said = (tag) => Object.fromEntries([...tag.matchAll(/data-(title|when|kind|again|note|link)="([^"]*)"/g)].map((found) => [found[1], found[2]]));
  assert.deepEqual(said(entry(day(december, "2026-12-15"), "Bins out")), { title: "Bins out", when: "Tuesday, December 15", kind: "Trash", again: "every week" });
  assert.deepEqual(said(entry(day(december, "2026-12-15"), "Water off &lt;till noon&gt;")), {
    title: "Water off &lt;till noon&gt;",
    when: "Tuesday, December 15, 9 am",
    kind: "Maintenance",
    note: "The whole street.",
  });
  assert.deepEqual(said(entry(day(december, "2026-12-18"), "Reading night")), { title: "Reading night", when: "Friday, December 18, 7:30 – 9 pm", kind: "Event (BG)" });
  // (the card it is shown on is the script's, and has the way to change it; without the script an entry leads straight to its form)
  const script = await (await fetch(`${base}/static/house.js`)).text();
  assert.match(script, /cal-card/);
  assert.match(script, /"Edit"/);
  assert.doesNotMatch(december, /Winter salon/);
  const january = await read("/house?m=2027-01");
  assert.deepEqual(titles(day(january, "2027-01-09")), ["10 am Deep clean of the kitchen", "6 pm Winter salon"]);
  assert.match(day(january, "2027-01-09"), /<li\s+class="cal__event cal__event--event-other"\s+data-event="\d+"\s/);
  assert.deepEqual(titles(day(january, "2027-01-02")), ["Rent is due"]);
  assert.doesNotMatch(january, /Bins out|Water the garden/);

  // what was put on the calendar before the types were renamed is shown as the type it became, and is kept as it was
  const old = house.events.add({ title: "Power off", day: "2026-12-30", kind: "outage", layer: "outer", by: people.lorelei.id });
  assert.match(day(await read("/house?m=2026-12"), "2026-12-30"), /<li\s+class="cal__event cal__event--maintenance"\s+data-event="\d+"\s/);
  assert.match(await read(`/house/events/${old}`), /<option value="maintenance" selected>Maintenance<\/option>/);
  assert.deepEqual([house.events.byId(old).kind, house.events.byId(old).layer], ["outage", "outer"]);
  // changed, whom it was said to be for stays with it, though that is no longer asked
  assert.equal(sentTo(await post(`/house/events/${old}`, "zak", { title: "Power off", day: "2026-12-30", kind: "maintenance" })), "/house?m=2026-12");
  assert.deepEqual([house.events.byId(old).kind, house.events.byId(old).layer], ["maintenance", "outer"]);
  house.events.remove(old);

  // an entry has a page it is changed on, which says when it is and leads to where people sign up for it
  const salon = db.prepare("SELECT id FROM house_events WHERE title = 'Winter salon'").get().id;
  const page = await read(`/house/events/${salon}`);
  assert.match(page, /<h1 class="page-title">Winter salon<\/h1>/);
  // (the day is said as it is spoken: its name, the month, and which day of it)
  assert.match(page, /<p class="hint house-form__when">\s*Saturday, January 9, 6 pm/);
  assert.match(page, /<a href="https:\/\/example\.org\/salon" rel="noopener noreferrer" target="_blank">Sign-up page<\/a>/);
  assert.match(page, /<option value="event-other" selected>Event \(Other\)<\/option>/);
  assert.match(page, /<a href="\/house" aria-current="true">House Management<\/a>/);
  assert.deepEqual(labels(page), labels(box));
  assert.match(await read(`/house/events/${kept("Water the garden").id}`), /Sunday, December 20 · every 3 days/);
  assert.match(await read(`/house/events/${kept("Reading night").id}`), /Friday, December 18, 7:30 – 9 pm/);
  assert.equal((await get("/house/events/999999", "lorelei")).status, 404);
  assert.equal((await get(`/house/events/${salon}`, "mira")).status, 404);

  // changed, it is what was typed and where it was put; refused, it is as it was
  assert.equal((await post(`/house/events/${salon}`, "zak", { title: "", day: "2027-01-16" })).status, 422);
  assert.equal(house.events.byId(salon).day, "2027-01-09");
  assert.equal(sentTo(await post(`/house/events/${salon}`, "zak", { title: "Midwinter salon", day: "2027-01-16", time: "", kind: "event", link: "" })), "/house?m=2027-01");
  const changed = house.events.byId(salon);
  assert.deepEqual([changed.title, changed.day, changed.time, changed.end_time, changed.kind, changed.link, changed.created_by], ["Midwinter salon", "2027-01-16", null, null, "event", null, people.lorelei.id]);

  // an entry is carried to another day, as it is when it is dragged there in the calendar: it goes to the day it was let
  // go on, and nothing else of it is changed
  const move = (id, fields, who = "zak") => post(`/house/events/${id}/move`, who, fields);
  assert.match(await read("/house?m=2027-01"), /<table class="cal" data-calendar data-month="2027-01">/);
  assert.equal(sentTo(await move(salon, { from: "2027-01-16", day: "2027-01-23" })), "/house?m=2027-01");
  const carried = house.events.byId(salon);
  assert.deepEqual([carried.title, carried.day, carried.until, carried.kind, carried.created_by], ["Midwinter salon", "2027-01-23", null, "event", people.lorelei.id]);
  // (with no day said that it was taken up from, that is the day it is on; and let go where it was, it stays there)
  assert.equal(sentTo(await move(salon, { day: "2027-02-03" })), "/house?m=2027-02");
  assert.equal(house.events.byId(salon).day, "2027-02-03");
  sentTo(await move(salon, { from: "2027-02-03", day: "2027-02-03" }));
  sentTo(await move(salon, { from: "2027-02-03", day: "2027-01-16" }));
  assert.equal(house.events.byId(salon).day, "2027-01-16");
  // something that repeats goes whole: taken up from any day it falls on, every time it comes round is as many days on,
  // and the last of them with it
  const round = house.events.add({ title: "Sweep the yard", day: "2026-12-07", repeats: "weekly", until: "2026-12-28", by: people.lorelei.id });
  assert.deepEqual([...house.events.between("2026-12-01", "2026-12-31").entries()].filter(([, list]) => list.some((each) => each.id === round)).map(([on]) => on).sort(), ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
  const told = await fetch(`${base}/house/events/${round}/move`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: base, Cookie: people.zak.cookie, Accept: "application/json" },
    body: new URLSearchParams({ _csrf: people.zak.csrf, from: "2026-12-21", day: "2026-12-23" }),
  });
  assert.equal(told.status, 200);
  assert.deepEqual(await told.json(), { ok: true, day: "2026-12-09" });
  assert.deepEqual([house.events.byId(round).day, house.events.byId(round).until, house.events.byId(round).repeats], ["2026-12-09", "2026-12-30", "weekly"]);
  assert.deepEqual([...house.events.between("2026-12-01", "2026-12-31").entries()].filter(([, list]) => list.some((each) => each.id === round)).map(([on]) => on).sort(), ["2026-12-09", "2026-12-16", "2026-12-23", "2026-12-30"]);
  // a day that is no day is refused, and so is anyone who does not keep the house, or who has not the page's token
  for (const fields of [{ day: "" }, { day: "2026-02-30" }, { from: "yesterday", day: "2026-12-10" }]) assert.equal((await move(round, fields)).status, 400);
  assert.equal((await move(round, { day: "2026-12-10" }, "mira")).status, 404);
  assert.equal((await post(`/house/events/${round}/move`, "zak", { day: "2026-12-10" }, { csrf: false })).status, 403);
  assert.equal((await move(999999, { day: "2026-12-10" })).status, 404);
  assert.equal(house.events.byId(round).day, "2026-12-09");
  house.events.remove(round);

  // taken out by whoever presses for it, and nothing else goes with it
  assert.equal((await post(`/house/events/${salon}/remove`, "mira")).status, 404);
  assert.equal(sentTo(await post(`/house/events/${salon}/remove`, "zak")), "/house?m=2027-01");
  assert.equal(house.events.byId(salon), undefined);
  assert.equal(count("house_events"), 6);
  assert.equal((await post(`/house/events/${salon}/remove`, "zak")).status, 404);
});

test("the board beside the calendar keeps what is pinned, the post, with whom it is for, and what is to be mended, with its floor", async () => {
  const pin = (fields, who = "lorelei") => post("/house/board", who, fields);
  assert.equal((await pin({ kind: "mail", tag: "", body: "A parcel" })).status, 422, "the post is for someone");
  assert.equal((await pin({ kind: "task", tag: "lower", body: "" })).status, 422);
  assert.equal((await pin({ kind: "task", tag: "attic", body: "Mend the stair" })).status, 422, "a task is on a floor there is");
  assert.equal((await pin({ kind: "alert", body: "" })).status, 422);
  assert.equal((await pin({ kind: "gossip", body: "Something" })).status, 400);
  assert.equal(count("house_board"), 0);

  // the post can be for someone who lives here or for any other name, and need say nothing more; each parcel is an entry of its own
  assert.equal(sentTo(await pin({ kind: "mail", tag: "Ada Quill", body: "Two parcels", m: "2027-01" })), "/house?m=2027-01#mail");
  assert.equal(sentTo(await pin({ kind: "mail", tag: "A <neighbour>", body: "" })), "/house#mail");
  assert.equal(sentTo(await pin({ kind: "mail", tag: "Ada Quill", body: "" })), "/house#mail");
  assert.equal(sentTo(await pin({ kind: "task", tag: "basement", body: "Leak under the sink" }, "zak")), "/house#task");
  assert.equal(sentTo(await pin({ kind: "task", tag: "house", body: "Repaint the hall" })), "/house#task");
  assert.equal(sentTo(await pin({ kind: "alert", tag: "ignored", body: "The front door sticks" })), "/house#alert");
  assert.equal(count("house_board"), 6);
  assert.equal(db.prepare("SELECT tag FROM house_board WHERE kind = 'alert'").get().tag, null);

  const part = (page, kind) => page.match(new RegExp(`<section class="board__part board__part--${kind}" id="${kind}"[\\s\\S]*?</section>`))[0];
  const entries = (section) => [...section.matchAll(/<li class="pin pin--\w+[^"]*">[\s\S]*?<\/li>/g)].map((found) => found[0]);
  const plain = (markup) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const words = (section) => entries(section).map((entry) => plain(entry.match(/<p class="pin__words">([\s\S]*?)<\/p>/)[1]));
  // what can be done with an entry, in the order it stands in
  const acts = (entry) => [...entry.match(/<span class="pin__acts">([\s\S]*?)<\/span>\s*(?:<details|<\/div>)/)[1].matchAll(/<button[^>]*>\s*([^<]+?)\s*<\/button>/g)].map((found) => found[1]);
  let page = await read("/house");
  assert.match(page, /<aside class="board" aria-labelledby="board-title">\s*<h2 class="board__title" id="board-title">Bulletin board<\/h2>/);
  // what is pinned is at the top of the board, before the post, and the tasks are last
  assert.deepEqual([...page.matchAll(/<section class="board__part board__part--(\w+)"/g)].map((found) => found[1]), ["alert", "mail", "task"]);
  assert.deepEqual([...page.matchAll(/<h3 class="board__name" id="\w+-title"><svg[\s\S]*?<\/svg><span>([^<]+)<\/span>/g)].map((found) => found[1]), ["Pinned", "Mail", "Tasks"]);
  // the latest is first; each part says how many there are on it
  assert.deepEqual(words(part(page, "mail")), ["Ada Quill", "A &lt;neighbour&gt;", "Ada Quill Two parcels"]);
  assert.deepEqual(words(part(page, "task")), ["Repaint the hall Whole house", "Leak under the sink Basement"]);
  assert.deepEqual(words(part(page, "alert")), ["The front door sticks"]);
  assert.match(part(page, "mail"), /<span class="board__count">3<\/span>/);
  assert.match(part(page, "task"), /<span class="pin__tag">Basement<\/span>/);
  // the post says the day it came; a task and what is pinned do not
  assert.equal(part(page, "mail").match(/<span class="pin__when">\d{1,2} \w{3}<\/span>/g).length, 3);
  assert.doesNotMatch(part(page, "task") + part(page, "alert"), /pin__when/);
  // a parcel is deleted or collected, and a task deleted or fixed, in that order; what is pinned is cleared
  for (const entry of entries(part(page, "mail"))) assert.deepEqual(acts(entry), ["Delete", "Collected"]);
  for (const entry of entries(part(page, "task"))) assert.deepEqual(acts(entry), ["Delete", "Fixed"]);
  assert.deepEqual(acts(entries(part(page, "alert"))[0]), ["Clear"]);
  // what each part is added to with
  assert.match(part(page, "mail"), /<input name="tag" maxlength="60" list="residents" placeholder="Recipient" aria-label="Recipient" autocomplete="off" required \/>\s*<textarea name="body" rows="2" maxlength="300" placeholder="Description" aria-label="Description"><\/textarea>/);
  assert.match(part(page, "alert"), /<input name="body" maxlength="300" placeholder="Message" aria-label="Message" autocomplete="off" required \/>/);
  assert.deepEqual(["alert", "mail", "task"].map((kind) => part(page, kind).match(/<button class="button button--quiet button--small" type="submit">(\w+)<\/button>\s*<\/p>\s*<\/form>\s*(?:<p class="board__log"|<details class="board__past"|<\/section>)/)[1]), ["Post", "Log", "Add"]);
  // and the house itself leads to the map of its rooms
  assert.match(page, /<a class="board__house" href="\/house\/map" title="[^"]+"><svg[\s\S]*?<\/svg><span>House Map<\/span><\/a>/);
  assert.doesNotMatch(page, /House Overview/);

  // the post can be changed once it is logged: what came is said later, or whom it was for is put right
  const parcel = db.prepare("SELECT id FROM house_board WHERE tag = 'Ada Quill' AND body = 'Two parcels'").get().id;
  const bare = db.prepare("SELECT id FROM house_board WHERE tag = 'Ada Quill' AND body = ''").get().id;
  assert.match(part(page, "mail"), new RegExp(`<details class="pin__edit">\\s*<summary>Edit</summary>\\s*<form class="board__add" method="post" action="/house/board/${bare}">`));
  assert.doesNotMatch(part(page, "task") + part(page, "alert"), /pin__edit/);
  assert.equal((await post(`/house/board/${bare}`, "mira", { tag: "Ada Quill", body: "Hers to say?" })).status, 404);
  assert.equal((await post(`/house/board/${bare}`, "lorelei", { tag: "", body: "For nobody" })).status, 422);
  assert.equal(house.board.byId(bare).body, "");
  assert.equal(sentTo(await post(`/house/board/${bare}`, "zak", { tag: "Ada Quill", body: "A long box, by the door", m: "2026-12" })), "/house?m=2026-12#mail");
  const now = house.board.byId(bare);
  assert.deepEqual([now.kind, now.tag, now.body, now.done_at, now.created_by], ["mail", "Ada Quill", "A long box, by the door", null, people.lorelei.id]);
  assert.equal((await post("/house/board/999999", "zak", { tag: "Nobody", body: "" })).status, 404);

  // a parcel that is collected is put behind the board, where it can be put back or deleted; nothing is deleted before that
  assert.equal((await post(`/house/board/${parcel}/done`, "mira", { to: "done" })).status, 404);
  assert.equal(sentTo(await post(`/house/board/${parcel}/done`, "zak", { to: "done", m: "2026-12" })), "/house?m=2026-12#mail");
  assert.ok(house.board.byId(parcel).done_at);
  page = await read("/house");
  assert.deepEqual(words(part(page, "mail").split('<details class="board__past">')[0]), ["Ada Quill A long box, by the door", "A &lt;neighbour&gt;"]);
  assert.match(part(page, "mail"), /<details class="board__past">\s*<summary>Collected \(1\)<\/summary>[\s\S]*Ada Quill[\s\S]*Put back[\s\S]*Delete/);
  assert.equal(sentTo(await post(`/house/board/${parcel}/done`, "zak", { to: "open" })), "/house#mail");
  assert.equal(house.board.byId(parcel).done_at, null);
  assert.equal(count("house_board"), 6);

  // deleted by whoever presses for it, from the board itself, and nothing else goes with it
  assert.equal(sentTo(await post(`/house/board/${parcel}/remove`, "lorelei")), "/house#mail");
  assert.equal(house.board.byId(parcel), undefined);
  assert.equal(count("house_board"), 5);
  assert.equal((await post(`/house/board/${parcel}/done`, "lorelei", { to: "done" })).status, 404);

  // a task that is fixed leaves the board for the log of the tasks, which the board leads to and counts
  const leak = db.prepare("SELECT id FROM house_board WHERE body = 'Leak under the sink'").get().id;
  const hall = db.prepare("SELECT id FROM house_board WHERE body = 'Repaint the hall'").get().id;
  assert.match(part(page, "task"), /<p class="board__log"><a href="\/house\/tasks">Task Log<\/a><\/p>/);
  assert.equal(sentTo(await post(`/house/board/${leak}/done`, "zak", { to: "done" })), "/house#task");
  page = await read("/house");
  assert.deepEqual(words(part(page, "task")), ["Repaint the hall Whole house"]);
  assert.doesNotMatch(part(page, "task"), /board__past|Leak under the sink/);
  assert.match(part(page, "task"), /<p class="board__log"><a href="\/house\/tasks">Task Log<\/a> <span class="board__logged">1<\/span><\/p>/);

  // the log sets them out by the month they were done in, the latest month first, each with the day it was done
  db.prepare("UPDATE house_board SET done_at = '2026-01-20T18:00:00.000Z' WHERE id = ?").run(leak);
  const older = house.board.add({ kind: "task", tag: "upper", body: "Oil the hinges", by: people.zak.id });
  const first = house.board.add({ kind: "task", tag: "outside", body: "Clear the gutters", by: people.zak.id });
  db.prepare("UPDATE house_board SET done_at = '2026-12-04T18:00:00.000Z' WHERE id = ?").run(older);
  db.prepare("UPDATE house_board SET done_at = '2026-12-02T18:00:00.000Z' WHERE id = ?").run(first);
  let log = await read("/house/tasks");
  assert.match(log, /<div class="task-log">\s*<h1 class="page-title page-title--house">Task Log<\/h1>/);
  assert.doesNotMatch(log, /task-log--bare|task-log__none|Nothing has been fixed yet/);
  assert.match(log, /<a href="\/house" aria-current="true">House Management<\/a>/);
  const logged = (markup) =>
    [...markup.matchAll(/<section class="task-log__month"[\s\S]*?<\/section>/g)].map((found) => [
      found[0].match(/<h2 class="section-title" id="m[\d-]+-title">([^<]+)<\/h2>/)[1],
      [...found[0].matchAll(/<span class="task-log__when">([^<]+)<\/span>\s*<span class="task-log__words">([\s\S]*?)<\/span>\s*<span class="pin__acts">/g)].map((each) => `${each[1]}: ${plain(each[2])}`),
    ]);
  assert.deepEqual(logged(log), [
    ["December 2026", ["2 Dec: Clear the gutters Outside", "4 Dec: Oil the hinges Upper"]],
    ["January 2026", ["20 Jan: Leak under the sink Basement"]],
  ]);
  // the post and what was pinned are not in it
  assert.doesNotMatch(log, /Ada Quill|front door/);

  // from the log a task is put back on the board, or deleted, and the log is where one is returned to
  assert.equal(sentTo(await post(`/house/board/${older}/done`, "lorelei", { to: "open", back: "tasks" })), "/house/tasks");
  assert.equal(house.board.byId(older).done_at, null);
  assert.equal(sentTo(await post(`/house/board/${first}/remove`, "lorelei", { back: "tasks" })), "/house/tasks");
  assert.equal(house.board.byId(first), undefined);
  log = await read("/house/tasks");
  assert.deepEqual(logged(log), [["January 2026", ["20 Jan: Leak under the sink Basement"]]]);
  assert.deepEqual(words(part(await read("/house"), "task")), ["Oil the hinges Upper", "Repaint the hall Whole house"]);
  assert.ok(house.board.byId(hall) && house.board.byId(leak));
});

test("the map of the house is its rooms floor by floor: who lives in each, what they pay, and how the house stands against what it costs", async () => {
  const room = async (floor, name) => {
    assert.equal(sentTo(await post("/house/rooms", "lorelei", { floor, name })), `/house/map#${floor}`);
    return db.prepare("SELECT id FROM house_rooms WHERE floor = ? AND name = ?").get(floor, name).id;
  };
  assert.equal((await post("/house/rooms", "lorelei", { floor: "attic", name: "A room" })).status, 400);
  assert.equal((await post("/house/rooms", "lorelei", { floor: "upper", name: "  " })).status, 422);
  const north = await room("upper", "North room");
  const east = await room("lower", "East room");
  const west = await room("lower", "West room");
  const den = await room("basement", "The <den>");
  assert.equal(count("house_rooms"), 4);

  // a room begins open, with nothing paid and nothing noted
  const fresh = house.rooms.byId(east);
  assert.deepEqual([fresh.residents, fresh.guest, fresh.rent, fresh.utilities, fresh.notes], ["", 0, null, null, ""]);
  let map = await read("/house/map");
  // it is called the House Map, with nothing over its name and nothing said under it, and the way it was reached while it
  // was called the overview still leads to it
  assert.match(map, /<title>House Map[^<]*<\/title>/);
  assert.match(map, /<div class="house-map" data-overview>\s*<h1 class="page-title page-title--house">House Map<\/h1>/);
  assert.doesNotMatch(map, /eyebrow|House Overview|house-map__lead|Type over anything/);
  assert.equal((await get("/house/overview", "lorelei")).status, 200);
  assert.match(map, /placeholder="Room Name"/);
  // between who lives in a room and what they pay is whether they are a guest, which is a box to tick
  assert.deepEqual([...map.match(/<thead>[\s\S]*?<\/thead>/)[0].matchAll(/<th scope="col"[^>]*>(?:<span[^>]*>)?([^<]+)/g)].map((found) => found[1]), ["Room", "Residents", "Guest", "Rent", "Utilities", "Notes", "Actions"]);
  assert.match(map, new RegExp(`<td class="rooms__guest">\\s*<input type="checkbox" form="room-${east}" name="guest" value="1" aria-label="Whoever is in East room is a guest"\\s*/>`));
  assert.match(map, new RegExp(`<input class="cell__input" form="room-${east}" name="residents" value="" aria-label="Who lives in of East room" autocomplete="off" maxlength="200" placeholder="Open" />`));
  assert.match(map, /value="The &lt;den&gt;"/);

  const save = (id, fields, who = "lorelei") => post(`/house/rooms/${id}`, who, fields);
  // who lives there is typed, and whether they are a guest is ticked; a sum is typed as it is said
  assert.equal(sentTo(await save(east, { name: "East room", residents: "Ada Quill, Bo Reed*", rent: "1,250", utilities: "80", notes: "Lease to June." })), "/house/map?said=saved#lower");
  assert.equal(sentTo(await save(den, { name: "The den", residents: "Cy Vane", guest: "1", rent: "$900.50", utilities: "80", notes: "" }, "zak")), "/house/map?said=saved#basement");
  // the upper floor pays nothing here: its sums are left empty, which is not the same as nothing owed
  assert.equal(sentTo(await save(north, { name: "North room", residents: "Dee Marsh", rent: "", utilities: "", notes: "" })), "/house/map?said=saved#upper");
  const kept = house.rooms.byId(east);
  assert.deepEqual([kept.residents, kept.guest, kept.rent, kept.utilities, kept.notes], ["Ada Quill, Bo Reed*", 0, 125000, 8000, "Lease to June."]);
  assert.equal(house.rooms.byId(den).guest, 1);
  assert.deepEqual([house.rooms.byId(den).name, house.rooms.byId(den).rent], ["The den", 90050]);
  assert.deepEqual([house.rooms.byId(north).rent, house.rooms.byId(north).utilities], [null, null]);

  // what cannot be read as a sum is refused, the room is as it was, and what was typed is still in its row
  const refused = await save(den, { name: "The den", residents: "Cy Vane and a friend*", rent: "lots", utilities: "80", notes: "" });
  assert.equal(refused.status, 422);
  const said = await refused.text();
  assert.match(said, /A sum is a number of dollars/);
  assert.match(said, new RegExp(`form="room-${den}" name="rent" value="lots"`));
  assert.match(said, new RegExp(`form="room-${den}" name="residents" value="Cy Vane and a friend\\*"`));
  assert.match(said, new RegExp(`form="room-${den}" name="guest" value="1" aria-label="[^"]+"\\s*/>`), "what was unticked is still unticked in its row");
  assert.deepEqual([house.rooms.byId(den).residents, house.rooms.byId(den).guest, house.rooms.byId(den).rent], ["Cy Vane", 1, 90050]);
  assert.equal((await save(den, { name: "", residents: "Cy Vane", rent: "900", utilities: "", notes: "" })).status, 422);
  assert.equal((await save(999999, { name: "Nowhere" })).status, 404);

  map = await read("/house/map?said=saved");
  assert.match(map, /Saved\./);
  assert.match(map, new RegExp(`form="room-${east}" name="rent" value="1250"`));
  assert.match(map, new RegExp(`form="room-${den}" name="rent" value="900.50"`));
  assert.match(map, new RegExp(`form="room-${den}" name="guest" value="1" aria-label="[^"]+" checked />`));
  assert.equal(map.match(/name="guest" value="1" aria-label="[^"]+" checked \/>/g).length, 1);
  // the rooms stand under their floors, from the top down
  const floors = [...map.matchAll(/<section class="floor" id="(\w+)"[\s\S]*?<\/section>/g)].map((found) => [found[1], [...found[0].matchAll(/name="name" value="([^"]+)" aria-label="Name of/g)].map((each) => each[1])]);
  assert.deepEqual(floors, [["upper", ["North room"]], ["main", []], ["lower", ["East room", "West room"]], ["basement", ["The den"]]]);

  // what the whole house costs is said under the floors, the rent and then the bills: each a total that is typed over, and
  // under it the current amount, which is what the rooms there are come to. Until a total is said the rooms are only added
  // up; said, the page says how far short of it they come
  const sums = (markup) => Object.fromEntries([...markup.matchAll(/<dt>([^<]+)<\/dt>\s*<dd[^>]*>([^<]+)<\/dd>/g)].map((found) => [found[1], found[2]]));
  const group = (page, of) => page.match(new RegExp(`<dl class="reckoning__sums" data-sums="${of}">([\\s\\S]*?)</dl>`))[1];
  assert.deepEqual([...map.match(/<section class="reckoning"[\s\S]*?<\/section>/)[0].matchAll(/<label for="(\w+)">([^<]+)<\/label>/g)].map((found) => [found[1], found[2]]), [["overall", "Total rent, monthly"], ["bills", "Total utilities, monthly"]]);
  assert.doesNotMatch(map, /Overall rent|from the rooms/);
  assert.deepEqual(sums(group(map, "rent")), { "Current amount": "$2,150.50" });
  assert.deepEqual(sums(group(map, "utilities")), { "Current amount": "$160" });
  assert.equal((await post("/house/rent", "lorelei", { rent: "a great deal" })).status, 422);
  assert.equal(house.rent.get(), null);
  assert.equal(sentTo(await post("/house/rent", "lorelei", { rent: "5,000" })), "/house/map?said=saved#reckoning");
  assert.equal(house.rent.get(), 500000);
  map = await read("/house/map");
  assert.match(map, /<input id="overall" name="rent" value="5000"/);
  assert.deepEqual(sums(group(map, "rent")), { "Current amount": "$2,150.50", "Short of the total by": "$2,849.50" });
  assert.deepEqual(sums(group(map, "utilities")), { "Current amount": "$160" }, "the rent says nothing of the bills");
  await post("/house/rent", "zak", { rent: "2150.50" });
  assert.equal(sums(group(await read("/house/map"), "rent"))["Against the total"], "Breaks even");
  await post("/house/rent", "zak", { rent: "2000" });
  assert.equal(sums(group(await read("/house/map"), "rent"))["Over the total by"], "$150.50");
  // and it can be unsaid
  await post("/house/rent", "zak", { rent: "" });
  assert.equal(house.rent.get(), null);

  // the bills of the whole house likewise: a total of their own, kept apart from the rent
  const refusedBills = await post("/house/utilities", "lorelei", { utilities: "some" });
  assert.equal(refusedBills.status, 422);
  assert.match(await refusedBills.text(), /<input id="bills" name="utilities" value="some"/);
  assert.equal(house.bills.get(), null);
  assert.equal(sentTo(await post("/house/utilities", "lorelei", { utilities: "240" })), "/house/map?said=saved#reckoning");
  assert.deepEqual([house.bills.get(), house.rent.get()], [24000, null]);
  map = await read("/house/map");
  assert.match(map, /<input id="bills" name="utilities" value="240"/);
  assert.deepEqual(sums(group(map, "utilities")), { "Current amount": "$160", "Short of the total by": "$80" });
  assert.deepEqual(sums(group(map, "rent")), { "Current amount": "$2,150.50" });
  await post("/house/utilities", "zak", { utilities: "160" });
  assert.equal(sums(group(await read("/house/map"), "utilities"))["Against the total"], "Breaks even");
  await post("/house/utilities", "zak", { utilities: "" });
  assert.equal(house.bills.get(), null);

  // the page saves a row itself as it is typed over, with no button pressed: it asks to be answered as data, and is told how the house now stands
  const typedOver = (path, fields, who = "lorelei") =>
    fetch(base + path, {
      method: "POST",
      redirect: "manual",
      headers: { Origin: base, Cookie: people[who].cookie, Accept: "application/json" },
      body: new URLSearchParams({ ...fields, _csrf: people[who].csrf }),
    });
  assert.match(map, new RegExp(`<form id="room-${east}" method="post" action="/house/rooms/${east}" data-autosave>`));
  assert.match(map, /<form class="reckoning__total" method="post" action="\/house\/rent" data-autosave>/);
  assert.match(map, /<form class="reckoning__total" method="post" action="\/house\/utilities" data-autosave>/);
  let answer = await typedOver(`/house/rooms/${east}`, { name: "East room", residents: "Ada Quill", guest: "1", rent: "1300", utilities: "80", notes: "Lease to June." });
  assert.equal(answer.status, 200);
  assert.match(answer.headers.get("content-type"), /^application\/json/);
  let told = await answer.json();
  assert.equal(told.ok, true);
  assert.deepEqual([sums(told.sums.rent), sums(told.sums.utilities)], [{ "Current amount": "$2,200.50" }, { "Current amount": "$160" }]);
  assert.deepEqual([house.rooms.byId(east).residents, house.rooms.byId(east).guest, house.rooms.byId(east).rent], ["Ada Quill", 1, 130000]);
  // what cannot be kept is said in a word, and the room is as it was
  answer = await typedOver(`/house/rooms/${east}`, { name: "East room", residents: "Ada Quill", rent: "13oo", utilities: "80", notes: "" });
  assert.equal(answer.status, 422);
  assert.deepEqual(await answer.json(), { error: "A sum is a number of dollars, as 1250 or 1,250.50 is." });
  assert.deepEqual([house.rooms.byId(east).guest, house.rooms.byId(east).rent, house.rooms.byId(east).notes], [1, 130000, "Lease to June."]);
  // the cost of the house likewise
  answer = await typedOver("/house/rent", { rent: "2,500" }, "zak");
  assert.equal(answer.status, 200);
  told = await answer.json();
  assert.equal(sums(told.sums.rent)["Short of the total by"], "$299.50");
  assert.equal(house.rent.get(), 250000);
  answer = await typedOver("/house/utilities", { utilities: "150" }, "zak");
  assert.equal(answer.status, 200);
  told = await answer.json();
  assert.deepEqual([sums(told.sums.utilities), sums(told.sums.rent)], [{ "Current amount": "$160", "Over the total by": "$10" }, { "Current amount": "$2,200.50", "Short of the total by": "$299.50" }]);
  assert.equal(house.bills.get(), 15000);
  assert.equal((await typedOver("/house/utilities", { utilities: "plenty" }, "zak")).status, 422);
  assert.equal(house.bills.get(), 15000);
  assert.equal((await typedOver("/house/rent", { rent: "plenty" }, "zak")).status, 422);
  assert.equal(house.rent.get(), 250000);
  // and it is the admins' alone, however it is asked for
  assert.equal((await typedOver(`/house/rooms/${east}`, { name: "Hers" }, "mira")).status, 404);
  await post("/house/rent", "zak", { rent: "" });
  await post("/house/utilities", "zak", { utilities: "" });
  await save(east, { name: "East room", residents: "Ada Quill, Bo Reed*", rent: "1,250", utilities: "80", notes: "Lease to June." });

  // whoever lives in the house is offered by name where the post is logged, a guest among them, each once
  assert.deepEqual(house.rooms.residents(), ["Dee Marsh", "Ada Quill", "Bo Reed", "Cy Vane"]);
  const board = await read("/house");
  assert.deepEqual([...board.match(/<datalist id="residents">([\s\S]*?)<\/datalist>/)[1].matchAll(/<option value="([^"]+)">/g)].map((found) => found[1]), ["Dee Marsh", "Ada Quill", "Bo Reed", "Cy Vane"]);

  // a room is taken off the map by whoever presses for it, and the others are as they were
  assert.equal((await post(`/house/rooms/${west}/remove`, "petra")).status, 404);
  assert.equal(sentTo(await post(`/house/rooms/${west}/remove`, "lorelei")), "/house/map?said=removed#lower");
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
        headers: { Cookie: people.lorelei.cookie, ...(fields && { Origin: at }) },
        ...(fields && { method: "POST", body: new URLSearchParams({ ...fields, _csrf: people.lorelei.csrf }) }),
      });
    for (const path of ["/house", "/house/overview", "/house/map", "/house/tasks", "/house/events/new"]) assert.equal((await ask(path)).status, 404, path);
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
