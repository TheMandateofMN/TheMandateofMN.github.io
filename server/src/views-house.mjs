/*
 * The pages of the house (src/house.mjs): the calendar with the bulletin
 * board beside it, the pages an entry of the calendar is made and changed
 * on, the log of the tasks that have been done, and the map of the
 * rooms.
 */

import { BOARD, dayInFull, dayName, FLOORS, kindOf, KINDS, money, moneyTyped, monthName, MOST, MOST_EVERY, PLACES, repeatName, REPEATS, timeRange, UNITS } from "./house.mjs";
import { csrfField, html, notice, page, raw } from "./views.mjs";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const nameOf = (list, key) => list.find(([each]) => each === (key || ""))?.[1] ?? "";

/* the small pictures of the board: a pin, a letterbox, a hammer, and the house its map is of */
const drawn = (paths) => html`<svg class="board__glyph" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${raw(paths)}</svg>`;
const GLYPHS = {
  mail: drawn('<path d="M4 18.5v-7a4 4 0 0 1 8 0v7zM12 11.5a4 4 0 0 1 8 0v7h-8" /><path d="M8 18.5v2.5M15.5 11.5V6h3v2h-3" />'),
  task: drawn('<path d="M5 8.5 9.5 4h6l-2.5 2.5 2 2-3 3-2-2z" /><path d="m11 10.5 8.5 8.5" />'),
  alert: drawn('<path d="M9 4.5h6l-.9 5 3.4 4H6.5l3.4-4z" /><path d="M12 13.5v7" />'),
  house: drawn('<path d="M4 11.5 12 4.5l8 7" /><path d="M6.5 10v9.5h11V10M10.5 19.5v-5h3v5" />'),
};

/**
 * The fields an entry of the calendar is made of, as a new one is made and as one is changed:
 * `v` is what they begin with. Whom an entry is for is not asked. When it is, is the time it
 * starts and, if that is wanted, the time it ends. How it comes round again is chosen from a
 * list whose last is "Custom", which is every so many days, weeks or months: what says how
 * many is shown by the page's script only while that is chosen, and the last day only for
 * something that repeats.
 */
const eventFields = (v) => html`
  <label for="event-title">Title</label>
  <input id="event-title" name="title" value="${v.title || ""}" maxlength="${MOST.title}" autocomplete="off" required />
  <div class="house-form__row house-form__row--when">
    <div>
      <label for="event-day">Day</label>
      <input id="event-day" name="day" type="date" value="${v.day || ""}" required />
    </div>
    <div>
      <label for="event-time">Start</label>
      <input id="event-time" name="time" type="time" value="${v.time || ""}" />
    </div>
    <div>
      <label for="event-end">End</label>
      <input id="event-end" name="end_time" type="time" value="${v.end_time || ""}" />
    </div>
  </div>
  <div class="house-form__row">
    <div>
      <label for="event-kind">Type</label>
      <select id="event-kind" name="kind">
        ${KINDS.map(([key, name]) => html`<option value="${key}" ${key === kindOf(v.kind || "event") && raw("selected")}>${name}</option>`)}
      </select>
    </div>
    <div>
      <label for="event-repeats">Repeats</label>
      <select id="event-repeats" name="repeats" data-repeats>
        ${REPEATS.map(([key, name]) => html`<option value="${key}" ${key === (v.repeats || "") && raw("selected")}>${name}</option>`)}
      </select>
    </div>
  </div>
  <div class="house-form__row" data-repeating>
    <div data-custom>
      <label for="event-every">Every</label>
      <div class="house-form__every">
        <input id="event-every" name="repeat_every" type="number" min="1" max="${MOST_EVERY}" step="1" value="${v.repeat_every || 1}" inputmode="numeric" />
        <select name="repeat_unit" aria-label="Days, weeks or months">
          ${UNITS.map(([key, name]) => html`<option value="${key}" ${key === (v.repeat_unit || "week") && raw("selected")}>${name}</option>`)}
        </select>
      </div>
    </div>
    <div>
      <label for="event-until">Until</label>
      <input id="event-until" name="until" type="date" value="${v.until || ""}" />
    </div>
  </div>
  <label for="event-link">Link</label>
  <input id="event-link" name="link" type="url" value="${v.link || ""}" maxlength="${MOST.link}" placeholder="https://" autocomplete="off" />
  <p class="hint">Sign-up page for outer layer events</p>
  <label for="event-note">Description</label>
  <textarea id="event-note" name="note" rows="2" maxlength="${MOST.note}">${v.note || ""}</textarea>
`;

/**
 * One entry, as a day of the calendar lists it: in the colour of its type. It leads to the page it is
 * changed on. With the page's script it first opens a small box beside it that says what it is (`day` is
 * the day it is listed on, which for something that repeats is one of many), and the way to change it is there.
 */
const listed = (event, day) => {
  const when = timeRange(event.time, event.end_time);
  return html`<li
    class="cal__event cal__event--${kindOf(event.kind)}"
    data-event="${event.id}"
    data-title="${event.title}"
    data-when="${dayInFull(day)}${when && `, ${when}`}"
    data-kind="${nameOf(KINDS, kindOf(event.kind))}"
    ${event.repeats && html`data-again="${repeatName(event)}"`}
    ${event.note && html`data-note="${event.note}"`}
    ${event.link && html`data-link="${event.link}"`}
  >
    <a href="/house/events/${event.id}" title="${[event.title, when, nameOf(KINDS, kindOf(event.kind)), event.note].filter(Boolean).join(" · ")}"
      >${when && html`<span class="cal__time">${when}</span> `}${event.title}</a
    >
  </li>`;
};

/**
 * The house: its calendar, a month at a time, and beside it in the
 * right-hand third the bulletin board. Over the calendar are the way an
 * entry is made and the way from month to month. An entry is made in a box
 * that opens over the calendar, from the button or by pressing a day; with
 * no script the button leads to a page of its own. An entry is carried to
 * another day by dragging it there, and pressed, it says what it is in a
 * small box beside it, from which it is changed (public/house.js). The page's title
 * stands over the calendar, in its column, so that the board begins level
 * with it. `byDay` is what falls on
 * each day shown; `board` is, for each of its parts, what is on it, what
 * has been put behind it and how many those are; `residents` are the names
 * the post can be for. `typed` is an entry that could not be made, with
 * `error` saying why: the box is then open as the page arrives.
 */
export function housePage({ session, month, weeks, today, byDay, board, residents, months, error, typed }) {
  const here = (to) => `/house?m=${to}`;

  const day = (each) =>
    html`<td class="cal__day${each.out && " is-out"}${each.day === today && " is-today"}" data-day="${each.day}">
      <span class="cal__date" ${each.day === today && raw('aria-current="date"')}>${each.date}</span>
      ${byDay.has(each.day) &&
      html`<ul class="cal__events">
        ${byDay.get(each.day).map((event) => listed(event, each.day))}
      </ul>`}
    </td>`;

  /** what is done with an entry of the board: put behind it or brought back, or taken away */
  const act = (item, to, label, extra = "") =>
    html`<form method="post" action="/house/board/${item.id}/${to === "remove" ? "remove" : "done"}">
      ${csrfField(session)} <input type="hidden" name="m" value="${month}" />
      ${to !== "remove" && html`<input type="hidden" name="to" value="${to}" />`}
      <button class="link link--quiet${to === "remove" && " link--danger"}" type="submit" ${raw(extra)}>${label}</button>
    </form>`;
  const remove = (item) => act(item, "remove", "Delete", 'data-confirm="Delete this from the board for good?"');

  /**
   * One entry, in a box of its own: its words, and under them on one line when it was put up
   * (the post alone says so) and what can be done with it. The post can be changed once it is
   * logged, so that what came can be said later: the fields open under it.
   */
  const pinned = (kind) => (item) => {
    const past = Boolean(item.done_at);
    return html`<li class="pin pin--${kind}${past && " is-past"}">
      <p class="pin__words">
        ${kind === "mail" && html`<strong>${item.tag}</strong>${item.body && html`<span class="pin__body">${item.body}</span>`}`}
        ${kind === "task" && html`${item.body} <span class="pin__tag">${nameOf(PLACES, item.tag)}</span>`}
        ${kind === "alert" && item.body}
      </p>
      <div class="pin__foot">
        ${kind === "mail" && html`<span class="pin__when">${dayName(item.created_at.slice(0, 10))}</span>`}
        <span class="pin__acts">
          ${past ? html`${act(item, "open", "Put back")} ${remove(item)}` : html`${kind !== "alert" && remove(item)} ${act(item, "done", BOARD[kind].done)}`}
        </span>
        ${kind === "mail" &&
        !past &&
        html`<details class="pin__edit">
          <summary>Edit</summary>
          <form class="board__add" method="post" action="/house/board/${item.id}">
            ${csrfField(session)} <input type="hidden" name="m" value="${month}" />
            <input name="tag" value="${item.tag}" maxlength="${MOST.tag}" list="residents" placeholder="Recipient" aria-label="Recipient" autocomplete="off" required />
            <textarea name="body" rows="2" maxlength="${MOST.body}" placeholder="Description" aria-label="Description">${item.body}</textarea>
            <p class="board__send"><button class="button button--quiet button--small" type="submit">Save</button></p>
          </form>
        </details>`}
      </div>
    </li>`;
  };

  const part = (kind) => {
    const { name, tag, body, add, past } = BOARD[kind];
    const { open, past: behind } = board[kind];
    return html`<section class="board__part board__part--${kind}" id="${kind}" aria-labelledby="${kind}-title">
      <h3 class="board__name" id="${kind}-title">${GLYPHS[kind]}<span>${name}</span>${open.length > 0 && html`<span class="board__count">${open.length}</span>`}</h3>
      ${/* a part with nothing on it says nothing of that: its name stands over what it is added to with */ ""}
      ${open.length > 0 &&
      html`<ul class="board__list">
        ${open.map(pinned(kind))}
      </ul>`}
      <form class="board__add" method="post" action="/house/board">
        ${csrfField(session)}
        <input type="hidden" name="kind" value="${kind}" />
        <input type="hidden" name="m" value="${month}" />
        ${kind === "mail"
          ? html`<input name="tag" maxlength="${MOST.tag}" list="residents" placeholder="${tag}" aria-label="${tag}" autocomplete="off" required />
              <textarea name="body" rows="2" maxlength="${MOST.body}" placeholder="${body}" aria-label="${body}"></textarea>`
          : html`<input name="body" maxlength="${MOST.body}" placeholder="${body}" aria-label="${body}" autocomplete="off" required />`}
        <p class="board__send">
          ${kind === "task" &&
          html`<select name="tag" aria-label="${tag}">
            ${PLACES.map(([key, floor]) => html`<option value="${key}">${floor}</option>`)}
          </select>`}
          <button class="button button--quiet button--small" type="submit">${add}</button>
        </p>
      </form>
      ${/* the tasks that are done are kept in a log of their own, month by month */ ""}
      ${kind === "task" &&
      html`<p class="board__log"><a href="/house/tasks">Task Log</a>${board.task.behind > 0 && html` <span class="board__logged">${board.task.behind}</span>`}</p>`}
      ${behind.length > 0 &&
      html`<details class="board__past">
        <summary>${past} (${behind.length})</summary>
        <ul class="board__list">
          ${behind.map(pinned(kind))}
        </ul>
      </details>`}
    </section>`;
  };

  return page({
    title: "House Management",
    session,
    width: "house",
    current: "house",
    scripts: ["house"],
    main: html`
      <div class="house">
        <div class="house__calendar">
          <h1 class="page-title page-title--house">House Management</h1>
          <div class="cal__bar">
            <p class="cal__create">
              <a class="button button--quiet button--small" href="/house/events/new${today.slice(0, 7) !== month && `?day=${month}-01`}" data-create>Create event</a>
            </p>
            <p class="cal__months">
              <a href="${here(months.before)}" title="The month before" aria-label="The month before">‹</a>
              <strong class="cal__month">${monthName(month)}</strong>
              <a href="${here(months.after)}" title="The month after" aria-label="The month after">›</a>
              ${month !== months.now && html`<a class="cal__now" href="${here(months.now)}">Today</a>`}
            </p>
          </div>
          <table class="cal" data-calendar data-month="${month}">
            <thead>
              <tr>
                ${WEEKDAYS.map((name) => html`<th scope="col">${name}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${weeks.map((week) => html`<tr>${week.map(day)}</tr>`)}
            </tbody>
          </table>
          ${/* the box an entry is made in, which opens over the calendar: shut until it is asked for, and open as the page
               arrives where what was typed could not be kept */ ""}
          <dialog class="event-box" id="create" aria-labelledby="create-title" data-add ${error && raw("open")}>
            <form class="form house-form" method="post" action="/house/events?m=${month}">
              <h2 class="event-box__title" id="create-title">Create event</h2>
              ${csrfField(session)} ${notice(error)} ${eventFields(typed || { day: today.slice(0, 7) === month ? today : `${month}-01` })}
              <div class="compose__actions">
                <button class="button button--small" type="submit">Create</button>
                <a class="compose__cancel" href="${here(month)}" data-close>Cancel</a>
              </div>
            </form>
          </dialog>
        </div>

        <aside class="board" aria-labelledby="board-title">
          <h2 class="board__title" id="board-title">Bulletin board</h2>
          ${Object.keys(BOARD).map(part)}
          <datalist id="residents">
            ${residents.map((name) => html`<option value="${name}"></option>`)}
          </datalist>
          <p class="board__foot">
            <a class="board__house" href="/house/map" title="The house map: its rooms, who lives in them, and the rent">${GLYPHS.house}<span>House Map</span></a>
          </p>
        </aside>
      </div>
    `,
  });
}

/** the page an entry is made on where there is no script to open the box over the calendar; `typed` is what it begins with */
export function newEventPage({ session, typed = {}, error }) {
  const month = (typed.day || "").slice(0, 7);
  return page({
    title: "Create event",
    session,
    current: "house-event",
    scripts: ["house"],
    main: html`
      <div class="sheet-form sheet-form--event">
        <h1 class="page-title">Create event</h1>
        <form class="form house-form" method="post" action="/house/events${month && `?m=${month}`}">
          ${csrfField(session)} ${notice(error)} ${eventFields(typed)}
          <div class="compose__actions">
            <button class="button button--small" type="submit">Create</button>
            <a class="compose__cancel" href="/house${month && `?m=${month}`}">Cancel</a>
          </div>
        </form>
      </div>
    `,
  });
}

/** one entry of the calendar, where it is changed or taken out; `typed` is what could not be kept, with `error` saying why */
export function eventPage({ session, event, typed, error }) {
  const back = `/house?m=${event.day.slice(0, 7)}`;
  const when = timeRange(event.time, event.end_time);
  return page({
    title: event.title,
    session,
    current: "house-event",
    scripts: ["house"],
    main: html`
      <div class="sheet-form sheet-form--event">
        <h1 class="page-title">${event.title}</h1>
        <p class="hint house-form__when">
          ${dayInFull(event.day)}${when && `, ${when}`}${event.repeats && ` · ${repeatName(event)}`}
          ${event.link && html` · <a href="${event.link}" rel="noopener noreferrer" target="_blank">Sign-up page</a>`}
        </p>
        <form class="form house-form" method="post" action="/house/events/${event.id}">
          ${csrfField(session)} ${notice(error)} ${eventFields(typed || event)}
          <div class="compose__actions">
            <button class="button button--small" type="submit">Save</button>
            <a class="compose__cancel" href="${back}">Cancel</a>
          </div>
        </form>
        <form class="compose__delete" method="post" action="/house/events/${event.id}/remove">
          ${csrfField(session)}
          <button
            class="link link--danger"
            type="submit"
            data-confirm="Take this out of the calendar?${event.repeats && " Every time it comes round goes with it."}"
          >
            Delete from the calendar
          </button>
        </form>
      </div>
    `,
  });
}

/**
 * The log of the tasks that have been done: month by month, the latest month first, and within
 * a month from the first of them to be done to the last. Each can be put back on the board, or
 * deleted. `months` is what house.mjs's taskLog makes.
 */
export function taskLogPage({ session, months }) {
  const act = (item, to, label, extra = "") =>
    html`<form method="post" action="/house/board/${item.id}/${to === "remove" ? "remove" : "done"}">
      ${csrfField(session)} <input type="hidden" name="back" value="tasks" />
      ${to !== "remove" && html`<input type="hidden" name="to" value="${to}" />`}
      <button class="link link--quiet${to === "remove" && " link--danger"}" type="submit" ${raw(extra)}>${label}</button>
    </form>`;
  return page({
    title: "Task Log",
    session,
    current: "house-tasks",
    main: html`
      <div class="task-log${months.length === 0 && " task-log--bare"}">
        <h1 class="page-title page-title--house">Task Log</h1>
        ${months.length === 0 && html`<p class="empty task-log__none">Nothing has been fixed yet.</p>`}
        ${months.map(
          ({ month, name, items }) =>
            html`<section class="task-log__month" id="m${month}" aria-labelledby="m${month}-title">
              <h2 class="section-title" id="m${month}-title">${name}</h2>
              <ul class="task-log__list">
                ${items.map(
                  (item) =>
                    html`<li class="task-log__item">
                      <span class="task-log__when">${dayName(item.day)}</span>
                      <span class="task-log__words">${item.body} <span class="pin__tag">${nameOf(PLACES, item.tag)}</span></span>
                      <span class="pin__acts">
                        ${act(item, "open", "Put back")} ${act(item, "remove", "Delete", 'data-confirm="Delete this from the log for good?"')}
                      </span>
                    </li>`
                )}
              </ul>
            </section>`
        )}
        <p class="page-foot"><a class="button button--quiet button--small" href="/house#task">Return to House Management</a></p>
      </div>
    `,
  });
}

/**
 * How the rooms stand against what the whole house costs, in rent or (`of` "utilities") in
 * bills: what the rooms there are come to between them, and, once the total has been said, how
 * far short of it or over it that is. It is what is said under each total of the map, and said
 * again whenever a row is saved.
 */
export const reckoningSums = (reckoning, of = "rent") => {
  const [now, short] = of === "utilities" ? [reckoning.utilities, reckoning.lacking] : [reckoning.paid, reckoning.short];
  return html`<dt>Current amount</dt>
    <dd>${money(now) || "$0"}</dd>
    ${short !== null &&
    html`<dt>${short > 0 ? "Short of the total by" : short < 0 ? "Over the total by" : "Against the total"}</dt>
      <dd class="${short > 0 ? "is-short" : "is-met"}">${short === 0 ? "Breaks even" : money(Math.abs(short))}</dd>`}`;
};

/**
 * The map of the house, floor by floor from the top: each room with who
 * lives in it, whether they are a guest, what they pay a month towards the
 * rent and towards the bills, and what is noted of it, all typed over where
 * they stand; and under the floors, at the right, what the whole house
 * costs a month in rent and in bills, each with what the rooms there are
 * come to against it. Whatever is typed is saved as it is typed
 * (public/house.js); with no script, a row is saved by its button. `typed`
 * is a room as it was typed when it could not be kept, and `typedRent` and
 * `typedBills` the costs of the house likewise.
 */
export function overviewPage({ session, rooms, reckoning, error, said, typed = null, typedRent = null, typedBills = null }) {
  const row = (room) => {
    const v = typed?.id === room.id ? typed : { ...room, rent: moneyTyped(room.rent), utilities: moneyTyped(room.utilities) };
    const form = `room-${room.id}`;
    const input = (name, label, extra = "") =>
      html`<input class="cell__input" form="${form}" name="${name}" value="${v[name] ?? ""}" aria-label="${label} of ${room.name}" autocomplete="off" ${raw(extra)} />`;
    return html`<tr data-room="${room.id}">
      <td class="rooms__name">${input("name", "Name", `maxlength="${MOST.room}" required`)}</td>
      <td class="rooms__who">${input("residents", "Who lives in", `maxlength="${MOST.residents}" placeholder="Open"`)}</td>
      <td class="rooms__guest">
        <input type="checkbox" form="${form}" name="guest" value="1" aria-label="Whoever is in ${room.name} is a guest" ${Boolean(v.guest) && raw("checked")} />
      </td>
      <td class="rooms__sum">${input("rent", "Rent", 'inputmode="decimal" placeholder="—"')}</td>
      <td class="rooms__sum">${input("utilities", "Utilities", 'inputmode="decimal" placeholder="—"')}</td>
      <td class="rooms__notes">${input("notes", "Notes", `maxlength="${MOST.notes}"`)}</td>
      <td class="members__actions">
        <span class="rooms__said" data-said role="status"></span>
        <form id="${form}" method="post" action="/house/rooms/${room.id}" data-autosave>
          ${csrfField(session)}
          <button class="link" type="submit">Save</button>
        </form>
        <form method="post" action="/house/rooms/${room.id}/remove">
          ${csrfField(session)}
          <button
            class="link link--danger"
            type="submit"
            data-confirm="Take ${room.name} off the map? Who lives in it, what they pay and what is noted of it go with it."
          >
            Remove
          </button>
        </form>
      </td>
    </tr>`;
  };

  const floor = ([key, name]) => {
    const here = rooms.filter((room) => room.floor === key);
    return html`<section class="floor" id="${key}" aria-labelledby="${key}-title">
      <h2 class="section-title" id="${key}-title">${name}</h2>
      ${here.length > 0
        ? html`<table class="members members--log rooms">
            <thead>
              <tr>
                <th scope="col">Room</th>
                <th scope="col">Residents</th>
                <th scope="col" class="rooms__guest">Guest</th>
                <th scope="col">Rent</th>
                <th scope="col">Utilities</th>
                <th scope="col">Notes</th>
                <th scope="col"><span class="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              ${here.map(row)}
            </tbody>
          </table>`
        : html`<p class="floor__none">None</p>`}
      <form class="floor__add" method="post" action="/house/rooms">
        ${csrfField(session)}
        <input type="hidden" name="floor" value="${key}" />
        <input name="name" maxlength="${MOST.room}" placeholder="Room Name" aria-label="Name of a new room on the ${name.toLowerCase()} floor" autocomplete="off" required />
        <button class="button button--quiet button--small" type="submit">Add room</button>
      </form>
    </section>`;
  };

  /** one of the two costs of the whole house, typed over where it stands, and under it what the rooms there are come to */
  const total = ({ of, action, id, label, value }) =>
    html`<div class="reckoning__group">
      <form class="reckoning__total" method="post" action="${action}" data-autosave>
        ${csrfField(session)}
        <label for="${id}">${label}</label>
        <span class="rooms__said" data-said role="status"></span>
        <input id="${id}" name="${of}" value="${value}" inputmode="decimal" placeholder="—" autocomplete="off" />
        <button class="button button--quiet button--small" type="submit">Save</button>
      </form>
      <dl class="reckoning__sums" data-sums="${of}">
        ${reckoningSums(reckoning, of)}
      </dl>
    </div>`;

  return page({
    title: "House Map",
    session,
    width: "house",
    current: "house-map",
    scripts: ["house"],
    main: html`
      <div class="house-map" data-overview>
        <h1 class="page-title page-title--house">House Map</h1>
        ${notice(error)} ${said && notice(said, "ok")} ${FLOORS.map(floor)}

        <section class="reckoning" id="reckoning" aria-labelledby="reckoning-title">
          <h2 class="section-title" id="reckoning-title">Break even</h2>
          ${total({ of: "rent", action: "/house/rent", id: "overall", label: "Total rent, monthly", value: typedRent ?? moneyTyped(reckoning.overall) })}
          ${total({ of: "utilities", action: "/house/utilities", id: "bills", label: "Total utilities, monthly", value: typedBills ?? moneyTyped(reckoning.bills) })}
        </section>
        <p class="page-foot"><a class="button button--quiet button--small" href="/house">Return to House Management</a></p>
      </div>
    `,
  });
}
