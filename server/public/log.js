/*
 * The member log, typed over where it stands. Without this, what the log
 * says of someone is what it says, and is changed under Edit. With it, a
 * screen name and a number are each a cell of a sheet: pointed at, it is
 * seen that it can be changed; pressed, it is typed over there, and kept
 * when it is left or Enter is pressed, and left as it was with Escape.
 *
 * The log shows only the end of a number. When one is to be typed over,
 * the whole of it is asked for, for the admin who is looking; and nothing
 * is sent back unless what was typed is other than what was fetched, so
 * that a number that was only looked at is never changed.
 */
(() => {
  "use strict";

  const token = document.querySelector('input[name="_csrf"]')?.value;
  if (!token) return;

  const NONE = '<span class="members__none">—</span>';

  /** says what is the matter under the box it is the matter with, until the box is typed in again or left */
  function complain(input, message) {
    let says = input.nextElementSibling;
    if (!says?.classList.contains("cell__error")) {
      says = document.createElement("span");
      says.className = "cell__error";
      says.setAttribute("role", "alert");
      input.after(says);
    }
    says.textContent = message;
    input.classList.add("is-wrong");
    input.setAttribute("aria-invalid", "true");
  }

  async function open(cell) {
    if (cell.hidden || cell.classList.contains("is-opening")) return;
    const { action, name, label } = cell.dataset;
    let value = cell.dataset.value ?? "";
    let note = "";
    if (cell.hasAttribute("data-fetch")) {
      cell.classList.add("is-opening");
      try {
        const response = await fetch(action, { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error(String(response.status));
        const kept = await response.json();
        value = kept.value ?? "";
        if (kept.unread) note = "A number is kept that cannot be read here. Left empty, it stays as it is.";
      } catch {
        window.alert("That could not be opened. Reload the page and try again.");
        return;
      } finally {
        cell.classList.remove("is-opening");
      }
    }

    const input = document.createElement("input");
    input.className = "cell__input";
    input.value = value;
    input.setAttribute("aria-label", label);
    input.autocomplete = "off";
    input.autocapitalize = "none";
    input.spellcheck = false;
    if (name === "number") {
      input.inputMode = "tel";
      input.placeholder = "+1 415 555 0100";
      input.maxLength = 24;
    } else {
      input.maxLength = 32;
    }
    if (note) input.title = note;
    cell.hidden = true;
    cell.after(input);
    input.focus();
    input.select();

    let done = false;
    const close = () => {
      done = true;
      input.nextElementSibling?.classList.contains("cell__error") && input.nextElementSibling.remove();
      input.remove();
      cell.hidden = false;
    };

    async function keep() {
      if (done) return;
      const typed = input.value.trim();
      // what was only looked at is left as it is
      if (typed === value) return close();
      done = true;
      input.classList.add("is-saving");
      try {
        const response = await fetch(action, {
          method: "POST",
          headers: { Accept: "application/json" },
          body: new URLSearchParams({ _csrf: token, [name]: typed }),
        });
        const said = await response.json().catch(() => ({}));
        if (!response.ok) {
          done = false;
          complain(input, said.error || "That could not be saved. Try again.");
          input.focus();
          return;
        }
        if (said.value !== undefined) cell.dataset.value = said.value;
        if (said.shown) cell.textContent = said.shown;
        else cell.innerHTML = NONE;
        close();
        cell.classList.add("is-kept");
        window.setTimeout(() => cell.classList.remove("is-kept"), 1200);
      } catch {
        done = false;
        complain(input, "That could not be saved. Try again.");
      } finally {
        input.classList.remove("is-saving");
      }
    }

    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        keep();
      } else if (event.key === "Escape") {
        event.preventDefault();
        close();
        cell.focus();
      }
    });
    input.addEventListener("input", () => {
      input.classList.remove("is-wrong");
      input.removeAttribute("aria-invalid");
      input.nextElementSibling?.classList.contains("cell__error") && input.nextElementSibling.remove();
    });
    // left with something the matter with it, it is as it was: nothing half-typed is kept
    input.addEventListener("blur", () => {
      if (done) return;
      if (input.classList.contains("is-wrong")) close();
      else keep();
    });
  }

  for (const cell of document.querySelectorAll("[data-cell]")) {
    cell.classList.add("is-editable");
    cell.tabIndex = 0;
    cell.setAttribute("role", "button");
    cell.setAttribute("aria-label", `${cell.dataset.label}: ${cell.textContent.trim()}. Press to change`);
    cell.title = "Click to change";
    cell.addEventListener("click", () => open(cell));
    cell.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " " && event.key !== "F2") return;
      event.preventDefault();
      open(cell);
    });
  }

  /*
   * The roles, on the page they are changed on: a name is typed over where it stands and kept
   * when it is left, as the cells of the log are, and the button that would send it is put away.
   */
  for (const form of document.querySelectorAll("form.roles__name")) {
    const input = form.querySelector('input[name="name"]');
    const button = form.querySelector('button[type="submit"]');
    if (!input) continue;
    if (button) button.hidden = true;
    let was = input.value;
    const keep = async () => {
      const typed = input.value.replace(/\s+/g, " ").trim();
      if (typed === was) return;
      input.classList.add("is-saving");
      try {
        const response = await fetch(form.action, {
          method: "POST",
          headers: { Accept: "application/json" },
          body: new URLSearchParams(new FormData(form)),
        });
        const said = await response.json().catch(() => ({}));
        if (!response.ok) return complain(input, said.error || "That could not be saved. Try again.");
        was = said.value ?? typed;
        input.value = was;
      } catch {
        complain(input, "That could not be saved. Try again.");
      } finally {
        input.classList.remove("is-saving");
      }
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      keep();
    });
    input.addEventListener("blur", keep);
    input.addEventListener("input", () => {
      input.classList.remove("is-wrong");
      input.removeAttribute("aria-invalid");
      input.nextElementSibling?.classList.contains("cell__error") && input.nextElementSibling.remove();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      input.value = was;
      input.dispatchEvent(new Event("input"));
      input.blur();
    });
  }
})();
