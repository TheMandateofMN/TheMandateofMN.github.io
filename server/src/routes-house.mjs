/*
 * The house (src/house.mjs): the page its calendar and its board are kept
 * on, the page an entry of the calendar is made or changed on, the log of
 * the tasks that have been done, and the map of its rooms. All of it
 * is the admins', and to anyone else is not there: who lives where and what
 * they pay is nobody else's to read.
 */

import { config } from "./config.mjs";
import { admins, field, form, NOT_FOUND, numericId, text } from "./gate.mjs";
import { addDays, addMonths, bills, BOARD, board, daysBetween, events, FLOORS, isDay, isMonth, isTime, KINDS, MOST, MOST_EVERY, PLACES, readMoney, reckoning, rent, REPEATS, rooms, taskLog, today, UNITS, weeksOf } from "./house.mjs";
import { HttpError, redirect, send, sendJson, wantsJson } from "./http.mjs";
import { eventPage, housePage, newEventPage, overviewPage, reckoningSums, taskLogPage } from "./views-house.mjs";

/** a gate: the admins, while the house is kept here at all */
function keepers(ctx) {
  if (!config.house) throw new HttpError(404, NOT_FOUND);
  return admins(ctx);
}

const one = (list, value) => list.some(([key]) => key === value);

/** what a form says of an entry in the calendar: its values as they were typed, and why they cannot be kept, if they cannot */
function readEvent(ctx) {
  const typed = {
    title: field(ctx, "title").replace(/\s+/g, " "),
    day: field(ctx, "day"),
    time: field(ctx, "time"),
    end_time: field(ctx, "end_time"),
    kind: field(ctx, "kind") || "event",
    repeats: field(ctx, "repeats"),
    repeat_every: field(ctx, "repeat_every"),
    repeat_unit: field(ctx, "repeat_unit"),
    until: field(ctx, "until"),
    link: field(ctx, "link"),
    note: text(ctx, "note").trim(),
  };
  // only an entry that repeats as is said of it alone says every how many, and of what
  const custom = typed.repeats === "custom";
  const every = /^\d{1,3}$/.test(typed.repeat_every) ? Number(typed.repeat_every) : NaN;
  const error = !typed.title
    ? "Give it a title."
    : typed.title.length > MOST.title
      ? `Keep the title under ${MOST.title} characters.`
      : !isDay(typed.day)
        ? "Choose the day it is on."
        : (typed.time && !isTime(typed.time)) || (typed.end_time && !isTime(typed.end_time))
          ? "That time could not be read."
          : typed.end_time && !typed.time
            ? "Say when it starts as well as when it ends."
            : typed.end_time && typed.end_time <= typed.time
              ? "It has to end after it starts."
              : !one(KINDS, typed.kind) || !one(REPEATS, typed.repeats)
                ? "That could not be read."
                : custom && (!(every >= 1 && every <= MOST_EVERY) || !one(UNITS, typed.repeat_unit))
                  ? `A custom repeat is every so many days, weeks or months: a number from 1 to ${MOST_EVERY}.`
                  : typed.until && (!typed.repeats || !isDay(typed.until) || typed.until < typed.day)
                    ? "The last day it repeats on has to be a day after its first, and only something that repeats has one."
                    : typed.link && !/^https?:\/\/\S+$/i.test(typed.link)
                      ? "A link begins with https://"
                      : typed.link.length > MOST.link || typed.note.length > MOST.note
                        ? "That is too long to keep."
                        : null;
  const values = {
    title: typed.title,
    day: typed.day,
    time: typed.time || null,
    endTime: typed.end_time || null,
    kind: typed.kind,
    repeats: typed.repeats || null,
    every: custom ? every : null,
    unit: custom ? typed.repeat_unit : null,
    until: typed.until || null,
    link: typed.link || null,
    note: typed.note || null,
  };
  return { typed, values, error };
}

/**
 * What a form says of an entry of the board, of one of its three parts: { body, tag, error }.
 * The post is for someone, and may be nothing more than that; a task is on a floor, or is of the
 * whole house; what is pinned is its words.
 */
function readPin(ctx, kind) {
  const body = field(ctx, "body").replace(/\s+/g, " ");
  const tag = field(ctx, "tag").replace(/\s+/g, " ");
  const error =
    body.length > MOST.body || tag.length > MOST.tag
      ? "That is too long to keep."
      : kind === "mail"
        ? !tag && "Say whom it is for."
        : kind === "task"
          ? !body
            ? "Say what needs doing."
            : !one(PLACES, tag) && "Choose where it is."
          : !body && "Say what is to be pinned.";
  return { body, tag: kind === "alert" ? null : tag, error: error || null };
}

/** the calendar and the board, for the month the address asks for */
function houseView(ctx, extra = {}) {
  const query = ctx.url.searchParams;
  const now = today();
  const month = isMonth(query.get("m")) ? query.get("m") : now.slice(0, 7);
  const weeks = weeksOf(month);
  const [from, to] = [weeks[0][0].day, weeks.at(-1)[6].day];
  return housePage({
    session: ctx.session,
    month,
    weeks,
    today: now,
    byDay: events.between(from, to),
    board: Object.fromEntries(
      Object.keys(BOARD).map((kind) => [
        kind,
        // the tasks that are done are kept in a log of their own, and only counted here
        { open: board.open(kind), past: kind === "task" ? [] : board.past(kind), behind: board.countPast(kind) },
      ])
    ),
    residents: rooms.residents(),
    months: { before: addMonths(month, -1), after: addMonths(month, 1), now: now.slice(0, 7) },
    ...extra,
  });
}

/** back to the calendar, at the month a day is in */
const toMonth = (ctx, day, hash = "") => redirect(ctx.res, `/house?m=${day.slice(0, 7)}${hash}`);

const overviewView = (ctx, extra = {}) => {
  const list = rooms.all();
  return overviewPage({ session: ctx.session, rooms: list, reckoning: reckoning(list), ...extra });
};

/* what is said of a sum that cannot be read */
const NO_SUM = "A sum is a number of dollars, as 1250 or 1,250.50 is.";

export function houseRoutes(router) {
  router.get("/house", keepers, (ctx) => send(ctx.res, 200, houseView(ctx)));

  /* ---------------------------------------------------------- calendar */

  /** an entry is made in a box over the calendar; this is the page it is made on where there is no script to open that */
  router.get("/house/events/new", keepers, (ctx) => {
    const day = ctx.url.searchParams.get("day");
    send(ctx.res, 200, newEventPage({ session: ctx.session, typed: { day: isDay(day) ? day : today() } }));
  });

  router.post("/house/events", keepers, form, (ctx) => {
    const { typed, values, error } = readEvent(ctx);
    if (error) return send(ctx.res, 422, houseView(ctx, { error, typed }));
    events.add({ ...values, by: ctx.session.user.id });
    toMonth(ctx, values.day);
  });

  const eventAsked = (ctx) => {
    const found = events.byId(numericId(ctx.params.id));
    if (!found) throw new HttpError(404, "That is no longer in the calendar.");
    return found;
  };

  router.get("/house/events/:id", keepers, (ctx) => send(ctx.res, 200, eventPage({ session: ctx.session, event: eventAsked(ctx) })));

  router.post("/house/events/:id", keepers, form, (ctx) => {
    const found = eventAsked(ctx);
    const { typed, values, error } = readEvent(ctx);
    if (error) return send(ctx.res, 422, eventPage({ session: ctx.session, event: found, typed, error }));
    events.update(found.id, values);
    toMonth(ctx, values.day);
  });

  /**
   * An entry carried to another day, as it is when it is dragged there in the calendar: `day` is
   * the day it was let go on, and `from` the day it was taken up from, which for something that
   * repeats may be any of the days it comes round on. It goes as many days on as lie between the
   * two, whole: every time it comes round, and its last day with them.
   */
  router.post("/house/events/:id/move", keepers, form, (ctx) => {
    const found = eventAsked(ctx);
    const [from, to] = [field(ctx, "from") || found.day, field(ctx, "day")];
    if (!isDay(from) || !isDay(to)) throw new HttpError(400, "That day could not be read.");
    const days = daysBetween(from, to);
    // (a day that is no day: one before the calendar begins, or after it ends)
    if (!isDay(addDays(found.day, days)) || (found.until && !isDay(addDays(found.until, days)))) throw new HttpError(400, "That day could not be read.");
    events.move(found.id, days);
    if (wantsJson(ctx.req)) return sendJson(ctx.res, 200, { ok: true, day: addDays(found.day, days) });
    toMonth(ctx, to);
  });

  router.post("/house/events/:id/remove", keepers, form, (ctx) => {
    const found = eventAsked(ctx);
    events.remove(found.id);
    toMonth(ctx, found.day);
  });

  /* ------------------------------------------------------------- board */

  /**
   * Back to where the board was changed from: the part of it that was changed, in whichever month
   * was being looked at, or the log of the tasks where it was done from there.
   */
  const toBoard = (ctx, kind) => {
    if (field(ctx, "back") === "tasks") return redirect(ctx.res, "/house/tasks");
    const month = field(ctx, "m");
    redirect(ctx.res, `/house${isMonth(month) ? `?m=${month}` : ""}#${kind}`);
  };

  router.post("/house/board", keepers, form, (ctx) => {
    const kind = field(ctx, "kind");
    if (!Object.hasOwn(BOARD, kind)) throw new HttpError(400, "That could not be read.");
    const { body, tag, error } = readPin(ctx, kind);
    if (error) throw new HttpError(422, error);
    board.add({ kind, body, tag, by: ctx.session.user.id });
    toBoard(ctx, kind);
  });

  const pinned = (ctx) => {
    const found = board.byId(numericId(ctx.params.id));
    if (!found) throw new HttpError(404, "That is no longer on the board.");
    return found;
  };

  /** what is said of an entry, changed after it was put up: a parcel that was logged is given its description */
  router.post("/house/board/:id", keepers, form, (ctx) => {
    const found = pinned(ctx);
    const { body, tag, error } = readPin(ctx, found.kind);
    if (error) throw new HttpError(422, error);
    board.update(found.id, { body, tag });
    toBoard(ctx, found.kind);
  });

  router.post("/house/board/:id/done", keepers, form, (ctx) => {
    const found = pinned(ctx);
    board.setDone(found.id, field(ctx, "to") !== "open");
    toBoard(ctx, found.kind);
  });

  router.post("/house/board/:id/remove", keepers, form, (ctx) => {
    const found = pinned(ctx);
    board.remove(found.id);
    toBoard(ctx, found.kind);
  });

  /** the log of the tasks that have been done, month by month */
  router.get("/house/tasks", keepers, (ctx) => send(ctx.res, 200, taskLogPage({ session: ctx.session, months: taskLog() })));

  /* --------------------------------------------------------------- map */

  const SAID = { saved: "Saved.", removed: "The room is taken off." };
  const overview = (ctx) => send(ctx.res, 200, overviewView(ctx, { said: SAID[ctx.url.searchParams.get("said")] }));
  router.get("/house/map", keepers, overview);
  // it was for a while called the overview, and the way there may still be remembered
  router.get("/house/overview", keepers, overview);

  router.post("/house/rooms", keepers, form, (ctx) => {
    const floor = field(ctx, "floor");
    const name = field(ctx, "name").replace(/\s+/g, " ");
    if (!one(FLOORS, floor)) throw new HttpError(400, "That could not be read.");
    if (!name || name.length > MOST.room) return send(ctx.res, 422, overviewView(ctx, { error: name ? `Keep a room's name under ${MOST.room} characters.` : "Give the room a name." }));
    rooms.add({ floor, name });
    redirect(ctx.res, `/house/map#${floor}`);
  });

  const roomAsked = (ctx) => {
    const found = rooms.byId(numericId(ctx.params.id));
    if (!found) throw new HttpError(404, "That room is no longer here.");
    return found;
  };

  /** what the page says once something of it has been saved as it was typed: that it was, and how the house now stands */
  const saved = (ctx) => {
    const now = reckoning();
    sendJson(ctx.res, 200, { ok: true, sums: { rent: String(reckoningSums(now, "rent")), utilities: String(reckoningSums(now, "utilities")) } });
  };

  /**
   * A room's row, saved: by its Save button, or by the page itself as soon as something in the
   * row has been typed over (public/house.js), which asks to be answered in JSON.
   */
  router.post("/house/rooms/:id", keepers, form, (ctx) => {
    const found = roomAsked(ctx);
    const json = wantsJson(ctx.req);
    const name = field(ctx, "name").replace(/\s+/g, " ");
    const residents = field(ctx, "residents").replace(/\s+/g, " ");
    const notes = text(ctx, "notes").trim();
    const guest = field(ctx, "guest") === "1";
    const [paid, bills] = [readMoney(field(ctx, "rent")), readMoney(field(ctx, "utilities"))];
    const error = !name
      ? "A room has a name."
      : name.length > MOST.room || residents.length > MOST.residents || notes.length > MOST.notes
        ? "That is too long to keep."
        : paid === undefined || bills === undefined
          ? NO_SUM
          : null;
    if (error && json) return sendJson(ctx.res, 422, { error });
    // what was typed is shown again in its row, so that nothing of it is lost
    if (error) return send(ctx.res, 422, overviewView(ctx, { error, typed: { id: found.id, name, residents, guest, rent: field(ctx, "rent"), utilities: field(ctx, "utilities"), notes } }));
    rooms.update(found.id, { name, residents, guest, rent: paid, utilities: bills, notes });
    if (json) return saved(ctx);
    redirect(ctx.res, `/house/map?said=saved#${found.floor}`);
  });

  router.post("/house/rooms/:id/remove", keepers, form, (ctx) => {
    const found = roomAsked(ctx);
    rooms.remove(found.id);
    redirect(ctx.res, `/house/map?said=removed#${found.floor}`);
  });

  /** what the whole house costs a month */
  router.post("/house/rent", keepers, form, (ctx) => {
    const json = wantsJson(ctx.req);
    const cents = readMoney(field(ctx, "rent"));
    if (cents === undefined) return json ? sendJson(ctx.res, 422, { error: NO_SUM }) : send(ctx.res, 422, overviewView(ctx, { error: NO_SUM, typedRent: field(ctx, "rent") }));
    rent.set(cents);
    if (json) return saved(ctx);
    redirect(ctx.res, "/house/map?said=saved#reckoning");
  });

  /** what the bills of the whole house come to a month */
  router.post("/house/utilities", keepers, form, (ctx) => {
    const json = wantsJson(ctx.req);
    const cents = readMoney(field(ctx, "utilities"));
    if (cents === undefined)
      return json ? sendJson(ctx.res, 422, { error: NO_SUM }) : send(ctx.res, 422, overviewView(ctx, { error: NO_SUM, typedBills: field(ctx, "utilities") }));
    bills.set(cents);
    if (json) return saved(ctx);
    redirect(ctx.res, "/house/map?said=saved#reckoning");
  });
}
