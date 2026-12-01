/*
 * The page the corpus is kept from. Without this it still works: each piece
 * has its status in a list and its boxes to tick, each with a button beside
 * it to set it by, and the pieces stay in the order they are in. With it, a
 * status is saved as soon as it is chosen and a box as soon as it is ticked,
 * and a piece is moved up or down its table by the handle at the start of
 * its row, dragged or with the arrow keys. A row that is dragged goes with
 * the hand, and the rows it passes slide out of its way.
 */

(() => {
  "use strict";

  // what was just done is said for those who cannot see it happen
  const said = document.createElement("p");
  said.className = "visually-hidden";
  said.setAttribute("role", "status");
  document.getElementById("main")?.append(said);
  const say = (words) => {
    said.textContent = "";
    // said again even when it is the same words as last time
    requestAnimationFrame(() => (said.textContent = words));
  };

  const post = (form) =>
    fetch(form.action, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams(new FormData(form)),
    });

  /* ------------------------------------------------------------- status */

  for (const form of document.querySelectorAll("form[data-status]")) {
    const select = form.querySelector("select");
    const button = form.querySelector("button");
    if (!select) continue;
    if (button) button.hidden = true;
    let was = select.value;
    select.addEventListener("change", async () => {
      select.disabled = false;
      form.classList.add("is-saving");
      try {
        const response = await post(form);
        if (!response.ok) throw new Error(String(response.status));
        was = select.value;
        say(`${select.selectedOptions[0]?.textContent || "Status"}: saved.`);
      } catch {
        // put back to what it is known to be, and said
        select.value = was;
        say("That could not be saved. Try again.");
        window.alert("That status could not be saved. Try again.");
      } finally {
        form.classList.remove("is-saving");
      }
    });
  }

  /* -------------------------------------------------------------- boxes */

  // whether a piece is published, and whether it is for the wider public: each saved as it is ticked
  for (const form of document.querySelectorAll("form[data-tick]")) {
    const box = form.querySelector('input[type="checkbox"]');
    const button = form.querySelector("button");
    if (!box) continue;
    if (button) button.hidden = true;
    const what = box.name === "published" ? "Published" : "Missionaria";
    box.addEventListener("change", async () => {
      form.classList.add("is-saving");
      try {
        const response = await post(form);
        if (!response.ok) throw new Error(String(response.status));
        say(`${what}: ${box.checked ? "yes" : "no"}. Saved.`);
      } catch {
        // put back to what it is known to be, and said
        box.checked = !box.checked;
        say("That could not be saved. Try again.");
        window.alert("That could not be saved. Try again.");
      } finally {
        form.classList.remove("is-saving");
      }
    });
  }

  /* -------------------------------------------------------------- order */

  const orderForm = document.querySelector("form[data-order-form]");
  if (!orderForm) return;

  const rowsOf = (body) => [...body.querySelectorAll(":scope > tr[data-id]")];
  const orderOf = (body) => rowsOf(body).map((row) => row.dataset.id).join(" ");

  // one saving at a time for each table, and always the latest order
  const saving = new WeakMap();
  async function keep(body) {
    if (saving.get(body)) return saving.set(body, "again");
    saving.set(body, "now");
    orderForm.elements.ids.value = orderOf(body);
    let kept = false;
    try {
      kept = (await post(orderForm)).ok;
    } catch {
      kept = false;
    }
    const again = saving.get(body) === "again";
    saving.delete(body);
    if (again) return keep(body);
    say(kept ? "Order saved." : "The order could not be saved.");
    if (!kept) window.alert("The new order could not be saved. Load the page again to see the order as it stands.");
  }

  for (const body of document.querySelectorAll("tbody[data-order]")) {
    let came = orderOf(body);
    const settle = () => {
      const now = orderOf(body);
      if (now === came) return;
      came = now;
      keep(body);
    };

    for (const row of rowsOf(body)) {
      const grip = row.querySelector("[data-grip]");
      if (!grip) continue;
      grip.hidden = false;

      /*
       * By hand. The row that is held goes with the pointer, lifted a little off the page, and
       * is not put anywhere until it is let go. What it has passed makes room: each row between
       * where it was and where it now hangs slides the held row's height the other way. Let go,
       * it settles into the gap, and only then is the table itself put in the new order.
       */
      let held = null; // { id, rows, at, to, tops, heights, grabbed, low, high, y } while a row is carried
      const slid = (other, by) => (other.style.transform = by ? `translateY(${by}px)` : "");

      grip.addEventListener("pointerdown", (event) => {
        if (event.button > 0 || held) return;
        const rows = rowsOf(body);
        const boxes = rows.map((each) => each.getBoundingClientRect());
        const at = rows.indexOf(row);
        held = {
          id: event.pointerId,
          rows,
          at,
          to: at,
          tops: boxes.map((box) => box.top + window.scrollY),
          heights: boxes.map((box) => box.height),
          // where in the page the pointer took hold, which the row keeps under it
          grabbed: event.clientY + window.scrollY,
          // and how far it can be carried: no further than the first row's place, or the last's
          low: boxes[0].top - boxes[at].top,
          high: boxes[boxes.length - 1].bottom - boxes[at].bottom,
        };
        held.y = event.clientY;
        grip.setPointerCapture(held.id);
        row.classList.add("is-moving");
        body.classList.add("is-ordering");
        requestAnimationFrame(edge);
        event.preventDefault();
      });

      /** puts the held row where the pointer has it, and has the rows it has passed make room */
      const carry = () => {
        const { rows, at, tops, heights } = held;
        const by = Math.min(held.high, Math.max(held.low, held.y + window.scrollY - held.grabbed));
        slid(row, by);
        // the place it would take: past every row whose middle its own middle has crossed
        const middle = tops[at] + heights[at] / 2 + by;
        let to = at;
        while (to < rows.length - 1 && middle > tops[to + 1] + heights[to + 1] / 2) to++;
        while (to > 0 && middle < tops[to - 1] + heights[to - 1] / 2) to--;
        held.to = to;
        rows.forEach((other, i) => {
          if (other === row) return;
          slid(other, i > at && i <= to ? -heights[at] : i < at && i >= to ? heights[at] : 0);
        });
      };
      /** while a row is held near the top or the bottom of the window, the page moves under it */
      const edge = () => {
        if (!held) return;
        const near = 56;
        const push = held.y < near ? held.y - near : held.y > window.innerHeight - near ? held.y - (window.innerHeight - near) : 0;
        if (push) {
          window.scrollBy(0, Math.max(-14, Math.min(14, push / 3)));
          carry();
        }
        requestAnimationFrame(edge);
      };
      grip.addEventListener("pointermove", (event) => {
        if (!held || event.pointerId !== held.id) return;
        held.y = event.clientY;
        carry();
      });

      const drop = (event) => {
        if (!held || event.pointerId !== held.id) return;
        const { rows, at, to, tops, heights } = held;
        held = null;
        // where the row comes to rest, measured from where it began
        let rest = 0;
        if (to > at) rest = tops[to] + heights[to] - (tops[at] + heights[at]);
        else if (to < at) rest = tops[to] - tops[at];
        const finish = () => {
          row.removeEventListener("transitionend", finish);
          clearTimeout(timer);
          // the table is put in the order that was shown, and nothing slides any more
          body.classList.add("is-settled");
          if (to > at) rows[to].after(row);
          else if (to < at) rows[to].before(row);
          for (const each of rows) slid(each, 0);
          row.classList.remove("is-moving", "is-dropping");
          body.classList.remove("is-ordering");
          // read, so that the rows are where they belong before they may slide again
          void body.offsetHeight;
          body.classList.remove("is-settled");
          settle();
        };
        row.classList.add("is-dropping");
        row.addEventListener("transitionend", finish);
        // should the row already be there, or the browser not say when it has arrived
        const timer = setTimeout(finish, 220);
        slid(row, rest);
      };
      grip.addEventListener("pointerup", drop);
      grip.addEventListener("pointercancel", drop);

      /* by the keys: up and down a row at a time, to the top with Home and the bottom with End */
      grip.addEventListener("keydown", (event) => {
        const rows = rowsOf(body);
        const at = rows.indexOf(row);
        const to = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: rows.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        if (to < 0 || to >= rows.length || to === at) return;
        if (to < at) rows[to].before(row);
        else rows[to].after(row);
        grip.focus();
        say(`Now ${to + 1} of ${rows.length}.`);
        settle();
      });
    }
  }
})();
