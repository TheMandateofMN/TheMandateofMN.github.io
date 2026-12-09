/*
 * The house (src/house.mjs): the page its calendar and its board are kept
 * on, the page an entry of the calendar is changed on, and the map of its
 * rooms. All of it is the admins', and to anyone else is not there: who
 * lives where and what they pay is nobody else's to read.
 */

import { config } from "./config.mjs";
import { admins, field, form, NOT_FOUND, numericId, text } from "./gate.mjs";
import { addMonths, BOARD, board, events, FLOORS, isDay, isMonth, isTime, KINDS, LAYERS, MOST, PLACES, readMoney, reckoning, rent, REPEATS, rooms, today, weeksOf } from "./house.mjs";
import { HttpError, redirect, send } from "./http.mjs";
import { eventPage, housePage, mapPage } from "./views-house.mjs";

/** a gate: the admins, while the house is kept here at all */
function keepers(ctx) {
  if (!config.house) throw new HttpError(404, NOT_FOUND);
  return admins(ctx);
}

const one = (list, value) => list.some(([key]) => key === value);

/* which of the calendar's entries are shown: all of them, those of the house alone, or those for one of the layers */
const SHOWS = ["all", "house", "inner", "outer"];

/** what a form says of an entry in the calendar: its values as they were typed, and why they cannot be kept, if they cannot */
function readEvent(ctx) {
  const typed = {
    title: field(ctx, "title").replace(/\s+/g, " "),
    day: field(ctx, "day"),
    time: field(ctx, "time"),
    kind: field(ctx, "kind") || "event",
    layer: field(ctx, "layer"),
    repeats: field(ctx, "repeats"),
    until: field(ctx, "until"),
    link: field(ctx, "link"),
    note: text(ctx, "note").trim(),
  };
  const error = !typed.title
    ? "Say what it is."
    : typed.title.length > MOST.title
      ? `Keep what it is called under ${MOST.title} characters.`
      : !isDay(typed.day)
        ? "Choose the day it is on."
        : typed.time && !isTime(typed.time)
          ? "That time could not be read."
          : !one(KINDS, typed.kind) || !one(LAYERS, typed.layer) || !one(REPEATS, typed.repeats)
            ? "That could not be read."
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
    kind: typed.kind,
    layer: typed.layer || null,
    repeats: typed.repeats || null,
    until: typed.until || null,
    link: typed.link || null,
    note: typed.note || null,
  };
  return { typed, values, error };
}

/** the calendar and the board, for the month and the layer the address asks for */
function houseView(ctx, extra = {}) {
  const query = ctx.url.searchParams;
  const now = today();
  const month = isMonth(query.get("m")) ? query.get("m") : now.slice(0, 7);
  const show = SHOWS.includes(query.get("show")) ? query.get("show") : "all";
  const weeks = weeksOf(month);
  const [from, to] = [weeks[0][0].day, weeks.at(-1)[6].day];
  return housePage({
    session: ctx.session,
    month,
    show,
    weeks,
    today: now,
    byDay: events.between(from, to, show === "all" ? null : show),
    board: Object.fromEntries(Object.keys(BOARD).map((kind) => [kind, { open: board.open(kind), past: board.past(kind) }])),
    residents: rooms.residents(),
    months: { before: addMonths(month, -1), after: addMonths(month, 1), now: now.slice(0, 7) },
    ...extra,
  });
}

/** back to the calendar, at the month a day is in */
const toMonth = (ctx, day, hash = "") => redirect(ctx.res, `/house?m=${day.slice(0, 7)}${hash}`);

const mapView = (ctx, extra = {}) => {
  const list = rooms.all();
  return mapPage({ session: ctx.session, rooms: list, reckoning: reckoning(list), ...extra });
};

export function houseRoutes(router) {
  router.get("/house", keepers, (ctx) => send(ctx.res, 200, houseView(ctx)));

  /* ---------------------------------------------------------- calendar */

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

  router.post("/house/events/:id/remove", keepers, form, (ctx) => {
    const found = eventAsked(ctx);
    events.remove(found.id);
    toMonth(ctx, found.day);
  });

  /* ------------------------------------------------------------- board */

  /** back to the board, at the part that was changed, in whichever month was being looked at */
  const toBoard = (ctx, kind) => {
    const month = field(ctx, "m");
    redirect(ctx.res, `/house${isMonth(month) ? `?m=${month}` : ""}#${kind}`);
  };

  router.post("/house/board", keepers, form, (ctx) => {
    const kind = field(ctx, "kind");
    if (!Object.hasOwn(BOARD, kind)) throw new HttpError(400, "That could not be read.");
    const body = field(ctx, "body").replace(/\s+/g, " ");
    const tag = field(ctx, "tag").replace(/\s+/g, " ");
    // the post is for someone, and may be nothing more than that; a task is on a floor, or is of the whole house; an alert is its words
    const error =
      body.length > MOST.body || tag.length > MOST.tag
        ? "That is too long to keep."
        : kind === "mail"
          ? !tag && "Say whom it is for."
          : kind === "task"
            ? !body
              ? "Say what needs doing."
              : !one(PLACES, tag) && "Choose where it is."
            : !body && "Say what is to be known.";
    if (error) throw new HttpError(422, error);
    board.add({ kind, body, tag: kind === "alert" ? null : tag, by: ctx.session.user.id });
    toBoard(ctx, kind);
  });

  const pinned = (ctx) => {
    const found = board.byId(numericId(ctx.params.id));
    if (!found) throw new HttpError(404, "That is no longer on the board.");
    return found;
  };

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

  /* --------------------------------------------------------------- map */

  router.get("/house/map", keepers, (ctx) => send(ctx.res, 200, mapView(ctx, { said: { saved: "Saved.", removed: "The room is off the map." }[ctx.url.searchParams.get("said")] })));

  router.post("/house/rooms", keepers, form, (ctx) => {
    const floor = field(ctx, "floor");
    const name = field(ctx, "name").replace(/\s+/g, " ");
    if (!one(FLOORS, floor)) throw new HttpError(400, "That could not be read.");
    if (!name || name.length > MOST.room) return send(ctx.res, 422, mapView(ctx, { error: name ? `Keep a room's name under ${MOST.room} characters.` : "Give the room a name." }));
    rooms.add({ floor, name });
    redirect(ctx.res, `/house/map#${floor}`);
  });

  const roomAsked = (ctx) => {
    const found = rooms.byId(numericId(ctx.params.id));
    if (!found) throw new HttpError(404, "That room is no longer on the map.");
    return found;
  };

  router.post("/house/rooms/:id", keepers, form, (ctx) => {
    const found = roomAsked(ctx);
    const name = field(ctx, "name").replace(/\s+/g, " ");
    const residents = field(ctx, "residents").replace(/\s+/g, " ");
    const notes = text(ctx, "notes").trim();
    const [paid, bills] = [readMoney(field(ctx, "rent")), readMoney(field(ctx, "utilities"))];
    const error = !name
      ? "A room has a name."
      : name.length > MOST.room || residents.length > MOST.residents || notes.length > MOST.notes
        ? "That is too long to keep."
        : paid === undefined || bills === undefined
          ? "A sum is a number of dollars, as 1250 or 1,250.50 is."
          : null;
    // what was typed is shown again in its row, so that nothing of it is lost
    if (error) return send(ctx.res, 422, mapView(ctx, { error, typed: { id: found.id, name, residents, rent: field(ctx, "rent"), utilities: field(ctx, "utilities"), notes } }));
    rooms.update(found.id, { name, residents, rent: paid, utilities: bills, notes });
    redirect(ctx.res, `/house/map?said=saved#${found.floor}`);
  });

  router.post("/house/rooms/:id/remove", keepers, form, (ctx) => {
    const found = roomAsked(ctx);
    rooms.remove(found.id);
    redirect(ctx.res, `/house/map?said=removed#${found.floor}`);
  });

  /** what the whole house costs a month */
  router.post("/house/rent", keepers, form, (ctx) => {
    const cents = readMoney(field(ctx, "rent"));
    if (cents === undefined) return send(ctx.res, 422, mapView(ctx, { error: "A sum is a number of dollars, as 1250 or 1,250.50 is.", typedRent: field(ctx, "rent") }));
    rent.set(cents);
    redirect(ctx.res, "/house/map?said=saved#reckoning");
  });
}
