/*
 * The house: what the admins keep of the place itself. A calendar of what
 * happens there, the events and the plain occasions of a household (a
 * cleaning, the day the bins go out, something being mended); a bulletin
 * board beside it, with whatever is pinned there to be known just now, the
 * post that has come and whom it is for, and the things that are being
 * mended or are meant to be, each with the floor it is on, with a log of
 * those that have been; and an overview of the house, floor by floor: each
 * room, who lives in it, whether they are a guest, and what they pay
 * towards the rent and the bills, set against what the whole house costs.
 *
 * All of it is typed in where it is kept. Nothing of it is written down in
 * the code: no room, no name and no sum.
 */

import { config } from "./config.mjs";
import { db, now, settings } from "./db.mjs";

/* the floors of the house, from the top down */
export const FLOORS = [
  ["upper", "Upper"],
  ["main", "Main"],
  ["lower", "Lower"],
  ["basement", "Basement"],
];

/* where in the house something to be mended is: one of its floors, or all of it, or out of doors */
export const PLACES = [...FLOORS, ["house", "Whole house"], ["outside", "Outside"]];

/*
 * What type of thing an entry in the calendar is. The first is kept as 'event', which is what
 * every event was before there were two kinds of them. Each type has its colour on the calendar
 * (forum.css): the two kinds of event one each, and the plain occasions of the household one
 * between them.
 */
export const KINDS = [
  ["event", "Event (BG)"],
  ["event-other", "Event (Other)"],
  ["cleaning", "Cleaning"],
  ["trash", "Trash"],
  ["maintenance", "Maintenance"],
  ["other", "Other"],
];

/**
 * The type an entry is shown as. What was once called an outage is maintenance, and is kept as
 * it was until it is next saved; anything else that is not a type there is, is "other".
 */
export const kindOf = (kind) => (kind === "outage" ? "maintenance" : KINDS.some(([key]) => key === kind) ? kind : "other");

/*
 * Whom an entry is for: the house itself, or one of the two layers an event is held for. It is
 * no longer asked, or shown: what was said of an entry while it was is kept with it as it was.
 */
export const LAYERS = [
  ["", "House"],
  ["inner", "Inner layer"],
  ["outer", "Outer layer"],
];

/* how an entry comes round again, if it does: the last is every so many days, weeks or months, as is said beside it */
export const REPEATS = [
  ["", "Does not repeat"],
  ["weekly", "Every week"],
  ["biweekly", "Every two weeks"],
  ["monthly", "Every month"],
  ["custom", "Custom"],
];

/* what an entry that repeats as is said of it alone counts in */
export const UNITS = [
  ["day", "days"],
  ["week", "weeks"],
  ["month", "months"],
];

/* the most of them that can lie between one time and the next */
export const MOST_EVERY = 99;

/*
 * The three parts of the board, in the order they stand in: what each is called, what is asked
 * for when it is added to, what the button says that puts one of its entries behind it, and
 * what those put behind are called. A part with nothing on it says nothing of that: its name
 * stands over what it is added to with. What is pinned is kept as 'alert', which is what it was
 * first called.
 */
export const BOARD = {
  alert: { name: "Pinned", tag: null, body: "Message", add: "Post", done: "Clear", past: "Cleared" },
  mail: { name: "Mail", tag: "Recipient", body: "Description", add: "Log", done: "Collected", past: "Collected" },
  task: { name: "Tasks", tag: "Where", body: "What needs fixing, or is to be done", add: "Add", done: "Fixed", past: "Fixed" },
};

export const MOST = { title: 120, note: 2000, link: 500, body: 300, tag: 60, room: 40, residents: 200, notes: 1000 };

/* ------------------------------------------------------------------ days */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n) => String(n).padStart(2, "0");
const stamp = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const dateOf = (day) => {
  const [, y, m, d] = DAY.exec(day);
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
};

/** whether `value` is a day there is, written 2026-12-09 */
export function isDay(value) {
  if (!DAY.test(String(value))) return false;
  const [, y] = DAY.exec(value);
  return Number(y) >= 1970 && Number(y) <= 2200 && stamp(dateOf(value)) === value;
}

/** whether `value` is a month, written 2026-12 */
export const isMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value)) && isDay(`${value}-01`);

/** whether `value` is a time of day, written 18:30 */
export const isTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value));

export function addDays(day, n) {
  const date = dateOf(day);
  date.setUTCDate(date.getUTCDate() + n);
  return stamp(date);
}

/** the month `n` months after `month` */
export function addMonths(month, n) {
  const date = dateOf(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + n);
  return stamp(date).slice(0, 7);
}

const daysIn = (month) => Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8));

/** what day it is at the house, whatever the clock of the machine this runs on says */
export function today(zone = config.houseZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return stamp(new Date());
  }
}

const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

/** "December 2026" */
export const monthName = (month) => MONTH.format(dateOf(`${month}-01`));
/** "9 Dec" */
export const dayName = (day) => SHORT.format(dateOf(day));
/** "Wednesday, December 9": its year is not said, and is in the box the day is chosen in, under it */
export const dayInFull = (day) => LONG.format(dateOf(day));

/** how many days it is from one day to another: fewer than none where the second is the earlier */
export const daysBetween = (from, to) => Math.round((dateOf(to) - dateOf(from)) / 86400000);

/** "6:30 pm", from 18:30 */
export function timeName(time) {
  if (!isTime(time)) return "";
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** when an entry begins and, if that is said, ends: "6:30 pm", "6:30 – 8 pm", "11 am – 1 pm" */
export function timeRange(start, end) {
  if (!isTime(start)) return "";
  if (!isTime(end)) return timeName(start);
  const [from, to] = [timeName(start), timeName(end)];
  // the half of the day is said once where both are in the same one
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} – ${to}`;
}

/** the day it is at the house at a moment that was kept (an ISO time), written 2026-12-09 */
export function dayAt(moment, zone = config.houseZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(moment));
  } catch {
    return String(moment).slice(0, 10);
  }
}

/** how an entry comes round again, in words: "every week", "every 3 days", "" for one that does not */
export function repeatName(event) {
  if (!event.repeats) return "";
  if (event.repeats !== "custom") return (REPEATS.find(([key]) => key === event.repeats)?.[1] ?? "").toLowerCase();
  const every = Math.max(1, Number(event.repeat_every) || 1);
  const unit = UNITS.some(([key]) => key === event.repeat_unit) ? event.repeat_unit : "week";
  return every === 1 ? `every ${unit}` : `every ${every} ${unit}s`;
}

/**
 * A month as it is set out on a calendar: its weeks, each seven days from
 * Sunday, the first and the last filled out with the days of the months
 * either side. Each day is { day, date, out }: `out` says it is of another
 * month.
 */
export function weeksOf(month) {
  const first = `${month}-01`;
  const start = addDays(first, -dateOf(first).getUTCDay());
  const weeks = [];
  for (let day = start; weeks.length === 0 || day.slice(0, 7) === month; ) {
    const week = [];
    for (let i = 0; i < 7; i++, day = addDays(day, 1)) week.push({ day, date: Number(day.slice(8)), out: day.slice(0, 7) !== month });
    weeks.push(week);
  }
  return weeks;
}

/**
 * The days from `from` to `to`, both included, on which an entry falls: the
 * day it is on and, if it comes round again, every time it does, as far as
 * its last day if it has one. An entry of every month keeps to its date, and
 * in a month too short for that falls on the month's last day. One that
 * repeats as is said of it alone comes round every so many days, weeks or
 * months (`repeat_every` of `repeat_unit`).
 */
export function occurrences(event, from, to) {
  if (!event.repeats) return event.day >= from && event.day <= to ? [event.day] : [];
  const last = event.until && event.until < to ? event.until : to;
  const within = (day) => day >= from && day <= last;
  const days = [];
  const custom = event.repeats === "custom";
  const every = custom ? Math.min(MOST_EVERY, Math.max(1, Math.trunc(Number(event.repeat_every)) || 1)) : 1;
  const unit = custom ? (UNITS.some(([key]) => key === event.repeat_unit) ? event.repeat_unit : "week") : null;
  if (event.repeats === "monthly" || unit === "month") {
    const date = Number(event.day.slice(8));
    for (let month = event.day.slice(0, 7), n = 0; `${month}-01` <= last && n < 2400; month = addMonths(month, every), n++) {
      const day = `${month}-${pad(Math.min(date, daysIn(month)))}`;
      if (within(day)) days.push(day);
    }
    return days;
  }
  const step = custom ? (unit === "day" ? every : 7 * every) : event.repeats === "biweekly" ? 14 : 7;
  // from the first time it falls on or after `from`, without walking there a week at a time
  let day = event.day;
  if (day < from) {
    const gap = Math.round((dateOf(from) - dateOf(day)) / 86400000);
    day = addDays(day, Math.ceil(gap / step) * step);
  }
  for (; day <= last; day = addDays(day, step)) days.push(day);
  return days;
}

/* ----------------------------------------------------------------- money */

/**
 * A sum as it was typed ("1,250", "$1250.50"), in cents: null for nothing
 * typed, and undefined for what cannot be read as a sum.
 */
export function readMoney(typed) {
  const text = String(typed ?? "").replace(/[\s$,]/g, "");
  if (!text) return null;
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return undefined;
  return Math.round(Number(text) * 100);
}

/** a sum in cents as it is shown: "$1,250", or "$1,250.50" where there are cents */
export function money(cents) {
  if (cents === null || cents === undefined) return "";
  const whole = Math.trunc(Math.abs(cents) / 100).toLocaleString("en-US");
  const part = Math.abs(cents) % 100;
  return `${cents < 0 ? "−" : ""}$${whole}${part ? `.${pad(part)}` : ""}`;
}

/** a sum in cents as it is typed over: "1250", or "1250.50" */
export const moneyTyped = (cents) => (cents === null || cents === undefined ? "" : (cents / 100).toFixed(cents % 100 ? 2 : 0));

/**
 * Who lives in a room, from what was typed there ("Ann, Bo*" or "Ann and
 * Bo"): each { name, guest }, a guest being whoever has a * after their name.
 */
export const residentsOf = (typed) =>
  String(typed || "")
    .split(/\s*(?:,|&|\band\b|\/|\n)\s*/i)
    .map((each) => each.trim())
    .filter(Boolean)
    .map((each) => ({ name: each.replace(/\s*\*+$/, "").trim(), guest: /\*$/.test(each) }))
    .filter((each) => each.name);

/* ------------------------------------------------------------- what is kept */

export const events = {
  add: ({ day, time = null, endTime = null, title, kind = "event", layer = null, repeats = null, every = null, unit = null, until = null, link = null, note = null, by = null }) =>
    Number(
      db
        .prepare(
          `INSERT INTO house_events (day, time, end_time, title, kind, layer, repeats, repeat_every, repeat_unit, until, link, note, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(day, time, endTime, title, kind, layer, repeats, every, unit, until, link, note, by, now()).lastInsertRowid
    ),
  byId: (id) => db.prepare("SELECT * FROM house_events WHERE id = ?").get(id),
  /** whom an entry is for is no longer asked, and is not changed here: what was said of it stays as it was kept */
  update: (id, { day, time = null, endTime = null, title, kind, repeats = null, every = null, unit = null, until = null, link = null, note = null }) =>
    db
      .prepare(
        `UPDATE house_events SET day = ?, time = ?, end_time = ?, title = ?, kind = ?, repeats = ?, repeat_every = ?, repeat_unit = ?,
           until = ?, link = ?, note = ? WHERE id = ?`
      )
      .run(day, time, endTime, title, kind, repeats, every, unit, until, link, note, id),
  /**
   * Carried to another day, as it is when it is dragged there in the calendar: `days` later, or
   * earlier where that is fewer than none. Something that repeats goes whole, every time it comes
   * round as many days on, and its last day with it; nothing else of it is changed.
   */
  move(id, days) {
    const event = events.byId(id);
    if (!event || !days) return;
    db.prepare("UPDATE house_events SET day = ?, until = ? WHERE id = ?").run(addDays(event.day, days), event.until ? addDays(event.until, days) : null, id);
  },
  /** taken out of the calendar by whoever pressed for it: one entry, with every time it comes round */
  remove: (id) => db.prepare("DELETE FROM house_events WHERE id = ?").run(id),
  /**
   * What falls on each day from `from` to `to`, by day: the entries of that day, those with no
   * time first and the rest by the clock. With `layer`, only those for it ("house" for those
   * that are for neither layer).
   */
  between(from, to, layer = null) {
    const rows = db
      .prepare(
        `SELECT * FROM house_events
         WHERE (repeats IS NULL AND day BETWEEN ? AND ?) OR (repeats IS NOT NULL AND day <= ? AND (until IS NULL OR until >= ?))
         ORDER BY id`
      )
      .all(from, to, to, from)
      .filter((event) => layer === null || (event.layer || "house") === layer);
    const byDay = new Map();
    for (const event of rows) {
      for (const day of occurrences(event, from, to)) {
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(event);
      }
    }
    for (const list of byDay.values()) list.sort((a, b) => (a.time || "").localeCompare(b.time || "") || a.id - b.id);
    return byDay;
  },
};

export const board = {
  add: ({ kind, body = "", tag = null, by = null }) =>
    Number(
      db
        .prepare("INSERT INTO house_board (kind, body, tag, created_by, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(kind, body, tag, by, now()).lastInsertRowid
    ),
  byId: (id) => db.prepare("SELECT * FROM house_board WHERE id = ?").get(id),
  /** what is on one part of the board now, the latest first */
  open: (kind) => db.prepare("SELECT * FROM house_board WHERE kind = ? AND done_at IS NULL ORDER BY id DESC").all(kind),
  /** what has been put behind it, the latest to be so first */
  past: (kind, limit = 30) =>
    db.prepare("SELECT * FROM house_board WHERE kind = ? AND done_at IS NOT NULL ORDER BY done_at DESC, id DESC LIMIT ?").all(kind, limit),
  /** what is said of an entry, changed after it was put up: whom the post is for and what it is, and the like */
  update: (id, { body = "", tag = null }) => db.prepare("UPDATE house_board SET body = ?, tag = ? WHERE id = ?").run(body, tag, id),
  /** every entry of one part that has been put behind it, from the first to be so to the last: what the log of the tasks is made of */
  everyPast: (kind) => db.prepare("SELECT * FROM house_board WHERE kind = ? AND done_at IS NOT NULL ORDER BY done_at, id").all(kind),
  /** how many of one part have been put behind it */
  countPast: (kind) => db.prepare("SELECT COUNT(*) AS n FROM house_board WHERE kind = ? AND done_at IS NOT NULL").get(kind).n,
  /** puts an entry behind the board (a parcel collected, a thing mended, what was pinned taken down), or back on it */
  setDone: (id, on) => db.prepare("UPDATE house_board SET done_at = ? WHERE id = ?").run(on ? now() : null, id),
  remove: (id) => db.prepare("DELETE FROM house_board WHERE id = ?").run(id),
};

export const rooms = {
  /** every room, floor by floor in the order they were added */
  all: () => db.prepare("SELECT * FROM house_rooms ORDER BY position, id").all(),
  byId: (id) => db.prepare("SELECT * FROM house_rooms WHERE id = ?").get(id),
  add: ({ floor, name }) =>
    Number(
      db
        .prepare(
          `INSERT INTO house_rooms (floor, name, position, updated_at)
           VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM house_rooms), ?)`
        )
        .run(floor, name, now()).lastInsertRowid
    ),
  update: (id, { name, residents, guest = false, rent, utilities, notes }) =>
    db
      .prepare("UPDATE house_rooms SET name = ?, residents = ?, guest = ?, rent = ?, utilities = ?, notes = ?, updated_at = ? WHERE id = ?")
      .run(name, residents, guest ? 1 : 0, rent, utilities, notes, now(), id),
  remove: (id) => db.prepare("DELETE FROM house_rooms WHERE id = ?").run(id),
  /** everyone who lives in the house, by name, as the map has them: whom the post can be for */
  residents: () => [
    ...new Set(
      rooms
        .all()
        .flatMap((room) => residentsOf(room.residents))
        .map((each) => each.name)
    ),
  ],
};

/** what the whole house costs a month, in cents: null until it has been said */
export const rent = {
  get: () => {
    const kept = settings.get("house_rent");
    return kept === null || kept === "" ? null : Number(kept);
  },
  set: (cents) => settings.set("house_rent", cents === null ? "" : String(cents)),
};

/** what the bills of the whole house come to a month, in cents: null until it has been said */
export const bills = {
  get: () => {
    const kept = settings.get("house_utilities");
    return kept === null || kept === "" ? null : Number(kept);
  },
  set: (cents) => settings.set("house_utilities", cents === null ? "" : String(cents)),
};

/**
 * How the house stands against what it costs: what the whole costs in rent
 * (`overall`) and what the rooms there are pay towards it between them
 * (`paid`), and how far short of it they come (`short`, which is negative
 * where they are over; null until the cost has been said); and the same of
 * the bills: what they come to (`bills`), what the rooms pay towards them
 * (`utilities`), and how far short that is (`lacking`).
 */
export function reckoning(list = rooms.all(), overall = rent.get(), owed = bills.get()) {
  const sum = (key) => list.reduce((total, room) => total + (room[key] || 0), 0);
  const [paid, utilities] = [sum("rent"), sum("utilities")];
  return { overall, paid, short: overall === null ? null : overall - paid, bills: owed, utilities, lacking: owed === null ? null : owed - utilities };
}

/**
 * The tasks that have been done, as their log sets them out: month by month, the latest month
 * first, and within a month from the first of them to be done to the last. Each month is
 * { month, name, items }, and each item has `day`, the day it was done on at the house.
 */
export function taskLog(list = board.everyPast("task")) {
  const months = new Map();
  for (const item of list) {
    const day = dayAt(item.done_at);
    const month = day.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push({ ...item, day });
  }
  return [...months.keys()]
    .sort()
    .reverse()
    .map((month) => ({ month, name: isMonth(month) ? monthName(month) : month, items: months.get(month).sort((a, b) => a.day.localeCompare(b.day) || a.done_at.localeCompare(b.done_at) || a.id - b.id) }));
}
