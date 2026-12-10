/*
 * The comments of a piece (which are internal: those who edit make them, and
 * no member reads them), on the page it is edited on. Without this
 * they are a list under the page with a box to add to it, and each thing done
 * with one loads the page again. With it they are a panel at the side that
 * the button in the editor's bar opens and puts away, and nothing done there
 * takes the page, or what was being written on it, away: the comment goes to
 * the server by itself and the list comes back as it now is.
 *
 * The words that are selected in the text when the button is pressed (or
 * Ctrl+Alt+M, as in a document written anywhere else) are what the comment
 * is about, and are kept with it.
 */

(() => {
  "use strict";

  const section = document.querySelector("[data-remarks]");
  if (!section) return;

  const list = section.querySelector("[data-remarks-list]");
  const form = section.querySelector(".remark-form");
  const quote = form.elements.quote;
  const body = form.elements.body;
  const shown = section.querySelector("[data-remark-quote]");
  const words = shown.querySelector("blockquote");
  const status = section.querySelector("[data-remark-status]");
  const close = section.querySelector("[data-remarks-close]");
  const opener = document.querySelector("[data-remark]");
  const count = document.querySelector("[data-remark-count]");
  const page = document.querySelector("[data-page]");
  const box = document.getElementById("body");

  /* with a button to open it, it is a panel at the side, put away until asked for (or sent for by the address) */
  const panel = Boolean(opener);
  if (panel) {
    section.classList.add("remarks--panel");
    close.hidden = false;
    section.hidden = location.hash !== "#comments";
    opener.setAttribute("aria-expanded", String(!section.hidden));
  }

  const say = (message, bad = false) => {
    status.textContent = message;
    status.classList.toggle("is-bad", bad);
  };

  /** how many are still open, on the button that opens them */
  function counted() {
    const open = Number(list.firstElementChild?.dataset.count || 0);
    if (count) count.textContent = open > 0 ? String(open) : "";
  }

  /* the words last selected in the text: a press on the panel takes the selection away, and they are what was meant */
  let last = "";
  const selected = () => {
    const chosen = window.getSelection();
    if (page && !page.hidden && chosen && chosen.rangeCount > 0 && page.contains(chosen.getRangeAt(0).commonAncestorContainer))
      return chosen.toString();
    if (box && document.activeElement === box) return box.value.slice(box.selectionStart, box.selectionEnd);
    return null;
  };
  document.addEventListener("selectionchange", () => {
    const now = selected();
    if (now !== null) last = now;
  });

  function attach(text) {
    const tidy = String(text || "").replace(/\s+/g, " ").trim().slice(0, 600);
    quote.value = tidy;
    words.textContent = tidy;
    shown.hidden = !tidy;
  }

  function open(withWords = true) {
    if (withWords) {
      const now = selected();
      const chosen = (now === null ? last : now).trim();
      if (chosen) attach(chosen);
    }
    section.hidden = false;
    opener?.setAttribute("aria-expanded", "true");
    if (!panel) section.scrollIntoView({ block: "nearest" });
    body.focus({ preventScroll: panel });
  }

  function putAway() {
    if (!panel) return;
    section.hidden = true;
    opener.setAttribute("aria-expanded", "false");
  }

  opener?.addEventListener("click", () => {
    // pressed with nothing selected while it is open, it puts the panel away again
    const chosen = (selected() ?? last).trim();
    if (!section.hidden && !chosen) return putAway();
    open();
  });
  close.addEventListener("click", putAway);
  section.querySelector("[data-remark-clear]").addEventListener("click", () => attach(""));

  // the box a comment is written in is a line, and grows with what is written in it
  const fit = () => {
    body.style.height = "auto";
    body.style.height = `${Math.min(body.scrollHeight + 2, 220)}px`;
  };
  body.addEventListener("input", fit);
  // Cancel empties it, and lets go of the passage it was about
  form.addEventListener("reset", () => {
    attach("");
    last = "";
    say("");
    requestAnimationFrame(fit);
  });

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.altKey && event.key.toLowerCase() === "m") {
      event.preventDefault();
      open();
    } else if (event.key === "Escape" && panel && !section.hidden && section.contains(document.activeElement)) {
      putAway();
      (page && !page.hidden ? page : box)?.focus({ preventScroll: true });
    }
  });
  // Ctrl or ⌘ with Enter sends the comment, as it does anywhere a few lines are written
  body.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) form.requestSubmit();
  });

  /* whatever is done with a comment goes to the server from here, and the list comes back as it now is */
  let busy = false;
  section.addEventListener("submit", async (event) => {
    const asked = event.target;
    if (!(asked instanceof HTMLFormElement)) return;
    event.preventDefault();
    // (the question a button asks before it acts is asked here, once, and not again by the page)
    event.stopPropagation();
    const sure = event.submitter?.dataset.confirm;
    if (busy || (sure && !window.confirm(sure))) return;
    const fields = new URLSearchParams(new FormData(asked));
    if (event.submitter?.name) fields.set(event.submitter.name, event.submitter.value);
    busy = true;
    say("");
    try {
      const response = await fetch(asked.action, {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        body: fields,
      });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(answer.error || "That could not be saved. Try again.");
      // made by the server, which lets nothing through that could run
      list.innerHTML = answer.html;
      counted();
      if (asked === form) {
        body.value = "";
        fit();
        attach("");
        last = "";
        list.lastElementChild?.lastElementChild?.scrollIntoView({ block: "nearest" });
      }
    } catch (error) {
      say(error.message, true);
    } finally {
      busy = false;
    }
  });

  counted();
})();
