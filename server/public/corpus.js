/*
 * The corpus. Without this it is its claims, a list; the foundations, a
 * drawing in which every title is a link; and under that the list of the
 * apocrypha. With this, the drawing is given the height of the window; it is
 * zoomed by pinching it, or by scrolling with Ctrl or ⌘ held, and moved by
 * dragging, with no buttons for either; and selecting a title says what it
 * is in a panel: its name, who made it and what kind of thing it is, and
 * folded under that its notes, with the way to read it. Where a drawing has
 * lines, pointing at a title picks out what it touches.
 *
 * Behind the foundations is the figure the corpus is kept by. She is no
 * part of the drawing: she stands at the middle of it, the same size
 * however it is zoomed.
 *
 * In Editor Mode, which the admins have, the page comes marked data-arrange,
 * and every title can be dragged to where it belongs (or moved with the
 * arrow keys). Several are moved at once by selecting them first: a title is
 * selected by clicking it, and so is every title in an area swept out with
 * Shift held. A selected title has a handle at its edge, and dragging that
 * (or pressing [ and ]) gives it its shape: how many letters go to a line of
 * it. Saving sends where each title stands and the shapes that were given:
 * until then the corpus everyone reads is as it was. And a title that is
 * clicked opens its panel as a form (its title, its type, whether it is
 * published, its notes), which is saved where it stands.
 */

(() => {
  "use strict";

  const graphs = [...document.querySelectorAll("[data-graph]")];
  if (graphs.length === 0) return;
  const page = graphs[0].closest("[data-corpus]");
  const footer = document.querySelector(".footer");
  // the whole corpus is one page that is scrolled, of which the drawing is a part; a part of the corpus is one drawing, and the page
  const whole = Boolean(page?.classList.contains("corpus--whole"));
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  /*
   * How tall a drawing is. In the whole corpus it is a part of a page that is scrolled: it is given
   * nearly the height of the window, so that with its name over it, it fills the window when it is
   * come to. A part of the corpus is the page: it takes what is left of the window under the menu
   * and the page's title and over the foot of the page. The figure behind the foundations is the
   * size she is by this.
   */
  function room() {
    const top = graphs[0].parentElement.getBoundingClientRect().top + window.scrollY;
    const height = whole
      ? Math.max(380, Math.min(window.innerHeight - 84, 1100))
      : Math.max(380, window.innerHeight - top - (footer?.offsetHeight ?? 0) - 6);
    page?.style.setProperty("--sheet-height", `${Math.round(height)}px`);
    return height;
  }

  /* where the size the chosen title's box was drawn out to is kept, so that it is that size the next time */
  const CARD_KEY = "gesserit.corpus.card";

  // every drawing on the page, as what the page asks of it: see the end of live()
  const sheets = graphs.map(live);

  /*
   * A page that links to a piece's place on the corpus (/corpus#p12) arrives with it chosen, in the
   * drawing it is in. The drawing is brought into the window, and the panel that says what the piece is is
   * ringed with light for a moment, so that it is seen. A piece that is not drawn is found by the browser
   * itself: one of the apocrypha is a row of their list.
   */
  function arrive() {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!/^p\d+$/.test(id)) return;
    const found = sheets.find((each) => each.nodes.has(id));
    if (!found || !found.choose) return;
    for (const each of sheets) if (each !== found) each.choose?.(null);
    found.choose(id, { lit: true });
    found.bringIntoView(found.nodes.get(id));
    // the drawing is a part of the page: it is brought to the middle of the window
    if (whole) {
      const frame = found.graph.parentElement.getBoundingClientRect();
      window.scrollTo({ top: Math.max(0, window.scrollY + frame.top - Math.max(0, (window.innerHeight - frame.height) / 2)) });
    }
  }
  arrive();
  window.addEventListener("hashchange", arrive);

  // a page come back to (with the browser's Back, which keeps a page as it was left) shows all of each drawing again
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    for (const each of sheets) each.reset();
  });

  /** everything that is done with one drawing; gives back what the page asks of it */
  function live(graph) {
  const sheet = graph.querySelector("svg");
  const frame = graph.parentElement;
  const card = frame.querySelector("[data-graph-card]");

  // Editor Mode: its titles are there to be moved, and each opens the form it is changed with
  const arranging = graph.hasAttribute("data-arrange");

  /* ------------------------------------------- what a node touches */

  const edges = [...graph.querySelectorAll(".edge")];
  const nodes = new Map([...graph.querySelectorAll(".node")].map((node) => [node.dataset.id, node]));
  let chosen = null; // the node that has been selected, which stays picked out

  function pick(id) {
    // the rest falls back only where there are lines to say what a title touches
    graph.classList.toggle("is-focused", Boolean(id) && edges.length > 0);
    for (const lit of graph.querySelectorAll(".is-on")) lit.classList.remove("is-on");
    if (!id || !nodes.has(id)) return;
    nodes.get(id).classList.add("is-on");
    for (const edge of edges) {
      const { from, to } = edge.dataset;
      if (from !== id && to !== id) continue;
      edge.classList.add("is-on");
      nodes.get(from === id ? to : from)?.classList.add("is-on");
    }
  }

  // a title given the keyboard by being pressed is where the hand already is, and the window stays as it is
  let pressed = false;

  for (const [id, node] of nodes) {
    node.addEventListener("pointerenter", () => pick(id));
    node.addEventListener("pointerleave", () => pick(chosen));
    node.addEventListener("focus", () => {
      pick(id);
      if (!pressed) bringIntoView(node);
    });
    node.addEventListener("blur", () => pick(chosen));
  }

  /* ------------------------------------------------- zooming and moving */

  /*
   * The drawing keeps its own coordinates; what changes is the window onto
   * it, the SVG's viewBox. `view` is that window, in the drawing's units.
   */
  const [, , fullWidth, fullHeight] = sheet.getAttribute("viewBox").split(/\s+/).map(Number);
  const CLOSEST = 8;
  const FURTHEST = 0.6;
  /* text is drawn fifteen units tall: below this many pixels to the unit it cannot be read */
  const LEGIBLE = 0.7;
  let view = null;

  graph.classList.add("is-live");
  page?.classList.add("is-live");

  /* how much of the frame, top and bottom, is kept clear about the drawing when the whole of it is shown */
  const CLEAR = 26;

  /** the window that shows the whole drawing, in the frame's own proportions, with its middle in the middle */
  function all() {
    const { width, height } = sheet.getBoundingClientRect();
    const units = Math.max(fullWidth / width, fullHeight / Math.max(height - 2 * CLEAR, height / 2));
    const w = width * units;
    const h = height * units;
    return { x: (fullWidth - w) / 2, y: (fullHeight - h) / 2, w, h };
  }

  function show(next) {
    const full = all();
    const w = clamp(next.w, full.w / CLOSEST, full.w / FURTHEST);
    const h = (w * full.h) / full.w;
    // the middle of the window stays on the drawing, so it cannot be lost off the edge
    view = {
      x: clamp(next.x + (next.w - w) / 2, -w / 2, fullWidth - w / 2),
      y: clamp(next.y + (next.h - h) / 2, -h / 2, fullHeight - h / 2),
      w,
      h,
    };
    sheet.setAttribute("viewBox", [view.x, view.y, view.w, view.h].map((n) => n.toFixed(2)).join(" "));
  }

  /** zooms by `factor`, keeping still the point of the drawing under (clientX, clientY) */
  function zoomAt(factor, clientX, clientY) {
    const box = sheet.getBoundingClientRect();
    const px = clientX === undefined ? 0.5 : (clientX - box.left) / box.width;
    const py = clientY === undefined ? 0.5 : (clientY - box.top) / box.height;
    const full = all();
    const w = clamp(view.w / factor, full.w / CLOSEST, full.w / FURTHEST);
    const h = (w * view.h) / view.w;
    show({ x: view.x + px * (view.w - w), y: view.y + py * (view.h - h), w, h });
  }

  function moveBy(dx, dy) {
    const box = sheet.getBoundingClientRect();
    show({ ...view, x: view.x - (dx * view.w) / box.width, y: view.y - (dy * view.h) / box.height });
  }

  const placeOf = (node) => {
    const [x, y] = node.getAttribute("transform").match(/-?[\d.]+/g).map(Number);
    return { x, y };
  };

  /** moves the window, if it must, so that a node reached with the keyboard can be seen */
  function bringIntoView(node) {
    if (!view) return;
    const { x, y } = placeOf(node);
    const margin = view.w * 0.08;
    if (x > view.x + margin && x < view.x + view.w - margin && y > view.y + margin && y < view.y + view.h - margin) return;
    show({ ...view, x: x - view.w / 2, y: y - view.h / 2 });
  }

  /** gives the frame its size, and the window onto the drawing its first or its adjusted place */
  function settle() {
    const before = view && { cx: view.x + view.w / 2, cy: view.y + view.h / 2, zoom: all().w / view.w };
    const width = graph.clientWidth;
    // nothing can be worked out for a frame with no width; it is settled when it is given one
    if (!width) return;
    // the drawing is given its height: see room()
    sheet.style.height = `${Math.round(room())}px`;
    const full = all();
    if (before) {
      const w = full.w / before.zoom;
      const h = full.h / before.zoom;
      return show({ x: before.cx - w / 2, y: before.cy - h / 2, w, h });
    }
    // on a small screen the whole drawing would be too small to read: begin close enough,
    // on the node the page is about if there is one
    const pixelsPerUnit = sheet.getBoundingClientRect().width / full.w;
    if (pixelsPerUnit >= LEGIBLE) return show(full);
    const w = full.w * (pixelsPerUnit / LEGIBLE);
    const h = full.h * (pixelsPerUnit / LEGIBLE);
    const centre = graph.querySelector(".node.is-centre, .node[data-main]");
    const { x, y } = centre ? placeOf(centre) : { x: fullWidth / 2, y: fullHeight / 2 };
    show({ x: x - w / 2, y: y - h / 2, w, h });
  }

  settle();
  let width = graph.clientWidth;
  let tall = window.innerHeight;
  new ResizeObserver(() => {
    if (graph.clientWidth === width) return;
    width = graph.clientWidth;
    settle();
  }).observe(graph);
  // a window made taller or shorter gives the drawing more of the page, or less
  window.addEventListener("resize", () => {
    if (window.innerHeight === tall) return;
    tall = window.innerHeight;
    settle();
  });

  // scrolling with Ctrl or ⌘ held zooms, and so does a pinch on a trackpad, which
  // browsers report the same way; plain scrolling is left to move the page
  graph.addEventListener(
    "wheel",
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const step = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoomAt(Math.exp(-clamp(step, -60, 60) * 0.012), event.clientX, event.clientY);
    },
    { passive: false }
  );

  // Safari reports a trackpad pinch as a gesture of its own
  let gestureScale = 1;
  graph.addEventListener("gesturestart", (event) => {
    event.preventDefault();
    gestureScale = 1;
  });
  graph.addEventListener("gesturechange", (event) => {
    event.preventDefault();
    zoomAt(event.scale / gestureScale, event.clientX, event.clientY);
    gestureScale = event.scale;
  });

  // one pointer drags the drawing about; two pinch it
  const pointers = new Map();
  let dragged = false;
  let travelled = 0;

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  graph.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // while the corpus is arranged, a title that is pressed is carried, its edge reshapes it, and an area
    // is swept out with Shift held: the drawing stays where it is
    if (arranging && pointers.size === 0 && (reshape(event) || carry(event) || sweep(event))) return;
    if (pointers.size === 0) {
      dragged = false;
      travelled = 0;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });

  window.addEventListener("pointermove", (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    if (pointers.size === 1) {
      const dx = event.clientX - last.x;
      const dy = event.clientY - last.y;
      travelled += Math.hypot(dx, dy);
      // a hand is never quite still: a few pixels are a press, not a drag
      if (travelled > 5) {
        if (!dragged) graph.classList.add("is-dragging");
        dragged = true;
        moveBy(dx, dy);
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      return;
    }
    const before = spread();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = spread();
    dragged = true;
    if (before.distance > 0) zoomAt(after.distance / before.distance, after.x, after.y);
    moveBy(after.x - before.x, after.y - before.y);
  });

  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (event) => {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size === 0) graph.classList.remove("is-dragging");
    });
  }

  // a link would otherwise be picked up and carried off by the drag
  graph.addEventListener("dragstart", (event) => event.preventDefault());

  frame.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // what is typed in the panel of a title is typed there, and moves nothing
    if (event.target.closest?.("input, textarea, select")) return;
    if (arranging && nudge(event)) return;
    const step = 60;
    if (event.key === "+" || event.key === "=") zoomAt(1.5);
    else if (event.key === "-" || event.key === "_") zoomAt(1 / 1.5);
    else if (event.key === "0") show(all());
    else if (event.key === "ArrowLeft") moveBy(step, 0);
    else if (event.key === "ArrowRight") moveBy(-step, 0);
    else if (event.key === "ArrowUp") moveBy(0, step);
    else if (event.key === "ArrowDown") moveBy(0, -step);
    else if (event.key === "Escape") choose?.(null);
    else return;
    event.preventDefault();
  });

  /** shows all of the drawing again, with nothing chosen: as the page first came */
  function reset() {
    show(all());
    choose?.(null);
  }

  /* ------------------------------------------------ arranging the corpus */

  /*
   * Where each title has been put, by its id. Places are kept from the essay
   * at the centre, which stays where it is, so that they hold whatever the
   * size of the sheet comes to be.
   */
  const [originX, originY] = (graph.dataset.origin || "0 0").split(" ").map(Number);
  const arrangeForm = frame.querySelector("form[data-arrange-form]");
  let choose = null; // selects a title and says what it is; while the corpus is arranged there is no such thing
  const SVG = "http://www.w3.org/2000/svg";
  let moved = false; // something was moved or shaped, and is not saved yet
  let carried = null; // { id, node, x, y, scale, travelled } while titles are carried
  let swept = null; // { id, x, y, box, had } while an area is swept out
  let shaping = null; // { id, node, x, hw, longest, scale } while a title's edge is dragged
  let quiet = false; // the press that just ended was a sweep, and the click that follows it clears nothing
  const selected = new Set(); // the titles that are selected, which move together
  const shaped = new Map(); // by id, the letters to the line each title was given here: 0 for one let go back

  const piece = (node) => Boolean(node) && node.dataset.id[0] === "p";
  const movable = (node) => piece(node) && !node.hasAttribute("data-main");

  function put(node, x, y) {
    node.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    moved = true;
  }

  /** the room a title takes about its place, read from the plate behind it */
  function roomOf(node) {
    const plate = node.querySelector(".node__plate");
    const [x, y, width, height] = ["x", "y", "width", "height"].map((name) => Number(plate.getAttribute(name)));
    return { hw: width / 2, up: -y, down: height + y, left: x };
  }

  /** how long the longest line of a title is, in letters */
  const longestOf = (node) => Math.max(1, ...[...node.querySelectorAll(".node__title")].map((line) => line.textContent.length));

  /** where on the sheet a point of the window is */
  function sheetPoint(clientX, clientY) {
    const box = sheet.getBoundingClientRect();
    return { x: view.x + ((clientX - box.left) * view.w) / box.width, y: view.y + ((clientY - box.top) * view.h) / box.height };
  }

  /** the handle at the edge of a selected title, by which it is reshaped: set at the edge, or where it is being dragged to */
  function handle(node, at = roomOf(node).hw) {
    let grip = node.querySelector(".node__handle");
    if (!grip) {
      grip = document.createElementNS(SVG, "rect");
      grip.setAttribute("class", "node__handle");
      grip.setAttribute("width", "5");
      grip.setAttribute("height", "18");
      grip.setAttribute("y", "-9");
      grip.setAttribute("rx", "2.5");
      node.append(grip);
    }
    grip.setAttribute("x", (at + 1).toFixed(1));
  }

  /** selects a title, or lets go of it; with nothing said, whichever it is not */
  function select(node, on = !selected.has(node)) {
    if (on) selected.add(node);
    else selected.delete(node);
    node.classList.toggle("is-selected", on);
    if (on) handle(node);
    else node.querySelector(".node__handle")?.remove();
    // a title let go of puts its panel away
    if (!on && panelOf === node) panel(null);
  }

  /*
   * The panel of a title in Editor Mode: the form the work is changed with where it stands (its
   * title, its type, whether it is published, its notes), which the page keeps until the title
   * is clicked. Each is made once and kept, so that what was typed in one is still there when
   * it is come back to. It is saved without the page being loaded again, and the title is then
   * drawn as it now is.
   */
  const panels = new Map(); // by id, the form of each title that has been opened
  let panelOf = null; // the title whose panel is showing
  function panel(node) {
    panelOf = null;
    card.replaceChildren();
    card.hidden = true;
    if (!node) return;
    const id = node.dataset.id;
    if (!panels.has(id)) {
      const kept = [...frame.querySelectorAll("template[data-graph-edit]")].find((each) => each.dataset.graphEdit === id);
      const made = kept?.content.querySelector("form[data-node-form]")?.cloneNode(true);
      if (!made) return;
      panels.set(id, dressed(made, node));
    }
    panelOf = node;
    card.append(panels.get(id));
    card.hidden = false;
  }
  /** a panel's form, made to save where it stands and to close */
  function dressed(made, node) {
    const said = made.querySelector("[data-node-said]");
    const close = made.querySelector("[data-node-close]");
    if (close) {
      close.hidden = false;
      close.addEventListener("click", () => {
        panel(null);
        node.focus({ preventScroll: true });
      });
    }
    made.addEventListener("input", () => said && (said.textContent = ""));
    made.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (made.classList.contains("is-saving")) return;
      made.classList.add("is-saving");
      if (said) said.textContent = "Saving…";
      try {
        const response = await fetch(made.action, { method: "POST", headers: { Accept: "application/json" }, body: new URLSearchParams(new FormData(made)) });
        const answer = await response.json().catch(() => ({}));
        if (!response.ok || typeof answer.form !== "string") throw new Error(answer.error || "That could not be saved. Try again.");
        // the title says what it now is, and is drawn so, in the shape it has here
        node.dataset.name = answer.name;
        node.dataset.by = answer.by || "";
        node.setAttribute("aria-label", answer.detail);
        const tip = node.querySelector("title");
        if (tip) tip.textContent = answer.detail;
        node.classList.toggle("is-draft", Boolean(answer.draft));
        const drawn = await fetch(`/corpus/shape?${new URLSearchParams({ id: node.dataset.id, w: node.dataset.wrap || "0" })}`, { headers: { Accept: "application/json" } });
        if (drawn.ok) redraw(node, await drawn.json(), false);
        // and its panel is what the forum now holds of it
        const held = document.createElement("div");
        held.innerHTML = answer.form;
        const next = held.querySelector("form[data-node-form]");
        if (next) {
          panels.set(node.dataset.id, dressed(next, node));
          if (panelOf === node) card.replaceChildren(next);
          const told = next.querySelector("[data-node-said]");
          if (told) told.textContent = "Saved.";
        } else if (said) said.textContent = "Saved.";
      } catch (error) {
        if (said) said.textContent = error.message;
      } finally {
        made.classList.remove("is-saving");
      }
    });
    return made;
  }

  const selectNone = () => [...selected].forEach((node) => select(node, false));

  /** the titles a move is a move of: those selected, or with none selected the one named */
  const moving = (node) => (selected.size > 0 ? [...selected] : [node]).filter(movable);

  /** begins carrying the title under a pointer, if there is one; says whether it did */
  function carry(event) {
    const node = event.target.closest?.(".node");
    if (!piece(node)) return false;
    const box = sheet.getBoundingClientRect();
    carried = { id: event.pointerId, node, x: event.clientX, y: event.clientY, scale: view.w / box.width, travelled: 0 };
    // it is given the keyboard, so that the arrow keys move what is selected
    pressed = true;
    node.focus({ preventScroll: true });
    pressed = false;
    event.preventDefault();
    return true;
  }

  /** begins reshaping the title whose handle is under a pointer, if one is; says whether it did */
  function reshape(event) {
    const grip = event.target.closest?.(".node__handle");
    if (!grip) return false;
    const node = grip.closest(".node");
    const box = sheet.getBoundingClientRect();
    shaping = { id: event.pointerId, node, x: event.clientX, hw: roomOf(node).hw, longest: longestOf(node), scale: view.w / box.width };
    node.classList.add("is-shaping");
    event.preventDefault();
    return true;
  }

  /** begins sweeping out an area, with Shift held where there is no title; says whether it did */
  function sweep(event) {
    if (!event.shiftKey || event.target.closest?.(".node")) return false;
    const box = document.createElementNS(SVG, "rect");
    box.setAttribute("class", "graph__sweep");
    sheet.append(box);
    swept = { id: event.pointerId, ...sheetPoint(event.clientX, event.clientY), box, had: new Set(selected) };
    event.preventDefault();
    return true;
  }

  /*
   * A title is shaped by asking how it would be drawn with so many letters to the line, so that
   * it is seen as it will be kept. One asking at a time for each title, and always the latest.
   */
  const asking = new Map(); // by node, { busy, want } while a shape is being asked for
  async function shapeTo(node, w, step = 0) {
    const state = asking.get(node) || asking.set(node, { busy: false, want: null }).get(node);
    if (state.busy) return void (state.want = { w, step });
    state.busy = true;
    try {
      const query = new URLSearchParams({ id: node.dataset.id, w: String(w) });
      if (step) query.set("step", String(step));
      const response = await fetch(`/corpus/shape?${query}`, { headers: { Accept: "application/json" } });
      if (response.ok) redraw(node, await response.json());
    } catch {
      // it stays as it was drawn; the next asking may fare better
    }
    state.busy = false;
    const next = state.want;
    state.want = null;
    if (next && (next.step || next.w !== Number(node.dataset.wrap || 0))) shapeTo(node, next.w, next.step);
  }

  /** draws a title as it was answered: its plate and its lines, with the handle left where it is; `kept` false, where it is no new shape but the same title saying something else */
  function redraw(node, shape, kept = true) {
    const held = document.createElementNS(SVG, "g");
    held.innerHTML = shape.drawn;
    for (const old of [...node.children]) if (!old.matches("title, .node__handle")) old.remove();
    const grip = node.querySelector(".node__handle");
    if (grip) grip.before(...held.childNodes);
    else node.append(...held.childNodes);
    if (kept) {
      node.dataset.wrap = shape.w || "";
      shaped.set(node.dataset.id, shape.w);
      moved = true;
    }
    // the handle goes to the new edge, unless it is in the hand
    if (grip && shaping?.node !== node) handle(node);
  }

  window.addEventListener("pointermove", (event) => {
    if (carried && event.pointerId === carried.id) {
      const dx = event.clientX - carried.x;
      const dy = event.clientY - carried.y;
      carried.travelled += Math.hypot(dx, dy);
      carried.x = event.clientX;
      carried.y = event.clientY;
      // a hand is never quite still: a few pixels are a press, which selects, not a drag
      if (carried.travelled <= 4) return;
      if (!carried.lifted) {
        carried.lifted = true;
        // a title that is dragged without being selected is moved by itself
        if (!selected.has(carried.node)) {
          selectNone();
          select(carried.node, true);
        }
        for (const node of moving(carried.node)) {
          node.classList.add("is-carried");
          // drawn last, so that they pass over the others
          node.parentNode.append(node);
        }
      }
      for (const node of moving(carried.node)) {
        const { x, y } = placeOf(node);
        put(node, x + dx * carried.scale, y + dy * carried.scale);
      }
    } else if (shaping && event.pointerId === shaping.id) {
      const { node, hw, longest } = shaping;
      // the edge goes with the hand, and the title is set with as many letters to the line as that leaves room for
      const to = Math.max(14, hw + (event.clientX - shaping.x) * shaping.scale);
      handle(node, to);
      const w = clamp(Math.round((longest * (to - 9)) / Math.max(1, hw - 9)), 4, 60);
      if (w !== shaping.asked) {
        shaping.asked = w;
        shapeTo(node, w);
      }
    } else if (swept && event.pointerId === swept.id) {
      const to = sheetPoint(event.clientX, event.clientY);
      const [left, right] = [Math.min(swept.x, to.x), Math.max(swept.x, to.x)];
      const [top, bottom] = [Math.min(swept.y, to.y), Math.max(swept.y, to.y)];
      swept.travelled = true;
      for (const [name, value] of [["x", left], ["y", top], ["width", right - left], ["height", bottom - top]]) swept.box.setAttribute(name, value.toFixed(1));
      // every title the area reaches is selected, with those that were before it was begun
      for (const node of nodes.values()) {
        if (!piece(node)) continue;
        const { x, y } = placeOf(node);
        const { hw, up, down } = roomOf(node);
        const within = x + hw > left && x - hw < right && y + down > top && y - up < bottom;
        select(node, within || swept.had.has(node));
      }
    }
  });
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, (event) => {
      if (carried && event.pointerId === carried.id) {
        for (const node of nodes.values()) node.classList.remove("is-carried");
        // pressed and let go where it was, a title is selected and its panel opened, or let go of if it was
        if (!carried.lifted && type === "pointerup") {
          select(carried.node);
          if (selected.has(carried.node)) panel(carried.node);
        }
        carried = null;
      } else if (shaping && event.pointerId === shaping.id) {
        const { node } = shaping;
        node.classList.remove("is-shaping");
        shaping = null;
        handle(node);
      } else if (swept && event.pointerId === swept.id) {
        swept.box.remove();
        quiet = Boolean(swept.travelled);
        swept = null;
      }
    });
  }

  /**
   * With the arrow keys, moves what is selected, or with none selected the title that has the
   * keyboard, by a step, a small one with Shift held; with [ and ] sets it narrower or wider,
   * to the next shape that breaks its lines differently; and with Escape lets go of what is
   * selected. Says whether it did anything.
   */
  function nudge(event) {
    const focused = document.activeElement?.closest?.(".node");
    const set = selected.size > 0 ? [...selected] : piece(focused) && graph.contains(focused) ? [focused] : [];
    if (event.key === "Escape" && selected.size > 0) {
      selectNone();
      event.preventDefault();
      return true;
    }
    if (event.key === "[" || event.key === "]") {
      if (set.length === 0) return false;
      for (const node of set) shapeTo(node, Number(node.dataset.wrap || 0), event.key === "[" ? -1 : 1);
      event.preventDefault();
      return true;
    }
    const step = event.shiftKey ? 2 : 16;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    const going = set.filter(movable);
    if (!by || going.length === 0) return false;
    for (const node of going) {
      const { x, y } = placeOf(node);
      put(node, x + by[0], y + by[1]);
    }
    event.preventDefault();
    return true;
  }

  if (arranging && arrangeForm) {
    graph.classList.add("is-arranging");
    /** where every title of this drawing is seen to stand, the ones that were not touched as well */
    const places = () => {
      const all = [];
      for (const [id, node] of nodes) {
        if (!movable(node)) continue;
        const { x, y } = placeOf(node);
        all.push(`${id}:${(x - originX).toFixed(1)},${(y - originY).toFixed(1)}`);
      }
      return all;
    };
    /** the shapes that were given here, which leave the rest as they are */
    const shapes = () => [...shaped].map(([id, w]) => `${id}:${w}`);
    // saving from either drawing keeps both: every title on the page, where it stands and as it was shaped
    arrangeForm.addEventListener("submit", () => {
      const kept = sheets.filter((each) => each.places);
      arrangeForm.elements.places.value = kept.flatMap((each) => each.places()).join(" ");
      arrangeForm.elements.shapes.value = kept.flatMap((each) => each.shapes()).join(" ");
      for (const each of kept) each.saved();
    });
    // every title of this drawing set about the centre, where it would stand had none been given a place:
    // somewhere to begin from. It is kept only if it is saved
    const centring = frame.querySelector("[data-arrange-centre]");
    const homed = [...nodes.values()].filter((node) => movable(node) && node.dataset.home);
    if (centring && homed.length > 0) {
      centring.hidden = false;
      centring.addEventListener("click", () => {
        selectNone();
        for (const node of homed) {
          const [x, y] = node.dataset.home.split(" ").map(Number);
          put(node, originX + x, originY + y);
        }
        show(all());
      });
    }
    // leaving with titles moved and not saved is asked about first
    window.addEventListener("beforeunload", (event) => {
      if (moved) event.preventDefault();
    });
    // the keys move what is selected wherever on the page the keyboard is, unless it is in a drawing, which
    // hears of them itself, or in something that is typed in or pressed
    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest?.(".graph-frame, input, textarea, select, button, a")) return;
      nudge(event);
    });
    // a handle pressed twice lets its title go back to how it would be broken by itself
    graph.addEventListener("dblclick", (event) => {
      const grip = event.target.closest(".node__handle");
      if (grip) shapeTo(grip.closest(".node"), 0);
    });
    // a title is not opened from here, nor the drawing zoomed by pressing twice on one; pressing
    // where there is no title lets go of what is selected, unless the drawing was being moved
    graph.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        if (!event.target.closest(".node") && !dragged && !quiet) selectNone();
        quiet = false;
      },
      true
    );
    return { graph, nodes, bringIntoView, reset, places, shapes, saved: () => (moved = false) };
  }

  /* --------------------------------------------------- selecting a node */

  function element(tag, className, text) {
    const made = document.createElement(tag);
    if (className) made.className = className;
    if (text) made.textContent = text;
    return made;
  }

  /*
   * The box that says what the chosen title is can be drawn out to any size by its top left-hand
   * corner, since its other corner is where it is kept: the size is remembered by the browser,
   * for every piece and each drawing, until the corner is pressed twice, when it is as it came.
   */
  const sized = () => {
    try {
      const kept = JSON.parse(localStorage.getItem(CARD_KEY));
      return kept && kept.w > 0 && kept.h > 0 ? kept : null;
    } catch {
      return null;
    }
  };
  function size(to) {
    card.style.width = to ? `${to.w}px` : "";
    card.style.height = to ? `${to.h}px` : "";
    card.classList.toggle("is-sized", Boolean(to));
  }
  function grip() {
    const made = element("button", "graph__card-grip");
    made.type = "button";
    made.title = "Drag to resize; double-click to reset";
    made.setAttribute("aria-label", "Resize this box: drag, or use the arrow keys");
    let from = null;
    const within = (w, h) => {
      const most = frame.getBoundingClientRect();
      return { w: Math.round(clamp(w, 180, most.width - 20)), h: Math.round(clamp(h, 96, most.height - 70)) };
    };
    const keep = (to) => {
      size(to);
      try {
        if (to) localStorage.setItem(CARD_KEY, JSON.stringify(to));
        else localStorage.removeItem(CARD_KEY);
      } catch {
        // a browser that keeps nothing still shows the box at the size it was drawn to
      }
    };
    made.addEventListener("pointerdown", (event) => {
      if (event.button > 0) return;
      const box = card.getBoundingClientRect();
      from = { id: event.pointerId, x: event.clientX, y: event.clientY, w: box.width, h: box.height, to: null };
      made.setPointerCapture(event.pointerId);
      card.classList.add("is-sizing");
      event.preventDefault();
      event.stopPropagation();
    });
    made.addEventListener("pointermove", (event) => {
      if (!from || event.pointerId !== from.id) return;
      // the corner goes with the hand: up and to the left is larger
      from.to = within(from.w - (event.clientX - from.x), from.h - (event.clientY - from.y));
      size(from.to);
    });
    const done = (event) => {
      if (!from || event.pointerId !== from.id) return;
      if (from.to) keep(from.to);
      from = null;
      card.classList.remove("is-sizing");
    };
    made.addEventListener("pointerup", done);
    made.addEventListener("pointercancel", done);
    made.addEventListener("dblclick", () => keep(null));
    made.addEventListener("keydown", (event) => {
      const by = { ArrowLeft: [24, 0], ArrowRight: [-24, 0], ArrowUp: [0, 24], ArrowDown: [0, -24] }[event.key];
      if (!by) return;
      event.preventDefault();
      event.stopPropagation();
      const box = card.getBoundingClientRect();
      keep(within(box.width + by[0], box.height + by[1]));
    });
    return made;
  }

  /** selects a node, or with null lets go of the one selected; `lit` rings the box that says what it is, for a moment */
  choose = (id, { lit = false } = {}) => {
    chosen = id && nodes.has(id) ? id : null;
    pick(chosen);
    for (const was of graph.querySelectorAll(".node.is-chosen")) was.classList.remove("is-chosen");
    card.hidden = !chosen;
    card.replaceChildren();
    card.classList.remove("is-arrived");
    if (!chosen) return;
    id = chosen;
    nodes.get(id).classList.add("is-chosen");
    size(sized());
    if (lit) {
      // (read, so that a box that was ringed a moment ago is ringed again)
      void card.offsetWidth;
      card.classList.add("is-arrived");
    }
    card.append(grip());

    const node = nodes.get(id);
    const name = node.dataset.name;
    const href = node.getAttribute("href");
    const work = node.classList.contains("node--work");

    // its title, said small and upright
    const title = element("p", "graph__card-what");
    title.append(element("strong", "", name));
    card.append(title);

    // right under it, for a work, who made it and what kind of thing it is; for anything else, what the node says of itself
    const said = node.getAttribute("aria-label") || "";
    const more = work ? node.dataset.by : (said.startsWith(name) ? said.slice(name.length) : said).replace(/^ [—·] /, "");
    if (more) card.append(element("p", "graph__card-more", more));

    // what is said of it on the corpus, which the page keeps until its title is chosen, and which opens from under its name
    const kept = [...frame.querySelectorAll("template[data-graph-note]")].find((each) => each.dataset.graphNote === id);
    if (kept) {
      const note = element("div", "graph__card-note");
      note.append(kept.content.cloneNode(true));
      card.append(note);
    }

    // and at the foot of the box, at its right, the ways on from it
    const links = element("p", "graph__card-links");
    const link = (label, to) => {
      const made = element("a", "", label);
      made.href = to;
      links.append(made);
    };
    // the one way on is to its own page, where it is read
    link(id[0] === "u" ? "Open their page" : "Read piece", href);
    const close = element("button", "link link--quiet", "Close");
    close.type = "button";
    close.addEventListener("click", () => {
      choose(null);
      node.focus();
    });
    links.append(close);
    card.append(links);
  };

  graph.addEventListener(
    "click",
    (event) => {
      // the end of a drag is not a choice
      if (dragged) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const node = event.target.closest(".node");
      // with a modifier held, a link is left to open as links do, in a tab of its own
      if (node && (event.ctrlKey || event.metaKey || event.shiftKey)) return;
      event.preventDefault();
      // selecting what is already selected opens it
      if (node && node.dataset.id === chosen) return window.location.assign(node.getAttribute("href"));
      choose(node ? node.dataset.id : null);
    },
    true
  );

  graph.addEventListener("dblclick", (event) => {
    if (event.target.closest(".node")) return;
    event.preventDefault();
    zoomAt(event.shiftKey ? 1 / 1.8 : 1.8, event.clientX, event.clientY);
  });

  return { graph, nodes, choose, bringIntoView, reset };
  }
})();
