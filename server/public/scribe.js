/*
 * The page the corpus is kept from, and the list of the members, which is
 * put in order the same way. Without this they still work: each piece has
 * its status in a list and its boxes to tick, each with a button beside it
 * to set it by, and the rows stay in the order they are in. With it, a
 * status is saved as soon as it is chosen and a box as soon as it is ticked,
 * and a row is moved up or down its table: by the handle at its start,
 * dragged or with the arrow keys, or with a mouse by taking hold of the row
 * anywhere on it, its title among the rest, and drawing it up or down: only
 * a box to tick or a list to choose from is left to be what it is. A row
 * that is dragged goes with the hand, and the rows it passes slide out of
 * its way.
 *
 * A title is struck through or highlighted, and a note is kept, without the
 * page being loaded again. And the chatbox of a piece, pressed, opens the
 * box of what has been said of it, which stays open until something else
 * is pressed. What is said there is sent, reworded, deleted, marked as
 * resolved and opened again where it stands, and the number on the chatbox
 * kept to what is not yet dealt with.
 *
 * A piece of the apocrypha is moved to the foundations by its row: where
 * that leaves something behind, it is asked about first.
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
    // who a piece that needs review waits for: a box that comes up beside the status when that one is chosen
    // (it stands outside the form, after the flag, and is the form's all the same)
    const reviewer = form.elements.reviewer ?? null;
    if (!select) continue;
    if (button) button.hidden = true;
    // the list is as wide as the status it says, so that its caret stands right after the word: where the
    // browser cannot be told so in the stylesheet, it is measured here, and again whenever another is chosen
    const fit = () => {
      if (window.CSS?.supports?.("field-sizing", "content")) return;
      const ruler = document.createElement("span");
      ruler.className = "ledger__ruler";
      ruler.textContent = select.selectedOptions[0]?.textContent || "";
      select.after(ruler);
      const wide = ruler.getBoundingClientRect().width;
      ruler.remove();
      if (wide > 0) select.style.width = `${Math.ceil(wide) + 20}px`;
    };
    fit();
    select.addEventListener("change", fit);
    let was = select.value;
    let whom = reviewer?.value ?? "";
    const waits = () => select.value === "needs-review";
    const showReviewer = () => {
      if (!reviewer) return;
      reviewer.hidden = reviewer.disabled = !waits();
    };
    const save = async (what) => {
      form.classList.add("is-saving");
      try {
        const response = await post(form);
        if (!response.ok) throw new Error(String(response.status));
        was = select.value;
        if (reviewer && waits()) whom = reviewer.value;
        say(what());
      } catch {
        // put back to what it is known to be, and said
        select.value = was;
        fit();
        if (reviewer) reviewer.value = whom;
        showReviewer();
        say("That could not be saved. Try again.");
        window.alert("That status could not be saved. Try again.");
      } finally {
        form.classList.remove("is-saving");
      }
    };
    select.addEventListener("change", async () => {
      select.disabled = false;
      showReviewer();
      await save(() => `${select.selectedOptions[0]?.textContent || "Status"}: saved.`);
      // the box is come to at once, to say who: what is typed there is kept when it is left, or on Enter
      if (reviewer && waits() && select.value === was) {
        reviewer.focus();
        reviewer.select();
      }
    });
    if (reviewer) {
      const keep = () => {
        const typed = reviewer.value.replace(/\s+/g, " ").trim();
        reviewer.value = typed;
        if (!waits() || typed === whom) return;
        save(() => (typed ? `${typed} is to review it: saved.` : "Nobody is named to review it: saved."));
      };
      reviewer.addEventListener("change", keep);
      reviewer.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          reviewer.blur();
        } else if (event.key === "Escape") {
          reviewer.value = whom;
          reviewer.blur();
        }
      });
    }
  }

  /* -------------------------------------------------------------- marks */

  // a title struck through, or highlighted: the button says which it now is, and asks for the other the next time
  for (const form of document.querySelectorAll("form[data-mark]")) {
    const key = form.dataset.mark;
    const button = form.querySelector("button");
    const next = form.elements[key];
    const row = form.closest("tr");
    if (!button || !next || !row) continue;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (form.classList.contains("is-saving")) return;
      form.classList.add("is-saving");
      const on = next.value === "1";
      try {
        const response = await post(form);
        if (!response.ok) throw new Error(String(response.status));
        row.classList.toggle(key === "struck" ? "is-struck" : "is-highlit", on);
        button.setAttribute("aria-pressed", on ? "true" : "false");
        next.value = on ? "0" : "1";
        say(key === "struck" ? (on ? "Struck through." : "No longer struck through.") : on ? "Highlighted." : "No longer highlighted.");
      } catch {
        say("That could not be saved. Try again.");
        window.alert("That could not be saved. Try again.");
      } finally {
        form.classList.remove("is-saving");
      }
    });
  }

  /* -------------------------------------------------------------- notes */

  // what is noted of one of the foundations: kept when the box is left, or on Enter
  for (const form of document.querySelectorAll("form[data-note]")) {
    const note = form.elements.note;
    const button = form.querySelector("button");
    if (!note) continue;
    if (button) button.hidden = true;
    let was = note.value;
    const keep = async () => {
      const typed = note.value.replace(/\s+/g, " ").trim();
      note.value = typed;
      if (typed === was) return;
      form.classList.add("is-saving");
      try {
        const response = await post(form);
        if (!response.ok) throw new Error(String(response.status));
        was = typed;
        say(typed ? "Note saved." : "Note taken off.");
      } catch {
        note.value = was;
        say("That could not be saved. Try again.");
        window.alert("That note could not be saved. Try again.");
      } finally {
        form.classList.remove("is-saving");
      }
    };
    note.addEventListener("change", keep);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      keep();
    });
    note.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        note.blur();
      } else if (event.key === "Escape") {
        note.value = was;
        note.blur();
      }
    });
  }

  /* --------------------------------------------------------------- move */

  // to the foundations, which is not undone: asked about first where the piece has something the move leaves behind
  for (const form of document.querySelectorAll("form[data-move]")) {
    form.addEventListener("submit", (event) => {
      const leaves = form.dataset.leaves;
      if (!leaves || form.elements.sure) return;
      const asked = `Move “${form.dataset.name}” to Foundations?\n\nThis discards ${leaves}: Foundations hold a PDF or a link, not text. It cannot be moved back to Apocrypha.`;
      if (!window.confirm(asked)) return event.preventDefault();
      const sure = document.createElement("input");
      sure.type = "hidden";
      sure.name = "sure";
      sure.value = "1";
      form.append(sure);
    });
  }

  /* -------------------------------------------------------------- flags */

  const flags = [...document.querySelectorAll("details[data-flag]")];
  // the one that is open, which stays open until something else is pressed
  let opened = null;
  const shut = (flag) => {
    flag.open = false;
    if (opened === flag) opened = null;
  };
  /* what each thing done in the box is called once it is done */
  const DONE = { comment: "Comment added.", resolve: "Resolved.", reopen: "Reopened.", edit: "Comment changed.", remove: "Comment deleted." };
  for (const flag of flags) {
    const mark = flag.querySelector("summary");
    const list = flag.querySelector("[data-flag-list]");
    const form = flag.querySelector("form[data-flag-form]");
    const count = flag.querySelector("[data-flag-count]");
    if (!mark || !list || !form) continue;
    const words = form.elements.body;
    const name = mark.getAttribute("aria-label").replace(/: \d+$/, "");
    const raised = () => flag.classList.contains("is-raised");
    const open = () => {
      for (const other of flags) if (other !== flag) shut(other);
      opened = flag;
      flag.open = true;
      // a box that would run off the side of the window opens the other way
      flag.classList.remove("flag--left");
      const box = flag.querySelector(".flag__box")?.getBoundingClientRect();
      if (box && box.right > document.documentElement.clientWidth - 8) flag.classList.add("flag--left");
    };

    // pressed, it opens and stays; pressed again, it closes
    mark.addEventListener("click", (event) => {
      event.preventDefault();
      if (flag.open) return shut(flag);
      open();
      if (!raised()) words.focus();
    });
    // (whatever in it is come to with the keyboard, it is the open one)
    flag.addEventListener("focusin", (event) => {
      if (event.target !== mark && opened !== flag) open();
    });

    /* the three dots of a comment, and what is under them: one such list open at a time */
    const menus = () => [...flag.querySelectorAll("details[data-flag-menu][open]")];
    /** a comment that is being reworded has the box it is reworded in where its words were: this puts them back */
    const restore = (edit) => {
      const comment = edit.closest(".flag__comment");
      const rework = comment?.querySelector("details[data-flag-rework]");
      if (!comment || !rework) return;
      edit.reset();
      edit.querySelector("[data-flag-cancel]").hidden = true;
      rework.append(edit);
      rework.open = false;
      comment.classList.remove("is-reworked");
    };
    // (a list that opens or closes does not say so to what holds it, and is listened for on its way down)
    flag.addEventListener(
      "toggle",
      (event) => {
        const what = event.target;
        if (what.matches?.("details[data-flag-menu]") && what.open) {
          for (const other of menus()) if (other !== what) other.open = false;
        } else if (what.matches?.("details[data-flag-rework]") && what.open) {
          // Edit: the comment's words give way to the box they are reworded in, and the list is put away
          const comment = what.closest(".flag__comment");
          const edit = what.querySelector("form[data-flag-act='edit']");
          if (!comment || !edit) return;
          for (const each of flag.querySelectorAll(".flag__comment.is-reworked form[data-flag-act='edit']")) restore(each);
          comment.append(edit);
          comment.classList.add("is-reworked");
          edit.querySelector("[data-flag-cancel]").hidden = false;
          for (const menu of menus()) menu.open = false;
          const box = edit.elements.body;
          grow(box);
          box.focus();
          box.setSelectionRange(box.value.length, box.value.length);
        }
      },
      true
    );
    flag.addEventListener("click", (event) => {
      const cancel = event.target.closest("[data-flag-cancel]");
      if (cancel) return restore(cancel.closest("form"));
    });
    // pressing anywhere else in the box puts the open list away
    flag.addEventListener("pointerdown", (event) => {
      for (const menu of menus()) if (!menu.contains(event.target)) menu.open = false;
    });
    flag.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !flag.open) return;
      // first what is open within it: a comment being reworded, a list
      const edit = event.target.closest?.(".flag__comment.is-reworked form[data-flag-act='edit']");
      if (edit) return restore(edit);
      const menu = menus()[0];
      if (menu) return void (menu.open = false);
      shut(flag);
      mark.focus();
    });

    /** a box that is written in is as tall as what is written in it */
    function grow(box) {
      box.style.height = "auto";
      if (box.value) box.style.height = `${box.scrollHeight + 2}px`;
      else box.style.removeProperty("height");
    }
    flag.addEventListener("input", (event) => {
      if (event.target.matches?.("textarea")) grow(event.target);
    });

    /** what the box now holds, as the forum answers it: every comment of the piece, and how many are not dealt with */
    const shown = ({ html, count: open }) => {
      list.innerHTML = html;
      flag.classList.toggle("is-raised", open > 0);
      if (count) count.textContent = open > 0 ? String(open) : "";
      mark.title = open > 0 ? `${open} ${open === 1 ? "comment" : "comments"}` : "Comment";
      mark.setAttribute("aria-label", open > 0 ? `${name}: ${open}` : name);
      words.placeholder = open > 0 ? "Reply" : "Comment";
    };
    const send = async (asked, extra = {}) => {
      const body = new URLSearchParams(new FormData(asked));
      for (const [key, value] of Object.entries(extra)) body.set(key, value);
      const response = await fetch(asked.action, { method: "POST", headers: { Accept: "application/json" }, body });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok || typeof answer.html !== "string") throw new Error(answer.error || "That could not be saved. Try again.");
      shown(answer);
    };
    // everything that is done in the box is done where it stands (the forms of the list are made anew each time)
    flag.addEventListener("submit", async (event) => {
      const asked = event.target;
      const act = asked === form ? "comment" : asked.dataset.flagAct;
      if (!act) return;
      event.preventDefault();
      // (what is asked about first is asked here, and not again by the page)
      event.stopPropagation();
      const by = event.submitter;
      if (by?.dataset.confirm && !window.confirm(by.dataset.confirm)) return;
      if (flag.classList.contains("is-saving")) return;
      flag.classList.add("is-saving");
      try {
        await send(asked, by?.name ? { [by.name]: by.value } : {});
        if (act === "comment") {
          words.value = "";
          grow(words);
        }
        say(DONE[act] || "Saved.");
      } catch (error) {
        say(error.message);
        window.alert(error.message);
      } finally {
        flag.classList.remove("is-saving");
      }
    });
    // Enter sends what was written, and Shift with Enter begins a new line
    flag.addEventListener("keydown", (event) => {
      const box = event.target;
      if (!box.matches?.("textarea") || event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      if (box.value.trim()) box.form.requestSubmit();
    });
  }
  // pressing anywhere else closes the one that is open
  document.addEventListener("pointerdown", (event) => {
    if (opened && !opened.contains(event.target)) shut(opened);
  });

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
    body.classList.add("is-orderable");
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
      let taken = null; // { id, x, y } while a row has been pressed with a mouse and not yet drawn anywhere
      // (it is the cells of a row that are moved, by an amount the row names: not every browser will move a table's row)
      const slid = (other, by) => (by ? other.style.setProperty("--slide", `${by}px`) : other.style.removeProperty("--slide"));

      /** takes the row up: `from` is where down the window the pointer took hold of it, and `by` what the pointer is kept to */
      const lift = (event, from, by) => {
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
          grabbed: from + window.scrollY,
          // and how far it can be carried: no further than the first row's place, or the last's
          low: boxes[0].top - boxes[at].top,
          high: boxes[boxes.length - 1].bottom - boxes[at].bottom,
        };
        held.y = event.clientY;
        by.setPointerCapture(held.id);
        row.classList.add("is-moving");
        body.classList.add("is-ordering");
        // nothing on the page is left selected by the press that took the row up
        window.getSelection()?.removeAllRanges();
        requestAnimationFrame(edge);
      };

      // by its handle, or anywhere in the cell the handle stands in: the row is taken up at once
      (grip.closest("td") ?? grip).addEventListener("pointerdown", (event) => {
        if (event.button > 0 || held) return;
        lift(event, event.clientY, grip);
        carry();
        event.preventDefault();
      });

      // with a mouse, anywhere else on the row, its title and the links at its end included: the row is taken up
      // once it has been drawn a very little way up or down, however far along, so that a press is still a
      // press. Until then the pointer is followed wherever it goes, since a quick hand is off the row before
      // it is heard of there. (The words of such a row are not selected by drawing across them: see forum.css.)
      const drawn = (event) => {
        if (!taken || event.pointerId !== taken.id) return;
        const dy = Math.abs(event.clientY - taken.y);
        if (dy < 3) return;
        const from = taken.y;
        const link = taken.link;
        release();
        // a title that was taken hold of is not followed when it is let go
        if (link) unpressed();
        lift(event, from, row);
        carry();
      };
      /** the press that carried a row is not also a press on the link it began on */
      const unpressed = () => {
        const stop = (event) => {
          event.preventDefault();
          event.stopPropagation();
        };
        document.addEventListener("click", stop, { capture: true, once: true });
        // and if no press follows, as when the row is let go off the link, nothing later is stopped in its place
        const clear = () => setTimeout(() => document.removeEventListener("click", stop, { capture: true }), 80);
        document.addEventListener("pointerup", clear, { once: true });
        document.addEventListener("pointercancel", clear, { once: true });
      };
      const release = () => {
        taken = null;
        document.removeEventListener("pointermove", drawn);
        document.removeEventListener("pointerup", release);
        document.removeEventListener("pointercancel", release);
      };
      // (a link taken hold of with a mouse would otherwise be dragged off the page as a link is)
      row.addEventListener("dragstart", (event) => event.preventDefault());
      row.addEventListener("pointerdown", (event) => {
        if (event.pointerType !== "mouse" || event.button > 0 || held || taken) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (event.target.closest("button, select, input, label, textarea, details")) return;
        taken = { id: event.pointerId, x: event.clientX, y: event.clientY, link: Boolean(event.target.closest("a")) };
        document.addEventListener("pointermove", drawn);
        document.addEventListener("pointerup", release);
        document.addEventListener("pointercancel", release);
      });

      /** puts the held row where the pointer has it, and has the rows it has passed make room */
      const carry = () => {
        const { rows, at, tops, heights } = held;
        const by = Math.min(held.high, Math.max(held.low, held.y + window.scrollY - held.grabbed));
        slid(row, by);
        // the place it would take: past every row whose middle the edge it leads with has crossed, so that a row
        // gives way as soon as the held one is half over it, and the first place and the last can be reached
        const top = tops[at] + by;
        const bottom = top + heights[at];
        let to = at;
        if (by > 0) while (to < rows.length - 1 && bottom > tops[to + 1] + heights[to + 1] / 2) to++;
        if (by < 0) while (to > 0 && top < tops[to - 1] + heights[to - 1] / 2) to--;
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
      // what the handle is sent comes up to the row, so the row hears of both
      row.addEventListener("pointermove", (event) => {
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
        let done = false;
        const finish = () => {
          // (each cell of the row says when it has arrived, and the first to is enough)
          if (done) return;
          done = true;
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
        const timer = setTimeout(finish, 200);
        slid(row, rest);
      };
      row.addEventListener("pointerup", drop);
      row.addEventListener("pointercancel", drop);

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
