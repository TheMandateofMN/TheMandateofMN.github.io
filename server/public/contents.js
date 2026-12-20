/*
 * The contents of a piece, down the right-hand edge of its page, as the landing
 * page has them for the manifesto: a line with a numeral where each section
 * begins, a tick for each paragraph, and as much of it lit as has been read.
 * Any of them can be pressed to go there, and a section's name is shown
 * beside its numeral when the contents are pointed at.
 *
 * It is made from the piece as it stands on the page (or from the text of a
 * work of the foundations, where that is kept here whole): its headings are the
 * sections (the largest kind there is in it; a smaller one under it is a part
 * of its section), and what is read follows the scrolling. A piece with fewer
 * than two headings has no contents and is left as it is. Where the line
 * would be taller than the window the paragraphs' ticks are left out, and
 * then the parts.
 *
 * Coming down into a section, what it begins with rises a little into its
 * place; coming back up into one, what it ends with comes down into its
 * place: each time, whichever way the reader goes (forum.css draws that;
 * here it is only said when), unless the reader has asked for stillness.
 *
 * It fetches nothing and keeps nothing, and changes nothing of the piece but
 * to give each heading a name to be gone to by (#section-2), which the
 * address then carries, so that a section can be sent to someone.
 */
(() => {
  "use strict";

  const text = document.querySelector("article.post .prose[data-article]");
  if (!text) return;
  // (a heading that is the text's own title, set large at its head, is no section of it)
  const headings = [...text.children].filter((el) => /^H[2-4]$/.test(el.tagName) && !el.classList.contains("title"));
  if (headings.length < 2) return;

  /* how far down the window the line lies that a thing has been read to once it is above it */
  const READING = 0.36;
  /* how far into the window, from its foot or from its head, an end of a section has come when it is let in */
  const ENTERING = 0.92;
  /* how many of the things a section begins with come in so, and how many of those it ends with */
  const FIRST = 3;
  const LAST = 2;
  /* how long the reader has stopped for, in milliseconds, when whatever is in sight and still held is let in */
  const REST = 160;
  /* how much of the window's height the contents may take */
  const ROOM = 0.84;
  /* what is left out of them, a thing at a time, for as long as they are taller than that (forum.css says what each leaves out) */
  const SPARER = ["toc--sections", "toc--chapters", "toc--close"];

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const make = (tag, name) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    return el;
  };
  const said = (el) => el.textContent.replace(/\s+/g, " ").trim();

  /* ---- the stops: the head of the piece, then each heading and each paragraph, in the order they are read ---- */

  const top = Math.min(...headings.map((el) => Number(el.tagName[1])));
  const article = text.closest("article");
  const taken = new Set([...document.querySelectorAll("[id]")].map((el) => el.id));
  const stops = [{ el: article, kind: "home", chapter: null, name: said(article.querySelector(".post__title") || article) }];
  let chapter = null;
  let sections = 0;
  for (const el of text.children) {
    if (headings.includes(el)) {
      const kind = Number(el.tagName[1]) === top ? "chapter" : "part";
      if (kind === "chapter") sections += 1;
      // a heading that is not shown lies where what follows it begins
      const at = el.classList.contains("unseen") ? el.nextElementSibling || el : el;
      const stop = { el, at, kind, chapter: null, name: said(el), number: kind === "chapter" ? String(sections) : "" };
      if (kind === "chapter") chapter = stop;
      stop.chapter = chapter;
      if (!el.id && kind === "chapter") {
        let id = `section-${sections}`;
        while (taken.has(id)) id += "-";
        el.id = id;
        taken.add(id);
      }
      stops.push(stop);
    } else if (el.tagName === "P" && said(el)) stops.push({ el, kind: "step", chapter, name: "" });
  }

  /* ---- the contents themselves ---- */

  const toc = make("nav", "toc");
  toc.setAttribute("aria-label", "Contents");
  const list = make("ol", "toc__list");
  stops.forEach((stop, i) => {
    const item = make("li", `toc__item toc__item--${stop.kind}`);
    const link = make("a", "toc__link");
    link.href = stop.kind === "home" ? "#" : `#${stop.el.id || stop.chapter?.el.id || ""}`;
    link.dataset.stop = i;
    if (stop.kind === "home") {
      link.append(Object.assign(make("span", "toc__number"), { textContent: "¶" }));
      link.setAttribute("aria-label", `${stop.name || "The piece"}: the beginning`);
    } else if (stop.kind === "chapter") {
      link.append(Object.assign(make("span", "toc__number"), { textContent: stop.number }));
      link.append(Object.assign(make("span", "toc__name"), { textContent: stop.name }));
      link.setAttribute("aria-label", `${stop.number}. ${stop.name}`);
    } else if (stop.kind === "part") {
      link.append(Object.assign(make("span", "toc__name"), { textContent: stop.name }));
      link.setAttribute("aria-label", stop.name);
    } else {
      // a tick is for the eye and the pointer; read aloud, the sections are the contents
      link.tabIndex = -1;
      link.setAttribute("aria-hidden", "true");
    }
    item.append(link);
    list.append(item);
    stop.item = item;
    stop.link = link;
  });
  toc.append(list);

  /* ---- where each stop lies, and how much of the line there is room for ---- */

  /* how far down the page a thing begins, whatever is being done to it for the eye at the moment */
  const topOf = (el) => {
    let y = 0;
    for (let at = el; at; at = at.offsetParent) y += at.offsetTop;
    return y;
  };

  let tops = [];
  function measure() {
    tops = stops.map(({ el, at }) => topOf(at || el));
    place();
    // what is left out when the window is short: first the paragraphs' ticks, then the parts, and then the sections are set closer
    toc.classList.remove(...SPARER);
    for (const sparer of SPARER) {
      if (toc.getBoundingClientRect().height <= innerHeight * ROOM) break;
      toc.classList.add(sparer);
    }
  }

  /** the stop that has been read to: the last whose beginning is above the line the eye is on */
  function where() {
    // at the foot of the page nothing more can be scrolled to, so it has all been read
    if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) return stops.length - 1;
    const line = scrollY + innerHeight * READING;
    let i = 0;
    while (i < stops.length - 1 && tops[i + 1] <= line) i++;
    return i;
  }

  let here = -1;
  let address = null;
  function reflect(i) {
    if (i === here) return;
    here = i;
    const now = stops[i].chapter;
    stops.forEach((stop, at) => {
      stop.item.classList.toggle("is-past", at <= i);
      stop.item.classList.toggle("is-here", at === i);
      stop.item.classList.toggle("is-current", stop.kind === "chapter" && stop === now);
      // said aloud of the section the reader is in, which is what the contents list
      if (stop.kind === "chapter" && stop === now) stop.link.setAttribute("aria-current", "location");
      else stop.link.removeAttribute("aria-current");
    });
    // the address names the section, so that it can be sent to someone and opens there
    const next = now?.el.id ? `#${now.el.id}` : location.pathname + location.search;
    if (next === address) return;
    const first = address === null;
    address = next;
    // (as the page opens, the address is whatever brought the reader here, and is left so)
    if (first) return;
    try {
      history.replaceState(history.state, "", next);
    } catch {
      // a browser may refuse, when asked too often; the address is only a convenience
    }
  }

  /* ---- coming into a section, from above it or from below: what is met first waits out of sight, and is let in ---- */

  /*
   * Each section (and what stands before the first) has two ends: what it begins with, which is met coming down
   * into it, and what it ends with, which is met coming back up into it. A thing at either end that lies wholly
   * out of the window on its own side (below it, for a beginning; above it, for an ending) is held back, and is let
   * in as it is come to, from the side it is come from: every time, for as often as the reader goes that way.
   */
  const ends = [];
  {
    const heads = stops.filter(({ kind }) => kind === "home" || kind === "chapter");
    const seen = [...text.children].filter((el) => !el.classList.contains("unseen"));
    heads.forEach((head, n) => {
      const from = head.kind === "home" ? 0 : seen.indexOf(head.at);
      const next = heads[n + 1];
      const to = next ? seen.indexOf(next.at) : seen.length;
      const blocks = from < 0 || to < 0 ? [] : seen.slice(from, to);
      const first = Math.min(FIRST, Math.ceil(blocks.length / 2));
      const last = Math.min(LAST, blocks.length - first);
      // (the piece's own beginning is where the reader starts, and is never come down into)
      if (head.kind !== "home") for (const el of blocks.slice(0, first)) ends.push({ el, below: true, held: false, y: 0 });
      // (and its last ending is never come back up into: there is nothing under it to come from)
      if (next && last > 0) for (const el of blocks.slice(-last)) ends.push({ el, below: false, held: false, y: 0 });
    });
  }

  /** where each of those lies: the top of a thing a section begins with, the foot of one it ends with */
  function place() {
    for (const end of ends) end.y = topOf(end.el) + (end.below ? 0 : end.el.offsetHeight);
  }

  const ENTERED = ["entered", "entered--below", "entered--above"];
  function letIn(end) {
    end.held = false;
    end.el.classList.remove("enters");
    end.el.classList.add("entered", end.below ? "entered--below" : "entered--above");
  }

  /**
   * Holds back every such thing that is wholly out of the window on its own side, and lets in every one that has
   * been come to; with `all`, every one of which anything is in the window, however little.
   */
  function enter(all = false) {
    if (still.matches) {
      for (const end of ends) if (end.held) letIn(end);
      return;
    }
    const head = scrollY;
    const foot = scrollY + innerHeight;
    const margin = all ? 0 : innerHeight * (1 - ENTERING);
    for (const end of ends) {
      if (end.held) {
        if (end.below ? end.y < foot - margin : end.y > head + margin) letIn(end);
      } else if (end.below ? end.y >= foot : end.y <= head) {
        end.held = true;
        end.el.classList.remove(...ENTERED);
        end.el.classList.add("enters");
      }
    }
  }

  // once a thing has come in it is as it was before it was held
  text.addEventListener("animationend", ({ target }) => target.classList?.contains("entered") && target.classList.remove(...ENTERED));

  let asked = false;
  let resting = 0;
  const follow = () => {
    asked = false;
    enter();
    reflect(where());
    // where the reader stops with an end only just in the window, it is let in all the same: nothing in sight stays unseen
    clearTimeout(resting);
    resting = setTimeout(() => enter(true), REST);
  };
  const scrolled = () => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(follow);
  };

  /** goes to a stop: the page is scrolled to it, and the rest follows from the scrolling */
  function go(i) {
    const stop = stops[i];
    // a heading comes to rest a little under the top of the window, and a paragraph on the line it is read at
    const rest = stop.kind === "step" ? innerHeight * READING - 4 : Math.min(innerHeight * 0.12, 96);
    const y = stop.kind === "home" ? 0 : Math.max(0, tops[i] - rest);
    scrollTo({ top: y, left: 0, behavior: still.matches ? "instant" : "smooth" });
  }

  toc.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-stop]");
    if (!link) return;
    event.preventDefault();
    measure();
    go(Number(link.dataset.stop));
  });

  document.body.append(toc);
  document.documentElement.classList.add("has-contents");
  measure();

  // an address that names a section was written before the sections had their names: gone to now
  const named = location.hash.length > 1 && stops.findIndex(({ el, kind }) => kind === "chapter" && `#${el.id}` === location.hash);
  if (typeof named === "number" && named > 0) {
    const y = Math.max(0, tops[named] - Math.min(innerHeight * 0.12, 96));
    scrollTo({ top: y, left: 0, behavior: "instant" });
  }
  enter();
  reflect(where());

  addEventListener("scroll", scrolled, { passive: true });
  const again = () => {
    measure();
    scrolled();
  };
  addEventListener("resize", again);
  // pictures and diagrams take their room as they arrive, and what is below them moves
  addEventListener("load", again, { once: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(again).observe(text);
  if (document.fonts?.ready) document.fonts.ready.then(again);
})();
