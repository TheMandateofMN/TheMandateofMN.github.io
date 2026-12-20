/*
 * The page the outer site is drafted on (src/views-outer.mjs).
 *
 * Everything on it works without this: a block is moved a place at a time
 * by the buttons under Edit. Here, for those who edit, each block is given
 * a handle, by which it is dragged to where it belongs, in its own section
 * or another, or moved with the arrow keys while the handle has the
 * keyboard. Where it is let go is sent to the forum, which keeps it as the
 * next version, and the page is read again from there: what is on the page
 * is always what is kept.
 */
(() => {
  const PLACE = "outer-place";

  /* after a move the page is read again: put the reader back where they were, with the handle they held */
  try {
    const kept = JSON.parse(sessionStorage.getItem(PLACE) || "null");
    sessionStorage.removeItem(PLACE);
    if (kept) {
      window.scrollTo(0, kept.y);
      if (kept.focus) document.querySelector(`#block-${CSS.escape(kept.focus)} [data-grip]`)?.focus({ preventScroll: true });
    }
  } catch {
    // a browser that keeps nothing for a page: the reader is left at its head
  }

  const root = document.querySelector("[data-outer][data-edits]");
  if (!root) return;
  const csrf = root.querySelector('input[name="_csrf"]')?.value;
  if (!csrf) return;

  /* the first page holds a quotation or a line, and nothing else */
  const fits = (block, shelf) => shelf.dataset.shelf !== "opening" || ["quote", "lines"].includes(block.dataset.kind);

  let busy = false;

  /** sends a change, and reads the page again whether or not it was kept, so that the page says what is so */
  async function send(path, fields, focus = "") {
    if (busy) return;
    busy = true;
    root.classList.add("is-saving");
    let said = "";
    try {
      const answer = await fetch(path, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ _csrf: csrf, ...fields }),
        credentials: "same-origin",
      });
      if (!answer.ok) said = (await answer.json().catch(() => null))?.error || "That could not be saved. The page will be read again.";
    } catch {
      said = "The forum could not be reached. The page will be read again.";
    }
    if (said) window.alert(said);
    try {
      sessionStorage.setItem(PLACE, JSON.stringify({ y: window.scrollY, focus }));
    } catch {
      // nothing is kept, and the page opens at its head
    }
    // without the part of the address that names a block, which the page would otherwise go to
    window.location.replace(window.location.pathname);
  }

  const blocks = () => [...root.querySelectorAll(".outer-block")];
  const shelves = () => [...root.querySelectorAll("[data-shelf]")];

  /* the line that shows where a block would go if it were let go now */
  const mark = document.createElement("li");
  mark.className = "outer-drop";
  mark.setAttribute("aria-hidden", "true");

  let held = null; // the block being dragged
  let pointer = 0;
  let creep = 0; // the frame in which the page is scrolled while a block is held near its edge
  let lastY = 0;

  /** where a block held at this height would go: { list, before } with `before` the block it would stand over, or null for the foot */
  function spot(y) {
    const all = shelves().filter((shelf) => fits(held, shelf));
    if (!all.length) return null;
    // the section the pointer is in, or the nearest to it
    let shelf = all[0];
    let least = Infinity;
    for (const each of all) {
      const box = each.getBoundingClientRect();
      const away = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0;
      if (away < least) (least = away), (shelf = each);
    }
    const list = shelf.querySelector("[data-blocks]");
    for (const block of list.querySelectorAll(":scope > .outer-block")) {
      if (block === held) continue;
      const box = block.getBoundingClientRect();
      if (y < box.top + box.height / 2) return { list, before: block };
    }
    return { list, before: null };
  }

  function show(y) {
    const to = spot(y);
    if (!to) return mark.remove();
    if (to.before) to.list.insertBefore(mark, to.before);
    else to.list.append(mark);
  }

  function scrolling() {
    const edge = 70;
    const by = lastY < edge ? -Math.ceil((edge - lastY) / 5) : lastY > window.innerHeight - edge ? Math.ceil((lastY - (window.innerHeight - edge)) / 5) : 0;
    if (by) {
      window.scrollBy(0, by);
      show(lastY);
    }
    creep = held ? requestAnimationFrame(scrolling) : 0;
  }

  function release(keep) {
    if (!held) return;
    const block = held;
    const grip = block.querySelector("[data-grip]");
    cancelAnimationFrame(creep);
    grip.releasePointerCapture?.(pointer);
    block.classList.remove("is-dragging");
    document.documentElement.classList.remove("is-dragging-block");
    held = null;
    const list = mark.parentElement;
    if (!keep || !list) return mark.remove();
    // what it would follow: the block before the line, passing over the one that is held
    let before = mark.previousElementSibling;
    if (before === block) before = before.previousElementSibling;
    const after = before?.dataset.key || "";
    const section = list.closest("[data-shelf]").dataset.shelf;
    // let go where it already was, it is moved nowhere
    let was = block.previousElementSibling;
    if (was === mark) was = was.previousElementSibling;
    const same = block.parentElement === list && (was?.dataset.key || "") === after;
    mark.remove();
    if (!same) send(`/outer/blocks/${block.dataset.key}/move`, { section, after }, block.dataset.key);
  }

  for (const block of blocks()) {
    const grip = block.querySelector("[data-grip]");
    if (!grip) continue;
    grip.hidden = false;

    grip.addEventListener("pointerdown", (event) => {
      if (busy || held || (event.pointerType === "mouse" && event.button !== 0)) return;
      event.preventDefault();
      held = block;
      pointer = event.pointerId;
      lastY = event.clientY;
      grip.setPointerCapture(pointer);
      block.classList.add("is-dragging");
      document.documentElement.classList.add("is-dragging-block");
      show(lastY);
      creep = requestAnimationFrame(scrolling);
    });
    grip.addEventListener("pointermove", (event) => {
      if (held !== block || event.pointerId !== pointer) return;
      lastY = event.clientY;
      show(lastY);
    });
    grip.addEventListener("pointerup", (event) => held === block && event.pointerId === pointer && release(true));
    grip.addEventListener("pointercancel", () => held === block && release(false));

    /* with the keyboard: the arrows move it a place, into the next section at the end of its own */
    grip.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && held) return release(false);
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      send(`/outer/blocks/${block.dataset.key}/nudge`, { way: event.key === "ArrowUp" ? "up" : "down" }, block.dataset.key);
    });
  }

  window.addEventListener("keydown", (event) => event.key === "Escape" && held && release(false));
})();
