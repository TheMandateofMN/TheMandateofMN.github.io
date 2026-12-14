/*
 * The pages of the house. Without this they still work: an entry of the
 * calendar is made on a page of its own, which the button over the calendar
 * leads to, an entry is moved to another day on the page it is changed on,
 * and a row of the map is saved by its button. With it:
 *
 * - an entry is made in a box that opens over the calendar, from the button
 *   or by pressing a day (anywhere on it but on one of its entries), which
 *   opens the box with that day filled in;
 * - an entry is carried to another day by dragging it there: something that
 *   repeats goes whole, every time it comes round as many days on;
 * - an entry that is pressed says what it is in a small box beside it: its
 *   title, when it is, what type of thing, and whatever was written of it,
 *   with the way to the page it is changed on;
 * - the form an entry is made or changed with asks every how many days,
 *   weeks or months only while "Custom" is chosen, and for a last day only
 *   of something that repeats;
 * - whatever is typed over in the map is saved as it is typed, with no
 *   button pressed, and the sums under it are worked out again.
 */

(() => {
  "use strict";

  /* ------------------------------------------------ the form of an entry */

  for (const repeats of document.querySelectorAll("[data-repeats]")) {
    const row = repeats.form.querySelector("[data-repeating]");
    const custom = row?.querySelector("[data-custom]");
    if (!row || !custom) continue;
    const show = () => {
      row.hidden = !repeats.value;
      custom.hidden = repeats.value !== "custom";
      // what is not asked is not sent: an entry that does not repeat has no last day, and only a custom one says every how many
      for (const control of row.querySelectorAll("input, select")) control.disabled = row.hidden || (custom.hidden && custom.contains(control));
      row.classList.toggle("is-single", custom.hidden);
    };
    repeats.addEventListener("change", show);
    show();
  }

  const calendar = document.querySelector("[data-calendar]");

  /* ----------------------------------------- what an entry is, beside it */

  if (calendar) {
    let card = null; // the box that is open
    let from = null; // and the entry it was opened from
    const put = (name, words, tag = "p") => {
      const part = document.createElement(tag);
      part.className = `cal-card__${name}`;
      part.textContent = words;
      return part;
    };
    const shut = ({ back = false } = {}) => {
      if (!card) return;
      card.remove();
      from?.classList.remove("is-open");
      if (back) from?.querySelector("a")?.focus();
      card = from = null;
    };
    /* beside the entry: to its right where the window has room, to its left where it has not, and never off the window */
    const place = () => {
      if (!card || !from) return;
      const slip = from.getBoundingClientRect();
      const width = card.offsetWidth;
      const height = card.offsetHeight;
      const gap = 8;
      let left = slip.right + gap;
      if (left + width > window.innerWidth - gap) left = slip.left - gap - width;
      if (left < gap) left = Math.max(gap, Math.min(slip.left, window.innerWidth - gap - width));
      const top = Math.max(gap, Math.min(slip.top - 6, window.innerHeight - gap - height));
      card.style.left = `${Math.round(left + window.scrollX)}px`;
      card.style.top = `${Math.round(top + window.scrollY)}px`;
    };
    const open = (slip) => {
      const again = from === slip;
      shut();
      if (again) return;
      const said = slip.dataset;
      const link = slip.querySelector("a");
      card = document.createElement("div");
      card.className = `cal-card ${[...slip.classList].filter((name) => name.startsWith("cal__event--")).join(" ")}`;
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-label", said.title || "Event");
      card.tabIndex = -1;
      card.append(put("title", said.title || link.textContent.trim(), "h2"), put("when", said.when || ""));
      card.append(put("kind", [said.kind, said.again && `Repeats ${said.again}`].filter(Boolean).join(" · ")));
      if (said.note) card.append(put("note", said.note));
      const foot = document.createElement("p");
      foot.className = "cal-card__foot";
      // (only an address the server has let through as a web address is on the entry)
      if (/^https?:\/\//i.test(said.link || "")) {
        const sign = document.createElement("a");
        sign.href = said.link;
        sign.target = "_blank";
        sign.rel = "noopener noreferrer";
        sign.textContent = "Sign-up page";
        foot.append(sign);
      }
      const edit = document.createElement("a");
      edit.className = "button button--quiet button--small cal-card__edit";
      edit.href = link.href;
      edit.textContent = "Edit";
      foot.append(edit);
      card.append(foot);
      document.body.append(card);
      from = slip;
      slip.classList.add("is-open");
      place();
      card.focus({ preventScroll: true });
    };

    calendar.addEventListener("click", (event) => {
      const slip = event.target.closest?.("[data-event]");
      if (!slip || !event.target.closest("a")) return;
      // (pressed with a key held that opens a link elsewhere, it is the link it is)
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
      event.preventDefault();
      open(slip);
    });
    // an entry that is taken up to be carried is no longer being read
    calendar.addEventListener("dragstart", () => shut());
    document.addEventListener("pointerdown", (event) => {
      if (card && !card.contains(event.target) && !from?.contains(event.target)) shut();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && card) shut({ back: true });
    });
    window.addEventListener("resize", place);
  }

  /* -------------------------------------------- the box over the calendar */

  const box = document.querySelector("dialog[data-add]");
  if (calendar && box && typeof box.showModal === "function") {
    const form = box.querySelector("form");
    const begin = (day) => {
      if (day) form.elements.day.value = day;
      if (box.open) box.close();
      box.showModal();
      form.elements.title.focus({ preventScroll: true });
    };

    calendar.classList.add("is-live");
    /* each day is pressed to make an entry on it: said again whenever the days are set out afresh */
    const dress = () => {
      for (const cell of calendar.querySelectorAll("[data-day]")) {
        cell.tabIndex = 0;
        cell.setAttribute("role", "button");
        cell.setAttribute("aria-label", `Create an event on ${cell.dataset.day}`);
      }
      for (const slip of calendar.querySelectorAll("[data-event]")) slip.draggable = true;
    };
    dress();

    /* ------------------------------------- an entry carried to another day */

    const token = form.elements._csrf?.value;
    let carried = null; // { id, from, slip }: the entry that is being carried, and the day it was taken up from
    let over = null;

    const overDay = (cell) => {
      if (over === cell) return;
      over?.classList.remove("is-over");
      over = cell;
      over?.classList.add("is-over");
    };

    /* the month as the server now has it, set in place of the one on the page: what repeats has moved on every day it falls on */
    const afresh = async () => {
      const response = await fetch(location.href, { headers: { Accept: "text/html" } });
      if (!response.ok) throw new Error("not read");
      const now = new DOMParser().parseFromString(await response.text(), "text/html").querySelector("[data-calendar] tbody");
      if (!now) throw new Error("not read");
      calendar.querySelector("tbody").replaceWith(document.importNode(now, true));
      dress();
    };

    const move = async ({ id, from, slip }, cell) => {
      const day = cell.dataset.day;
      if (day === from) return;
      // it is shown where it was let go at once, and the month is then read again
      let list = cell.querySelector(".cal__events");
      if (!list) {
        list = document.createElement("ul");
        list.className = "cal__events";
        cell.append(list);
      }
      const home = slip.parentNode;
      list.append(slip);
      if (home && home !== list && home.children.length === 0) home.remove();
      try {
        const response = await fetch(`/house/events/${id}/move`, {
          method: "POST",
          headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ _csrf: token, day, from }).toString(),
        });
        if (!response.ok) throw new Error("not moved");
        await afresh();
      } catch {
        // it could not be moved: the page is read again, and shows where it still is
        location.reload();
      }
    };

    if (token) {
      calendar.addEventListener("dragstart", (event) => {
        const slip = event.target.closest?.("[data-event]");
        const cell = slip?.closest("[data-day]");
        if (!slip || !cell) return;
        carried = { id: slip.dataset.event, from: cell.dataset.day, slip };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", slip.textContent.trim());
        // (the slip itself is what is seen to be carried, not the address of its page)
        event.dataTransfer.setDragImage?.(slip, 12, 10);
        requestAnimationFrame(() => slip.classList.add("is-carried"));
      });
      calendar.addEventListener("dragover", (event) => {
        if (!carried) return;
        const cell = event.target.closest?.("[data-day]");
        if (!cell) return overDay(null);
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        overDay(cell);
      });
      calendar.addEventListener("dragleave", (event) => {
        if (!calendar.contains(event.relatedTarget)) overDay(null);
      });
      calendar.addEventListener("drop", (event) => {
        if (!carried) return;
        const cell = event.target.closest?.("[data-day]");
        if (!cell) return;
        event.preventDefault();
        const taken = carried;
        carried = null;
        overDay(null);
        taken.slip.classList.remove("is-carried");
        move(taken, cell);
      });
      calendar.addEventListener("dragend", () => {
        carried?.slip.classList.remove("is-carried");
        carried = null;
        overDay(null);
      });
    }

    calendar.addEventListener("click", (event) => {
      const cell = event.target.closest("[data-day]");
      if (!cell || event.target.closest("a")) return;
      begin(cell.dataset.day);
    });
    calendar.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (!event.target.matches("[data-day]")) return;
      event.preventDefault();
      begin(event.target.dataset.day);
    });

    for (const button of document.querySelectorAll("[data-create]")) {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        begin();
      });
    }
    box.querySelector("[data-close]")?.addEventListener("click", (event) => {
      event.preventDefault();
      box.close();
    });
    // pressed outside the box, on what it lies over, it is put away
    box.addEventListener("click", (event) => {
      if (event.target === box) box.close();
    });
    // it arrives open where what was typed could not be kept: it is opened again as a box over the page
    if (box.open) begin();
  }

  /* ------------------------------------------------ the map saves itself */

  const overview = document.querySelector("[data-overview]");
  if (overview) {
    // what the rooms come to, under each of the two totals: { rent, utilities }, as the server sets them out
    const tell = (sums) => {
      if (!sums || typeof sums !== "object") return;
      for (const list of overview.querySelectorAll("[data-sums]")) {
        const now = sums[list.dataset.sums];
        if (typeof now === "string") list.innerHTML = now; // made by the server, which lets nothing through that could run
      }
    };

    for (const form of overview.querySelectorAll("form[data-autosave]")) {
      // a row's fields stand in the cells of its row and belong to its form by name; the cost of the house is in its own form
      const controls = [...form.elements].filter((control) => control.name && control.type !== "hidden" && control.type !== "submit");
      const button = form.querySelector('button[type="submit"]');
      const said = (form.closest("tr") || form).querySelector("[data-said]");
      if (controls.length === 0) continue;
      // what saves a row is the page: its button is put away, and what it would have said is said beside it
      if (button) button.hidden = true;

      const typed = () => new URLSearchParams(new FormData(form)).toString();
      let kept = typed();
      let timer = null;
      let turn = 0;
      let fading = null;

      const say = (words, bad = false) => {
        if (!said) return;
        clearTimeout(fading);
        said.textContent = words;
        said.classList.toggle("is-bad", bad);
        if (words && !bad && words !== "Saving…") fading = setTimeout(() => (said.textContent = ""), 1800);
      };

      const save = async () => {
        clearTimeout(timer);
        const body = typed();
        if (body === kept) return;
        const mine = ++turn;
        say("Saving…");
        try {
          const response = await fetch(form.action, {
            method: "POST",
            headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
            body,
          });
          const answer = await response.json().catch(() => ({}));
          // something typed since is on its way, and is what will be said
          if (mine !== turn) return;
          if (!response.ok) return say(answer.error || "That could not be saved.", true);
          kept = body;
          tell(answer.sums);
          say("Saved");
        } catch {
          if (mine === turn) say("Not saved: no connection. It is tried again when you type.", true);
        }
      };

      const soon = () => {
        clearTimeout(timer);
        timer = setTimeout(save, 700);
      };

      for (const control of controls) {
        // saved a moment after the typing stops, and at once when the field is left or a box is ticked
        control.addEventListener("input", soon);
        control.addEventListener("change", save);
        control.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" || control.type === "checkbox") return;
          event.preventDefault();
          save();
        });
      }
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        save();
      });
      // what was typed in the last moment before the page is left is sent as it goes
      window.addEventListener("pagehide", () => {
        const body = typed();
        if (body === kept) return;
        navigator.sendBeacon?.(form.action, new Blob([body], { type: "application/x-www-form-urlencoded" }));
      });
    }
  }
})();
