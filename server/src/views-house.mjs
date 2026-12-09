/*
 * The pages of the house (src/house.mjs): the calendar with the bulletin
 * board beside it, the page one entry of the calendar is changed on, and
 * the map of the rooms.
 */

import { BOARD, dayInFull, dayName, FLOORS, KINDS, LAYERS, money, moneyTyped, monthName, MOST, PLACES, REPEATS, residentsOf, timeName } from "./house.mjs";
import { csrfField, html, notice, page, raw } from "./views.mjs";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const nameOf = (list, key) => list.find(([each]) => each === (key || ""))?.[1] ?? "";

/* the small pictures of the board: a letterbox, a hammer, a mark of warning, and the house its map is of */
const drawn = (paths) => html`<svg class="board__glyph" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">${raw(paths)}</svg>`;
const GLYPHS = {
  mail: drawn('<path d="M4 18.5v-7a4 4 0 0 1 8 0v7zM12 11.5a4 4 0 0 1 8 0v7h-8" /><path d="M8 18.5v2.5M15.5 11.5V6h3v2h-3" />'),
  task: drawn('<path d="M5 8.5 9.5 4h6l-2.5 2.5 2 2-3 3-2-2z" /><path d="m11 10.5 8.5 8.5" />'),
  alert: drawn('<path d="M12 4.5v9.5" /><circle cx="12" cy="18.6" r="0.9" />'),
  house: drawn('<path d="M4 11.5 12 4.5l8 7" /><path d="M6.5 10v9.5h11V10M10.5 19.5v-5h3v5" />'),
};

/** the fields an entry of the calendar is made of, as a new one is added and as one is changed: `v` is what they begin with */
const eventFields = (v) => html`
  <label for="event-title">What</label>
  <input id="event-title" name="title" value="${v.title || ""}" maxlength="${MOST.title}" autocomplete="off" required />
  <div class="house-form__row">
    <div>
      <label for="event-day">Day</label>
      <input id="event-day" name="day" type="date" value="${v.day || ""}" required />
    </div>
    <div>
      <label for="event-time">Time</label>
      <input id="event-time" name="time" type="time" value="${v.time || ""}" />
    </div>
  </div>
  <div class="house-form__row">
    <div>
      <label for="event-kind">Kind</label>
      <select id="event-kind" name="kind">
        ${KINDS.map(([key, name]) => html`<option value="${key}" ${key === (v.kind || "event") && raw("selected")}>${name}</option>`)}
      </select>
    </div>
    <div>
      <label for="event-layer">For</label>
      <select id="event-layer" name="layer">
        ${LAYERS.map(([key, name]) => html`<option value="${key}" ${key === (v.layer || "") && raw("selected")}>${name}</option>`)}
      </select>
    </div>
  </div>
  <div class="house-form__row">
    <div>
      <label for="event-repeats">Repeats</label>
      <select id="event-repeats" name="repeats">
        ${REPEATS.map(([key, name]) => html`<option value="${key}" ${key === (v.repeats || "") && raw("selected")}>${name}</option>`)}
      </select>
    </div>
    <div>
      <label for="event-until">Until</label>
      <input id="event-until" name="until" type="date" value="${v.until || ""}" />
    </div>
  </div>
  <label for="event-link">Link</label>
  <input id="event-link" name="link" type="url" value="${v.link || ""}" maxlength="${MOST.link}" placeholder="https://" autocomplete="off" />
  <p class="hint">For an outer-layer event, the page people sign up on.</p>
  <label for="event-note">Note</label>
  <textarea id="event-note" name="note" rows="2" maxlength="${MOST.note}">${v.note || ""}</textarea>
`;

/** one entry, as a day of the calendar lists it */
const listed = (event) =>
  html`<li class="cal__event cal__event--${event.kind}${event.layer && ` cal__event--${event.layer}`}">
    <a
      href="/house/events/${event.id}"
      title="${[event.title, event.time && timeName(event.time), nameOf(KINDS, event.kind), event.layer && nameOf(LAYERS, event.layer), event.note]
        .filter(Boolean)
        .join(" · ")}"
      >${event.time && html`<span class="cal__time">${timeName(event.time)}</span> `}${event.title}</a
    >
  </li>`;

/**
 * The house: its calendar, a month at a time, and beside it in the
 * right-hand third the bulletin board. Over the calendar are the tabs that
 * say which of its entries are shown, all of them, the household's own, or
 * those for one of the layers, and the way from month to month; under it,
 * the form an entry is added with, which a day of the calendar opens when it
 * is pressed. `byDay` is what falls on each day shown; `board` is, for each
 * of its parts, what is on it and what has been put behind it; `residents`
 * are the names the post can be for. `typed` is an entry that could not be
 * added, with `error` saying why.
 */
export function housePage({ session, month, show, weeks, today, byDay, board, residents, months, error, typed }) {
  const here = (to, extra = "") => `/house?m=${to}${show !== "all" ? `&show=${show}` : ""}${extra}`;
  const tab = (key, name) =>
    key === show
      ? html`<strong aria-current="true">${name}</strong>`
      : html`<a href="/house?m=${month}${key !== "all" ? `&show=${key}` : ""}">${name}</a>`;

  const day = (each) =>
    html`<td class="cal__day${each.out && " is-out"}${each.day === today && " is-today"}" data-day="${each.day}">
      <span class="cal__date" ${each.day === today && raw('aria-current="date"')}>${each.date}</span>
      ${byDay.has(each.day) &&
      html`<ul class="cal__events">
        ${byDay.get(each.day).map(listed)}
      </ul>`}
    </td>`;

  /** what is done with an entry of the board: put behind it or brought back, and for what is behind it, taken away */
  const act = (item, to, label, extra = "") =>
    html`<form method="post" action="/house/board/${item.id}/${to === "remove" ? "remove" : "done"}">
      ${csrfField(session)} <input type="hidden" name="m" value="${month}" />
      ${to !== "remove" && html`<input type="hidden" name="to" value="${to}" />`}
      <button class="link link--quiet" type="submit" ${raw(extra)}>${label}</button>
    </form>`;

  const pinned = (kind) => (item) => {
    const past = Boolean(item.done_at);
    return html`<li class="pin${past && " is-past"}">
      <p class="pin__words">
        ${kind === "mail" && html`<strong>${item.tag}</strong>${item.body && html` · ${item.body}`}`}
        ${kind === "task" && html`${item.body} <span class="pin__tag">${nameOf(PLACES, item.tag)}</span>`}
        ${kind === "alert" && item.body}
      </p>
      <div class="pin__foot">
        <span class="pin__when">${dayName(item.created_at.slice(0, 10))}</span>
        ${past
          ? html`${act(item, "open", "Put back")} ${act(item, "remove", "Delete", 'data-confirm="Delete this from the board for good?"')}`
          : act(item, "done", BOARD[kind].done)}
      </div>
    </li>`;
  };

  const part = (kind) => {
    const { name, tag, body, add, past } = BOARD[kind];
    const { open, past: behind } = board[kind];
    return html`<section class="board__part board__part--${kind}" id="${kind}" aria-labelledby="${kind}-title">
      <h3 class="board__name" id="${kind}-title">${GLYPHS[kind]}<span>${name}</span>${open.length > 0 && html`<span class="board__count">${open.length}</span>`}</h3>
      ${open.length > 0
        ? html`<ul class="board__list">
            ${open.map(pinned(kind))}
          </ul>`
        : html`<p class="board__none">${{ mail: "Nothing waiting.", task: "Nothing to fix.", alert: "Nothing to report." }[kind]}</p>`}
      <form class="board__add" method="post" action="/house/board">
        ${csrfField(session)}
        <input type="hidden" name="kind" value="${kind}" />
        <input type="hidden" name="m" value="${month}" />
        ${kind === "mail" &&
        html`<input name="tag" maxlength="${MOST.tag}" list="residents" placeholder="${tag}" aria-label="${tag}" autocomplete="off" required />`}
        <input name="body" maxlength="${MOST.body}" placeholder="${body}" aria-label="${body}" autocomplete="off" ${kind !== "mail" && raw("required")} />
        ${kind === "task" &&
        html`<select name="tag" aria-label="${tag}">
          ${PLACES.map(([key, floor]) => html`<option value="${key}">${floor}</option>`)}
        </select>`}
        <button class="button button--quiet button--small" type="submit">${add}</button>
      </form>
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
      <h1 class="page-title page-title--house">House Management</h1>
      <div class="house">
        <div class="house__calendar">
          <div class="cal__bar">
            <p class="cal__tabs" aria-label="Which entries are shown">
              ${tab("all", "All")} ${tab("house", "House")} ${tab("inner", "Inner layer")} ${tab("outer", "Outer layer")}
            </p>
            <p class="cal__months">
              <a href="${here(months.before)}" title="The month before" aria-label="The month before">‹</a>
              <strong class="cal__month">${monthName(month)}</strong>
              <a href="${here(months.after)}" title="The month after" aria-label="The month after">›</a>
              ${month !== months.now && html`<a class="cal__now" href="${here(months.now)}">Today</a>`}
            </p>
          </div>
          <table class="cal" data-calendar>
            <thead>
              <tr>
                ${WEEKDAYS.map((name) => html`<th scope="col">${name}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${weeks.map((week) => html`<tr>${week.map(day)}</tr>`)}
            </tbody>
          </table>
          <p class="cal__key" aria-hidden="true">
            ${KINDS.map(([key, name]) => html`<span class="cal__event cal__event--${key}">${name}</span>`)}
            <span class="cal__event cal__event--event cal__event--inner">Inner layer</span>
            <span class="cal__event cal__event--event cal__event--outer">Outer layer</span>
          </p>
          <details class="house__add" id="add" ${error && raw("open")} data-add>
            <summary>Add to the calendar</summary>
            <form class="form house-form" method="post" action="/house/events?m=${month}">
              ${csrfField(session)} ${notice(error)} ${eventFields(typed || { day: today.slice(0, 7) === month ? today : "" })}
              <div class="compose__actions">
                <button class="button button--small" type="submit">Add</button>
              </div>
            </form>
          </details>
        </div>

        <aside class="board" aria-labelledby="board-title">
          <h2 class="board__title" id="board-title">Bulletin board</h2>
          ${part("mail")} ${part("task")} ${part("alert")}
          <datalist id="residents">
            ${residents.map((name) => html`<option value="${name}"></option>`)}
          </datalist>
          <p class="board__foot">
            <a class="board__house" href="/house/map" title="The house map: its rooms, who lives in them, and the rent">${GLYPHS.house}<span>House map</span></a>
          </p>
        </aside>
      </div>
    `,
  });
}

/** one entry of the calendar, where it is changed or taken out; `typed` is what could not be kept, with `error` saying why */
export function eventPage({ session, event, typed, error }) {
  const back = `/house?m=${event.day.slice(0, 7)}`;
  return page({
    title: event.title,
    session,
    current: "house-event",
    main: html`
      <div class="sheet-form">
        <h1 class="page-title">${event.title}</h1>
        <p class="hint house-form__when">
          ${dayInFull(event.day)}${event.time && `, ${timeName(event.time)}`}${event.repeats && ` · ${nameOf(REPEATS, event.repeats).toLowerCase()}`}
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
 * The map of the house, floor by floor from the top: each room with who
 * lives in it, what they pay a month towards the rent and towards the
 * bills, and what is noted of it, all typed over where they stand; and
 * under the floors, what the whole house costs and how the rooms stand
 * against it. `typed` is a room as it was typed when it could not be kept,
 * and `typedRent` the cost of the house likewise.
 */
export function mapPage({ session, rooms, reckoning, error, said, typed = null, typedRent = null }) {
  const row = (room) => {
    const v = typed?.id === room.id ? typed : { ...room, rent: moneyTyped(room.rent), utilities: moneyTyped(room.utilities) };
    const form = `room-${room.id}`;
    const living = residentsOf(room.residents);
    const input = (name, label, extra = "") =>
      html`<input class="cell__input" form="${form}" name="${name}" value="${v[name] ?? ""}" aria-label="${label} of ${room.name}" autocomplete="off" ${raw(extra)} />`;
    return html`<tr>
      <td class="rooms__name">${input("name", "Name", `maxlength="${MOST.room}" required`)}</td>
      <td class="rooms__who">
        ${input("residents", "Who lives in", `maxlength="${MOST.residents}" placeholder="Open"`)}
        ${living.some((each) => each.guest) &&
        html`<span class="rooms__guests">${living.filter((each) => each.guest).length === 1 ? "1 guest" : `${living.filter((each) => each.guest).length} guests`}</span>`}
      </td>
      <td class="rooms__sum">${input("rent", "Rent", 'inputmode="decimal" placeholder="—"')}</td>
      <td class="rooms__sum">${input("utilities", "Utilities", 'inputmode="decimal" placeholder="—"')}</td>
      <td class="rooms__notes">${input("notes", "Notes", `maxlength="${MOST.notes}"`)}</td>
      <td class="members__actions">
        <form id="${form}" method="post" action="/house/rooms/${room.id}">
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
        <input name="name" maxlength="${MOST.room}" placeholder="A new room" aria-label="A new room on the ${name.toLowerCase()} floor" autocomplete="off" required />
        <button class="button button--quiet button--small" type="submit">Add room</button>
      </form>
    </section>`;
  };

  const { overall, paid, utilities, short } = reckoning;
  return page({
    title: "House map",
    session,
    width: "house",
    current: "house-map",
    main: html`
      <div class="house-map">
        <p class="rubric"><a href="/house">House Management</a></p>
        <h1 class="page-title page-title--house">House map</h1>
        ${notice(error)} ${said && notice(said, "ok")}
        <p class="hint house-map__lead">
          Type over anything and save its row. A room with nobody in it is open; put a <code>*</code> after the name of a guest.
          Rent and utilities are by the month, and are left empty for a room that pays neither.
        </p>
        ${FLOORS.map(floor)}

        <section class="reckoning" id="reckoning" aria-labelledby="reckoning-title">
          <h2 class="section-title" id="reckoning-title">Break even</h2>
          <form class="reckoning__rent" method="post" action="/house/rent">
            ${csrfField(session)}
            <label for="overall">Overall rent, a month</label>
            <input id="overall" name="rent" value="${typedRent ?? moneyTyped(overall)}" inputmode="decimal" placeholder="—" autocomplete="off" />
            <button class="button button--quiet button--small" type="submit">Save</button>
          </form>
          <dl class="reckoning__sums">
            <dt>Rent from the rooms</dt>
            <dd>${money(paid) || "$0"}</dd>
            <dt>Utilities from the rooms</dt>
            <dd>${money(utilities) || "$0"}</dd>
            ${short !== null &&
            html`<dt>${short > 0 ? "Short of the overall rent by" : short < 0 ? "Over the overall rent by" : "Against the overall rent"}</dt>
              <dd class="${short > 0 ? "is-short" : "is-met"}">${short === 0 ? "Breaks even" : money(Math.abs(short))}</dd>`}
          </dl>
        </section>
      </div>
    `,
  });
}
