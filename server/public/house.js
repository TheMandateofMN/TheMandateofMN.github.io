/*
 * The pages of the house. Without this they still work: an entry of the
 * calendar is made on a page of its own, which the button over the calendar
 * leads to, and a row of the overview is saved by its button. With it:
 *
 * - an entry is made in a box that opens over the calendar, from the button
 *   or by pressing a day (anywhere on it but on one of its entries), which
 *   opens the box with that day filled in;
 * - the form an entry is made or changed with asks every how many days,
 *   weeks or months only while "Custom" is chosen, and for a last day only
 *   of something that repeats;
 * - whatever is typed over in the overview is saved as it is typed, with no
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

  /* -------------------------------------------- the box over the calendar */

  const calendar = document.querySelector("[data-calendar]");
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
    for (const cell of calendar.querySelectorAll("[data-day]")) {
      cell.tabIndex = 0;
      cell.setAttribute("role", "button");
      cell.setAttribute("aria-label", `Create an event on ${cell.dataset.day}`);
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

  /* ------------------------------------------- the overview saves itself */

  const overview = document.querySelector("[data-overview]");
  if (overview) {
    const sums = overview.querySelector("[data-sums]");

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
          if (sums && typeof answer.sums === "string") sums.innerHTML = answer.sums; // made by the server, which lets nothing through that could run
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
