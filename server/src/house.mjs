/*
 * The house: what the admins keep of the place itself. A calendar of what
 * happens there, the events and the plain occasions of a household (a
 * cleaning, the day the bins go out, the water being off); a bulletin board
 * beside it, with the post that has come and whom it is for, the things
 * that are being mended or are meant to be, each with the floor it is on,
 * and whatever is to be known just now; and a map of the house, floor by
 * floor: each room, who lives in it, and what they pay towards the rent and
 * the bills, set against what the whole house costs.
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

/* what sort of thing an entry in the calendar is */
export const KINDS = [
  ["event", "Event"],
  ["cleaning", "Cleaning"],
  ["trash", "Trash"],
  ["outage", "Outage"],
  ["other", "Other"],
];

/* whom an entry is for: the house itself, or one of the two layers an event is held for */
export const LAYERS = [
  ["", "House"],
  ["inner", "Inner layer"],
  ["outer", "Outer layer"],
];

/* how an entry comes round again, if it does */
export const REPEATS = [
  ["", "Does not repeat"],
  ["weekly", "Every week"],
  ["biweekly", "Every two weeks"],
  ["monthly", "Every month"],
];

/*
 * The three parts of the board: what each is called, what is asked for when it is added to, what
 * the button says that puts one of its entries behind it, and what those put behind are called.
 */
export const BOARD = {
  mail: { name: "Mail", tag: "For whom", body: "What came (optional)", add: "Log", done: "Collected", past: "Collected" },
  task: { name: "Tasks", tag: "Where", body: "What needs fixing, or is to be done", add: "Add", done: "Done", past: "Done" },
  alert: { name: "Alerts", tag: null, body: "What everyone should know", add: "Post", done: "Clear", past: "Cleared" },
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
const LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "December 2026" */
export const monthName = (month) => MONTH.format(dateOf(`${month}-01`));
/** "9 Dec" */
export const dayName = (day) => SHORT.format(dateOf(day));
/** "Wednesday 9 December 2026" */
export const dayInFull = (day) => LONG.format(dateOf(day)).replace(",", "");

/** "6:30 pm", from 18:30 */
export function timeName(time) {
  if (!isTime(time)) return "";
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "am" : "pm"}`;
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
 * in a month too short for that falls on the month's last day.
 */
export function occurrences(event, from, to) {
  if (!event.repeats) return event.day >= from && event.day <= to ? [event.day] : [];
  const last = event.until && event.until < to ? event.until : to;
  const within = (day) => day >= from && day <= last;
  const days = [];
  if (event.repeats === "monthly") {
    const date = Number(event.day.slice(8));
    for (let month = event.day.slice(0, 7), n = 0; `${month}-01` <= last && n < 2400; month = addMonths(month, 1), n++) {
      const day = `${month}-${pad(Math.min(date, daysIn(month)))}`;
      if (within(day)) days.push(day);
    }
    return days;
  }
  const step = event.repeats === "biweekly" ? 14 : 7;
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
  add: ({ day, time = null, title, kind = "event", layer = null, repeats = null, until = null, link = null, note = null, by = null }) =>
    Number(
      db
        .prepare(
          `INSERT INTO house_events (day, time, title, kind, layer, repeats, until, link, note, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(day, time, title, kind, layer, repeats, until, link, note, by, now()).lastInsertRowid
    ),
  byId: (id) => db.prepare("SELECT * FROM house_events WHERE id = ?").get(id),
  update: (id, { day, time = null, title, kind, layer = null, repeats = null, until = null, link = null, note = null }) =>
    db
      .prepare("UPDATE house_events SET day = ?, time = ?, title = ?, kind = ?, layer = ?, repeats = ?, until = ?, link = ?, note = ? WHERE id = ?")
      .run(day, time, title, kind, layer, repeats, until, link, note, id),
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
  /** puts an entry behind the board (a parcel collected, a thing mended, an alert over), or back on it */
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
  update: (id, { name, residents, rent, utilities, notes }) =>
    db
      .prepare("UPDATE house_rooms SET name = ?, residents = ?, rent = ?, utilities = ?, notes = ?, updated_at = ? WHERE id = ?")
      .run(name, residents, rent, utilities, notes, now(), id),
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

/**
 * How the house stands against what it costs: what the rooms pay in rent
 * and towards the bills between them, what the whole costs, and how far
 * short of that the rent comes (`short`, which is negative where it is over;
 * null until the cost has been said).
 */
export function reckoning(list = rooms.all(), overall = rent.get()) {
  const sum = (key) => list.reduce((total, room) => total + (room[key] || 0), 0);
  const paid = sum("rent");
  return { overall, paid, utilities: sum("utilities"), short: overall === null ? null : overall - paid };
}
