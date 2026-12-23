/*
 * The landing page's one script: it stages the manifesto.
 *
 * index.html holds the manifesto as plain text: under the cover what it opens on (.opening: a
 * quotation said as a dialogue, and the line that answers it), and then its sections (.chapter),
 * each made of what it says (.step): a paragraph, a few lines, a quotation, the entries of a
 * dictionary, a note for the margin, and so on; styles.css sets each kind as what it is. A
 * section is written in parts, with a separation (hr.step--break) between one part and the next.
 * Left alone, the page is the cover with that text under it, read by scrolling. This script
 * keeps the page scrolling, but hides the text where it lies and letters what the scrolling has
 * reached onto a stage in front of the cover instead, a scroll at a time: first the opening, and
 * then each part of each section, its section's heading at the top and under it what the part
 * says. The opening is said a line at a time on its one scroll: its first line is there when it
 * is scrolled to, in the middle of the window; then that goes and each line after it takes its
 * turn, alone, what is said at the left and who says it at the right, until the last, the
 * answer, which stays (and blinks, once). Nothing is scrolled for that: each line is given the
 * time it takes to read. Going on before it has ended goes to the answer first. A scroll takes a window's height of scrolling to come to, and stays until the reader
 * scrolls on.
 *
 * What a scroll shows:
 *   everything it says, in the middle of the window: a paragraph at the size of the text, and
 *     what is said a line at a time (.step--lines) large;
 *   where it says several things, a spread: each a statement of its own in the middle of the
 *     window, lettered in its turn, a moment after the one before it (the longer that one was,
 *     the longer the moment), so that they are read in time as they would have been by
 *     scrolling; and what they come to, the line, largest and last, with an arrow down to it.
 *     A line straight under a line is the one that line comes to, and is larger again;
 *   two things said a line at a time and nothing else as a chain: side by side, the second
 *     lettered a moment after the first, with an arrow from the one to the other;
 *   more than two as an installation: all of them in the window together, each a plate hung on
 *     one wall, lit one after another. A line of signs with no letter in it is noise, and does
 *     not keep still; a line said again under itself is its echo;
 *   its notes (.step--note) in the margin, where the window has one, each beside what it is a
 *     note to, and otherwise under that. A note is not lettered and not carried with the
 *     scrolling: it is simply there;
 *   and where it has a fold in it (hr.step--fold), what follows the fold only when the reader
 *     presses for it: a small arrow under what is shown, that line itself, or Enter. It is not
 *     opened by scrolling. Open, the page may be taller than the window, and is then moved up
 *     under its heading by the scrolling, as any page is.
 *
 * Three kinds of section. One with a numeral and a name is read under that heading. An interlude
 * (.chapter--interlude) has no heading: it stands between sections, on a darker ground. An essay
 * (.chapter--essay) keeps its numbered heading, but is no scroll at a time: essays that follow
 * one another are one page together, with their headings in it and their notes in its margins,
 * which is scrolled freely from its head to its foot and is not in the contents.
 *
 * So everything that scrolls a page still works (a wheel, a finger, the keyboard, a link to a
 * section), and the text is still in the page for whatever reads it aloud or searches it.
 *
 * Going from one scroll to the next, what was there is taken apart letter by letter: each turns
 * to a cipher, falls and goes out, column by column as rain does. What comes next is already
 * underneath, small and out of focus, and is put together the same way as it rises into place.
 * (Only what is in the window is taken apart or put together: the rest of a long page is simply
 * there when it is scrolled to.) When the reader comes into another section the rule under its
 * heading is drawn again and a line of light passes down the window once.
 *
 * It fetches nothing and keeps nothing. If anything here fails, the class it set is taken off
 * again and the page is the plain one.
 */

(() => {
  "use strict";

  const root = document.documentElement;
  // set at once, before the page is drawn, so that the plain layout is never seen first
  root.classList.add("js");

  /* What a letter is while it is neither there nor gone: Cyrillic and figures, which the page's own typeface has. */
  const CIPHER = "БГДЖЗИЛПФЦЧШЩЭЮЯбгджзилпфцчшщэюя0123456789";
  /* the colour a phone's browser draws itself in, by day and by night: --paper and --night in styles.css */
  const PAPER = "#ffffff";
  const NIGHT = "#0b0a08";

  /*
   * How the rain falls, in milliseconds. A letter takes `length` to arrive or leave. Before it starts
   * it waits for its column (each column a random part of `columns`), for its line (`line` a line,
   * but never more than `lines` for the whole text) and a moment of its own (up to `jitter`).
   */
  const ARRIVE = { length: 430, columns: 360, line: 46, lines: 380, jitter: 90 };
  const LEAVE = { length: 380, columns: 240, line: 24, lines: 220, jitter: 70 };
  /* how much of its way a letter goes as a cipher before (or after) it is itself */
  const EDGE = 0.7;
  /* how long what is leaving has to itself before what is next begins to arrive under it */
  const OVERLAP = 300;
  /* how long the reader must have stayed on a scroll before it is lettered: those flown past are not */
  const QUIET = 110;
  /* how long one scroll takes to fade into the next for a reader who has asked for stillness */
  const FADE = 360;
  /* how far a layer is carried by the scrolling, as a part of the window's height */
  const PULL = 0.06;
  /* how little taller than the window a page may be and still be taken to fit it, in pixels */
  const SLACK = 6;
  /* how far outside the window a word may be and still be taken apart with what is in it, in pixels */
  const NEAR = 60;
  /* how much of the window the arrow moves a long page on by */
  const LEAF = 0.8;
  /* how long after one link of a chain the next begins to be lettered (and one plate of an installation after the one before it, a little sooner) */
  const CHAIN = 950;
  const HUNG = 0.8;
  /* in a spread, how long after one thing the next begins, as a part of CHAIN: a moment for every PACE words of the one before, but never less than SOON nor more than LATE */
  const PACE = 24;
  const SOON = 0.5;
  const LATE = 1.2;
  /* how many letters a paragraph of a spread may run to and still be a saying, set larger than what is argued */
  const BRIEF = 70;
  /* the sizes a scroll of a section is tried at, the largest first, until it is all in the window: it is set no smaller than the last */
  const FIT = [1, 0.95, 0.9, 0.86, 0.82, 0.78, 0.74];
  /* how long what a scroll holds back takes to shut, after which its notes are stood beside what they are notes to again */
  const SHUT = 560;
  /* the opening: how long a line of it stays once it is whole (LINGER, and READ more for each letter of it), and how long the window is left to itself between one line and the next */
  const LINGER = 500;
  const READ = 24;
  const BREATH = 460;
  /* a scroll of a section that says several things: how long each stays once it is whole before it gives way to the next (STAY, and DWELL more for each letter of it) */
  const STAY = 1000;
  const DWELL = 32;
  /* where what is said is in several groups, how long after one the next begins, as a part of CHAIN: longer after a longer one (by a moment for every SPAN letters), but never less than NEXT nor more than WAIT */
  const NEXT = 0.45;
  const SPAN = 28;
  const WAIT = 2.6;
  /* the points under a line: how long after the line is whole the first is lit, and how long after one the next (styles.css lights them by the same) */
  const POINTS = 600;
  const POINT = 1700;
  /* how often a line of noise changes, in an installation */
  const NOISE = 140;
  /* how many letters a paragraph a scroll holds back may run to before it is said a sentence at a time */
  const LONG = 260;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const make = (tag, name) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    return el;
  };
  /* how a line of a note begins that is a point, and not a line for the margin */
  const POINTED = /^\s*[•●·]\s*/;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const between = (low, value, high) => Math.max(low, Math.min(high, value));

  function begin() {
    const track = document.querySelector(".manifesto");
    const opening = document.querySelector(".opening");
    const mark = document.querySelector(".wordmark");
    const arrow = document.querySelector(".descend");
    const theme = document.querySelector('meta[name="theme-color"]');
    if (!track || !mark) throw new Error("the page is not the one this script stages");

    /* ---- the stops: the cover, what is said under it, then every section of the manifesto, a part at a time ---- */

    // A stop is an element of the page that is a window's height of scrolling (styles.css makes it
    // so), with what is shown while the scrolling is there: { el, chapter, said, first, opening, essay }.
    // They are all written into the page rather than added here: a browser that had already settled
    // on a section would follow it down when something was put in above it.
    const top = document.querySelector(".step--cover");
    if (!top) throw new Error("the page has no stop for its cover");
    const stops = [{ el: top, chapter: null, said: [] }];
    // what the manifesto opens on is its own stop, where it says anything
    if (opening && opening.children.length) stops.push({ el: opening, chapter: null, said: [...opening.children], opening: true });
    const silent = (el) => el.classList.contains("step--break") || el.classList.contains("step--fold");
    // A section's first part is shown at its head's stop (its heading; an interlude's is a rule),
    // and each part after it at the separation it begins with. A separation with nothing before it
    // in its section, or nothing after it, separates nothing, and is no stop (nor does styles.css
    // make it one). Essays are not read in parts: those that follow one another are one stop, at
    // the head of the first, and everything they say is its page, their headings included.
    let essay = null;
    for (const chapter of track.querySelectorAll(":scope > .chapter")) {
      const head = chapter.querySelector(":scope > .chapter__head");
      if (!head) throw new Error("a section has no head to stop at");
      if (chapter.classList.contains("chapter--essay")) {
        if (!essay) stops.push((essay = { el: head, chapter, said: [], first: true, essay: true, parts: [], heads: [] }));
        essay.parts.push(chapter);
        essay.said.push(...[...chapter.children].filter((child) => !silent(child)));
        continue;
      }
      essay = null;
      let part = { el: head, chapter, said: [], first: true };
      for (const child of chapter.children) {
        if (child === head) continue;
        if (!child.classList.contains("step--break")) part.said.push(child);
        else if (part.said.length) {
          stops.push(part);
          part = { el: child, chapter, said: [] };
        }
      }
      if (part.said.length || part.first) stops.push(part);
    }
    const last = stops.length - 1;
    if (!stops.some((stop) => stop.chapter)) throw new Error("the page has no sections");

    // What of each scroll is seen, what it holds back, and what stands in its margin:
    // { shown, held, notes, headed }. What follows a fold is held, if there is a fold with
    // something over it, until the reader presses for it (`revealed`, below). A note is neither: it
    // stands beside the rest. An essay's page holds nothing back, and its notes are part of it.
    // `headed` is whether the section's heading is read over the scroll: not over an interlude,
    // which has none, nor over an essay, whose headings are in its page.
    // A note is a note to what is said before it on its scroll (`noteTo`; to the whole scroll, where nothing is).
    // One whose lines each begin with a point is not for the margin: its lines are the points of what it follows
    // (`points`), which are lit under that one at a time.
    const pointed = (note) => {
      const rows = [...note.querySelectorAll(":scope > p > span")];
      return rows.length > 1 && rows.length === note.querySelectorAll(":scope > p > *").length && rows.every((row) => POINTED.test(row.textContent));
    };
    for (const stop of stops) {
      const note = (each) => !stop.essay && each.classList.contains("step--note");
      const fold = stop.said.findIndex((said) => said.classList.contains("step--fold"));
      const said = stop.said.filter((each) => !silent(each) && !note(each));
      stop.noteTo = new Map();
      stop.points = new Map();
      let before = null;
      for (const each of stop.said) {
        if (silent(each)) continue;
        if (!note(each)) before = each;
        else if (before && pointed(each)) stop.points.set(before, each);
        else stop.noteTo.set(each, before);
      }
      stop.notes = stop.said.filter((each) => stop.noteTo.has(each));
      stop.held = said.filter((each) => fold > 0 && stop.said.indexOf(each) > fold && said.indexOf(each) > 0);
      stop.shown = said.filter((each) => !stop.held.includes(each));
      stop.headed = Boolean(stop.chapter) && !stop.essay && stop.chapter.querySelector(":scope > .chapter__head").children.length > 0;
      // a scroll of a section that shows several things, and not only lines, is a spread (below)
      stop.spread = Boolean(stop.chapter) && !stop.essay && stop.shown.length > 1 && !stop.shown.every((each) => each.classList.contains("step--lines"));
      // A scroll of a section that says several things, and holds nothing back, says them one at a time: each is
      // a page of its own (a phase), which gives way to the next once it has been read, and the last stays.
      // (`phase`, below, is which is shown.) More than two of them, all said a line at a time, are plates.
      stop.phases = Boolean(stop.chapter) && !stop.essay && !stop.held.length && stop.shown.length > 1 ? stop.shown.map((each) => [each]) : null;
      stop.plates = Boolean(stop.phases) && stop.shown.length > 2 && stop.shown.every((each) => each.classList.contains("step--lines"));
    }
    // What the opening says is said a line at a time too, where it says more than one: each paragraph of a
    // quotation, and then whatever stands under it, is a phase of it. In a quotation the first line is in the
    // middle, and after it what is said is at the left and who says it at the right, turn about; whose the
    // quotation is goes with its last line.
    for (const stop of stops) {
      if (!stop.opening) continue;
      const voices = [];
      for (const said of stop.said) {
        const lines = said.matches("blockquote") ? [...said.querySelectorAll(":scope > p")] : [];
        if (lines.length < 2) {
          voices.push(said);
          continue;
        }
        lines.forEach((line, n) => {
          const one = said.cloneNode(false);
          const copy = line.cloneNode(true);
          copy.classList.add(n === 0 ? "voice--first" : n % 2 ? "voice--said" : "voice--who");
          one.append(copy);
          if (n === lines.length - 1) for (const rest of said.querySelectorAll(":scope > :not(p)")) one.append(rest.cloneNode(true));
          voices.push(one);
        });
      }
      if (voices.length > 1) stop.phases = voices.map((each) => [each]);
    }
    /** which phase of the scroll that is shown is on the stage: always the first, when a scroll is come to */
    let phase = 0;
    /** whether a scroll is said a phase at a time: not for a reader who has asked for stillness, who is shown all of it together */
    const staged = (stop) => Boolean(stop.phases) && !still.matches;
    /** the notes that stand beside phase `nth` of stop `i`: those to what it says, and those to the whole scroll */
    const notesAt = (i, nth) => {
      const stop = stops[i];
      if (!staged(stop)) return stop.notes;
      const said = stop.phases[Math.min(nth, stop.phases.length - 1)];
      return stop.notes.filter((note) => !stop.noteTo.get(note) || said.includes(stop.noteTo.get(note)));
    };

    /** how large each scroll of a section is set, as a part of the size of the text: as large as lets it all be in the window (`measure` finds it) */
    const fit = stops.map(() => 1);
    /** what has been pressed open, of what the scrolls hold back: it stays open until it is pressed again */
    const revealed = stops.map(() => false);

    /* ---- the stage, in front of the cover ---- */

    const stage = make("div", "stage");
    // the text itself is in the page, where it is read aloud from; this is its picture
    stage.setAttribute("aria-hidden", "true");
    const headBox = make("div", "stage__head");
    const bodyBox = make("div", "stage__body");
    const column = make("div", "stage__column");
    column.append(headBox, bodyBox);
    // what stands in the margin beside the scroll that is read: not a layer, and never moved
    const notesBox = make("div", "stage__notes");
    bodyBox.append(notesBox);
    // the line that passes down the window when another section is come into
    const scan = make("div", "stage__scan");
    stage.append(column, scan);

    /**
     * Says that the reader has just come into another section from elsewhere, which is seen: the
     * rule under its heading is drawn again, and a line of light passes down the window.
     */
    function enter(headed) {
      stage.classList.remove("is-entering");
      if (!headed || still.matches) return;
      // (looked at, so that what is seen to change begins again from its beginning)
      void stage.offsetWidth;
      stage.classList.add("is-entering");
    }

    /** stands the notes of stop `i` in the margin, beside the page that is laid for it (`layer`), or clears it where the stop has none */
    function annotate(i, layer) {
      notesBox.classList.remove("is-in", "stage__notes--beside");
      notesBox.replaceChildren(
        ...notesAt(i, layer ? layer.phase : 0).map((note) => {
          const copy = note.cloneNode(true);
          copy.removeAttribute("id");
          return copy;
        }),
      );
      if (!notesBox.children.length) return;
      beside(layer);
      void notesBox.offsetWidth;
      notesBox.classList.add("is-in");
    }

    /**
     * Stands each note in the margin level with what it is a note to, where the page says several
     * things (a spread: `layer.anchors`, one for each note): its middle at the middle of that, or
     * under the note before it where there is no room. It comes in when what it is beside does.
     * Where the page is one thing, is taller than its room, or has been pressed open, the notes
     * stand together in the middle of the margin, as they always did.
     */
    function beside(layer) {
      const notes = [...notesBox.children];
      notesBox.classList.remove("stage__notes--beside");
      for (const note of notes) note.style.top = "";
      if (!layer || !layer.anchors || !notes.length || layer.anchors.length !== notes.length) return;
      notes.forEach((note, n) => note.style.setProperty("--late", (layer.anchors[n] && layer.anchors[n].dataset.link) || 0));
      if (over[layer.index] || revealed[layer.index] || getComputedStyle(notesBox).display === "none") return;
      notesBox.classList.add("stage__notes--beside");
      const gap = parseFloat(getComputedStyle(notesBox).rowGap) || 16;
      const tall = notes.map((note) => note.offsetHeight);
      let floor = 0;
      for (let n = 0; n < notes.length; ) {
        // the notes to one thing stand together, about its middle
        let to = n + 1;
        while (to < notes.length && layer.anchors[to] === layer.anchors[n]) to++;
        const anchor = layer.anchors[n];
        const height = tall.slice(n, to).reduce((sum, each) => sum + each, 0) + gap * (to - n - 1);
        let top = anchor ? Math.max(floor, anchor.offsetTop + anchor.offsetHeight / 2 - notesBox.offsetTop - height / 2) : floor;
        for (; n < to; n++) {
          notes[n].style.top = `${top.toFixed(1)}px`;
          top += tall[n] + gap;
        }
        floor = top;
      }
    }

    /* ---- the contents, down the right-hand edge ---- */

    const toc = make("nav", "toc");
    toc.setAttribute("aria-label", "Contents");
    const list = make("ol", "toc__list");
    const marks = []; // one for each stop, in order
    let ticks = 0; // how many ticks' height they come to together
    const entry = (i, kind, number, name, spoken) => {
      const item = make("li", `toc__item toc__item--${kind}`);
      const link = make("a", "toc__link");
      const named = stops[i].chapter || (stops[i].opening && stops[i].el);
      link.href = named && named.id ? `#${named.id}` : "#";
      link.dataset.stop = i;
      // how tall it stands on the line, in ticks: styles.css makes a part a little over half of one, and the first page and a section's beginning two and a bit
      ticks += kind === "part" ? 0.6 : 2.3;
      if (number) link.append(Object.assign(make("span", "toc__number"), { textContent: number }));
      if (name) link.append(Object.assign(make("span", "toc__name"), { textContent: name }));
      if (spoken) link.setAttribute("aria-label", spoken);
      item.append(link);
      list.append(item);
      marks[i] = item;
    };
    entry(0, "home", "G", "", "Gesserit");
    for (let i = 1, part = 1; i <= last; i++) {
      const { chapter, first, headed } = stops[i];
      // an essay is not in the contents: it is read as a page is, between the scrolls that are
      if (stops[i].essay) continue;
      if (!chapter) {
        entry(i, "part", "", "", "Opening");
        continue;
      }
      part = first ? 1 : part + 1;
      // an interlude has no numeral: each scroll of it is a tick on the line
      if (!headed) {
        entry(i, "part", "", "", `${chapter.getAttribute("aria-label") || "Interlude"}, part ${part}`);
        continue;
      }
      const number = (chapter.querySelector(".chapter__number")?.textContent || "").trim().replace(/\.$/, "");
      const name = (chapter.querySelector(".chapter__name")?.textContent || "").trim();
      const spoken = name ? `${number}. ${name}` : `Section ${number}`;
      // a section's beginning carries its numeral; each part after it is a tick on the line
      if (first) entry(i, "chapter", number, name, spoken);
      else entry(i, "part", "", "", `${spoken}, part ${part}`);
    }
    toc.append(list);
    // however many scrolls the text is given, the line is as tall as the window has room for: a tick is that, shared out
    toc.style.setProperty("--ticks", ticks.toFixed(2));
    document.body.append(stage, toc);

    /* ---- layers: what is lettered on the stage ---- */

    /** wraps each word of what is written in `el` in a span of its own, and gives the spans back */
    function wordify(el) {
      const words = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const texts = [];
      // (a note for the margin is not lettered, nor are the points under a line: they are left as they are written)
      while (walker.nextNode()) if (!walker.currentNode.parentElement.closest(".step--note, .points")) texts.push(walker.currentNode);
      let open = false; // whether the last word so far has nothing after it yet, not even a space
      for (const text of texts) {
        const set = document.createDocumentFragment();
        // (a space that is written not to be broken at is not one of these: what it joins stays one word)
        for (const run of text.data.split(/([ \t\n\r\f]+)/)) {
          if (!run) continue;
          if (/^[ \t\n\r\f]+$/.test(run)) {
            set.append(" ");
            open = false;
            continue;
          }
          // a mark that closes a word which was the last thing in an element (a term in italic, and the
          // semicolon after it) belongs to that word: on its own it could begin the next line
          if (open && !set.hasChildNodes() && /^[,.;:!?)\]’”]+$/.test(run)) {
            words.at(-1).textContent += run;
            continue;
          }
          // a word is not broken across lines, so one joined by a dash is two: a line may still end at the dash
          for (const word of run.match(/[^—-]*[—-]+|[^—-]+/g)) {
            const w = make("span", "w");
            w.textContent = word;
            set.append(w);
            words.push(w);
          }
          open = true;
        }
        text.replaceWith(set);
      }
      return words;
    }

    const layerOf = (el, index) => ({ el, index, words: wordify(el), pieces: null, chars: null, way: 0, since: 0, finish: null });

    const plainStep = (el) => el.matches("p.step, div.step") && !/(?:^|\s)step--/.test(el.className);
    const copyOf = (said) => {
      const copy = said.cloneNode(true);
      // a heading in an essay's page is a heading there, and not the stop the page's own is
      if (copy.classList.contains("chapter__head")) copy.className = "essay__head";
      return copy;
    };

    /** what is said at stop `i`, as a layer for the stage: one page, with what the scroll holds back under what it shows, open or not */
    function bodyLayer(i, open = revealed[i], at = phase) {
      const stop = stops[i];
      // (a phase at a time, where the scroll is said so: `nth` is which)
      const alone = staged(stop);
      const nth = alone ? Math.min(at, stop.phases.length - 1) : 0;
      const recital = alone && Boolean(stop.opening);
      const el = make("div", `layer peel layer--page${stop.opening ? " layer--opening" : ""}${recital ? " layer--recital" : ""}${stop.essay ? " layer--essay" : ""}`);
      // (in a block of its own: the page is held in the middle of its room, and what it says is spaced as on the plain page)
      const flow = make("div", "layer__flow");
      const press = () => unfold(i);
      const lines = [];
      const copies = new Map();
      for (const said of alone ? stop.phases[nth] : stop.shown) {
        const copy = copyOf(said);
        copies.set(said, copy);
        if (copy.classList.contains("step--lines") && !stop.essay) {
          lines.push(copy);
          // lines that begin with a term alone are a card: what it is of, and then what it says
          const lead = copy.querySelector(":scope > p:first-child");
          if (lead && lead.children.length === 1 && lead.firstElementChild.matches("dfn") && lead.textContent.trim() === lead.firstElementChild.textContent.trim()) {
            copy.classList.add("card");
            // (what it is of, in plain words: styles.css paints some plates of an installation by it)
            copy.dataset.of = lead.textContent.trim().replace(/^\[|\]$/g, "").toLowerCase();
          }
        }
        // pressed, what is shown opens what is under it, as the arrow does
        if (stop.held.length) {
          copy.classList.add("opens");
          copy.addEventListener("click", press);
        }
        flow.append(copy);
      }
      const parts = [...flow.children];
      // a paragraph alone on its page is a beat: said in the middle of the window, as a line is
      if (!stop.essay && !stop.opening && parts.length === 1 && plainStep(parts[0])) parts[0].classList.add("beat");
      // (a scroll of a section is set as large as lets it be in the window: `measure` finds how large)
      if (stop.chapter && !stop.essay && fit[i] !== 1) flow.style.fontSize = `${fit[i]}em`;
      // what is alone on its page and said in several groups is said a group at a time, and all of it stays
      if (stop.chapter && !stop.essay && parts.length === 1) inTurn(parts[0]);
      // a plate alone: one of several things said a line at a time, each of which gives way to the next
      if (alone && stop.plates) {
        hang(lines, nth);
        el.classList.add("layer--wall", "layer--plate");
      }
      // several things together, not all of them lines, are a spread: each said in its turn, and the line they come to last
      else if (stop.spread && !alone) {
        spread(parts);
        el.classList.add("layer--spread");
      }
      // more than two things said a line at a time are an installation: every one a plate on one wall
      else if (lines.length > 2) {
        hang(lines);
        el.classList.add("layer--wall");
      }
      // two are a chain: side by side, each a card, with an arrow from one to the next
      else if (lines.length === 2) {
        const chain = make("div", "chain");
        lines[0].before(chain);
        lines.forEach((link, at) => {
          if (at) chain.append(make("span", "chain__arrow"));
          link.classList.add("card");
          link.dataset.link = at;
          chain.append(link);
        });
      }
      // the points of what is said are under it: lit one at a time, once it is whole, and then gone
      for (const [said, note] of stop.points) {
        const copy = copies.get(said);
        if (copy) (copy.closest(".chain, .wall") || copy).after(pointsOf(note));
      }
      let box = null;
      if (stop.held.length) {
        // an arrow, and under it, unseen until it is pressed open, the rest of what the scroll says
        box = make("div", "more");
        const toggle = make("div", "more__toggle");
        const panel = make("div", "more__panel");
        const inner = make("div", "more__inner");
        const text = make("div", "more__text");
        for (const said of stop.held) {
          const copy = copyOf(said);
          // what is held is read as statements, and a paragraph of an essay's length is not one
          if (plainStep(copy)) for (const p of copy.matches("p") ? [copy] : copy.querySelectorAll(":scope > p")) sentences(p);
          text.append(copy);
        }
        // each thing said there arrives in its turn as it opens: a statement, a sentence of a long one, an entry, or whatever else is one thing
        let nth = 0;
        const each = (el) => (el.querySelector(":scope > .sentence") ? [...el.querySelectorAll(":scope > .sentence")] : [el]);
        for (const step of text.children) {
          const parts = step.matches(".step--lexicon")
            ? [...step.querySelectorAll(":scope > .entry")]
            : step.matches("p") || /(?:^|\s)step--/.test(step.className)
              ? each(step)
              : [...step.querySelectorAll(":scope > p")].flatMap(each);
          for (const part of parts.length ? parts : [step]) {
            part.classList.add("said");
            part.style.setProperty("--n", Math.min(nth++, 9));
          }
        }
        inner.append(text);
        panel.append(inner);
        box.append(toggle, panel);
        box.classList.toggle("is-open", open);
        toggle.addEventListener("click", press);
        flow.append(box);
      }
      // the notes are in the page as well, for a window with no margin to stand them in (styles.css shows the one or
      // the other): in a spread each under what it is a note to, which is what is said before it, and otherwise at the foot
      const anchors = [];
      for (const note of notesAt(i, nth)) {
        const copy = copyOf(note);
        const anchor = (el.classList.contains("layer--spread") && copies.get(stop.noteTo.get(note))) || null;
        anchors.push(anchor);
        if (!anchor) {
          flow.append(copy);
          continue;
        }
        let after = anchor;
        while (after.nextElementSibling && after.nextElementSibling.classList.contains("step--note")) after = after.nextElementSibling;
        after.after(copy);
        copy.style.setProperty("--late", anchor.dataset.link || 0);
      }
      // in an essay the notes stand in the margins turn about, the first of them at the right
      if (stop.essay) flow.querySelectorAll(":scope > .step--note").forEach((note, at) => note.classList.toggle("step--left", at % 2 === 1));
      for (const named of flow.querySelectorAll("[id]")) named.removeAttribute("id");
      el.append(flow);
      const layer = layerOf(el, i);
      layer.box = box;
      layer.phase = nth;
      // (what each of its notes is a note to, where that is told apart: the margin stands them level with it)
      layer.anchors = anchors.some(Boolean) ? anchors : null;
      // (the noise of an installation: the words of it, which are kept changing while it is read)
      layer.noise = [...flow.querySelectorAll(".glyphs .w, .w.glyphs")];
      if (layer.noise.length) restless();
      // each section of an essay begins with a large capital: the first letter of its first paragraph, made a word of its own
      if (stop.essay)
        for (const head of flow.querySelectorAll(":scope > .essay__head")) {
          let first = head.nextElementSibling;
          while (first && first.classList.contains("step--note")) first = first.nextElementSibling;
          if (first && plainStep(first)) versal(layer, first);
        }
      return layer;
    }

    /**
     * Says what is alone on its page a group at a time, where it is in several (the groups of
     * lines, the paragraphs of a passage): each is lettered after the one before it, later after a
     * longer one (data-link, as the links of a chain are), and all of them stay. The lines of one
     * group come together.
     */
    function inTurn(block) {
      if (!block.matches(".step--lines") && !plainStep(block)) return;
      let late = 0;
      [...block.querySelectorAll(":scope > p")].forEach((group, n, groups) => {
        if (!n) return;
        late += between(NEXT, 0.3 + groups[n - 1].textContent.replace(/\s+/g, " ").trim().length / SPAN, WAIT);
        group.dataset.link = late.toFixed(2);
      });
    }

    /**
     * The points of something said (a note whose lines each begin with a point), to stand under
     * it: every one in the same place, where styles.css lights each once in its turn (--n: which)
     * after what they are under is whole, and leaves nothing. They are not lettered.
     */
    function pointsOf(note) {
      const box = make("div", "points");
      [...note.querySelectorAll(":scope > p > span")].forEach((row, n) => {
        const point = make("span", "point");
        point.append(...row.cloneNode(true).childNodes);
        const first = document.createTreeWalker(point, NodeFilter.SHOW_TEXT).nextNode();
        if (first) first.data = first.data.replace(POINTED, "");
        point.style.setProperty("--n", n);
        box.append(point);
      });
      return box;
    }

    /**
     * Sets the several things a scroll says (`parts`, in order) as a spread. A paragraph is a beat,
     * as it is alone: a short one a saying (.beat--brief), a longer one what is argued
     * (.beat--long). Each thing after the first is lettered later than the one before it by the
     * time that one takes to be read (data-link, as the links of a chain are; --late for what is
     * drawn and not lettered). A line that follows a paragraph has an arrow down to it; a line
     * that follows a line is what that one comes to (.crown).
     */
    function spread(parts) {
      let late = 0;
      parts.forEach((part, n) => {
        if (plainStep(part)) {
          const brief = part.textContent.replace(/\s+/g, " ").trim().length <= BRIEF;
          part.classList.add("beat", brief ? "beat--brief" : "beat--long");
          // (a saying of two sentences is broken between them, where it is broken at all: styles.css keeps each in one piece)
          if (brief) for (const p of part.matches("p") ? [part] : part.querySelectorAll(":scope > p")) sentences(p, 0);
        }
        const before = parts[n - 1];
        if (!before) return;
        late += between(SOON, before.textContent.trim().split(/\s+/).length / PACE, LATE);
        part.dataset.link = late.toFixed(2);
        part.style.setProperty("--late", part.dataset.link);
        if (!part.classList.contains("step--lines")) return;
        if (before.classList.contains("step--lines")) part.classList.add("crown");
        else {
          const arrow = make("span", "chain__arrow spread__arrow");
          arrow.style.setProperty("--late", part.dataset.link);
          part.before(arrow);
        }
      });
    }

    /**
     * Hangs what a scroll says a line at a time as an installation: each a plate (a card) on one
     * wall, where styles.css gives the first four their places. What is said with no term over it
     * leads to the plate after it that has one, with an arrow between them. A plate is lit a
     * little after the one before it. Of its lines, one that is signs and no letters is noise
     * (.glyphs), and one said again straight under itself is an echo (.echo, --echo: which).
     * A plate that is shown alone, in its turn, is hung the same, on a wall of its own (`from`:
     * which of the plates it is).
     */
    function hang(lines, from = 0) {
      const wall = make("div", "wall");
      lines[0].before(wall);
      lines.forEach((card, at) => {
        card.classList.add("card", `wall__${"abcd"[at + from] || "more"}`);
        if (at && !lines[at - 1].dataset.of && card.dataset.of) wall.append(make("span", "chain__arrow wall__arrow"));
        card.dataset.link = (at * HUNG).toFixed(1);
        card.style.setProperty("--late", card.dataset.link);
        // its lines: each group of them, or itself where it is one group
        for (const group of card.matches("p") ? [card] : card.querySelectorAll(":scope > p")) {
          const rows = group.children.length && [...group.children].every((row) => row.matches("span")) ? [...group.children] : [group];
          let again = 0;
          rows.forEach((row, n) => {
            const said = row.textContent.trim();
            if (said.length > 3 && !/\p{L}/u.test(said)) row.classList.add("glyphs");
            again = n && said === rows[n - 1].textContent.trim() ? again + 1 : 0;
            if (again) {
              row.classList.add("echo");
              row.style.setProperty("--echo", again);
            }
          });
        }
        wall.append(card);
      });
    }

    /**
     * Keeps the noise of an installation from keeping still: while its scroll is the one read and
     * its words are whole, two signs of a line of noise change places, again and again. The line
     * is as long as it was, being made of the same signs. Not where motion is not wanted.
     */
    let unrest = 0;
    function restless() {
      if (unrest) return;
      unrest = setInterval(() => {
        if (still.matches || document.hidden || !live || !live.noise || !live.noise.length || live.chars || moving.has(live)) return;
        for (const w of live.noise) {
          const text = w.firstChild;
          if (!text || text.nodeType !== Node.TEXT_NODE || w.childNodes.length !== 1) continue;
          const signs = [...text.data];
          if (signs.length < 2) continue;
          const one = (Math.random() * signs.length) | 0;
          const other = (one + 1 + ((Math.random() * (signs.length - 1)) | 0)) % signs.length;
          [signs[one], signs[other]] = [signs[other], signs[one]];
          text.data = signs.join("");
        }
      }, NOISE);
    }

    /**
     * Sets a long paragraph a sentence at a time: each sentence of it in a span of its own, which
     * styles.css stands apart from the next. The words are as they were, and so is whatever in
     * them is marked (a phrase picked out, a term): it goes with the sentence it is in.
     */
    function sentences(p, least = LONG) {
      if (p.textContent.replace(/\s+/g, " ").trim().length < least) return;
      // a sentence ends at a full stop, a question or an exclamation, with whatever closes a quotation after it,
      // before a capital (or before something marked, where the words between two marks end there)
      const ends = /([.!?][”’"')\]]*)\s+(?=[“‘"'(]?[A-Z]|$)/g;
      const parts = [make("span", "sentence")];
      for (const node of [...p.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE) {
          parts.at(-1).append(node);
          continue;
        }
        let from = 0;
        for (const found of node.data.matchAll(ends)) {
          parts.at(-1).append(node.data.slice(from, found.index + found[1].length));
          parts.push(make("span", "sentence"));
          from = found.index + found[0].length;
        }
        parts.at(-1).append(node.data.slice(from));
      }
      const said = parts.filter((part) => part.textContent.trim());
      if (said.length < 2) p.replaceChildren(...parts.flatMap((part) => [...part.childNodes]));
      else p.replaceChildren(...said.flatMap((part, at) => (at ? [" ", part] : [part])));
    }

    /**
     * Opens what scroll `i` holds back, or shuts it: it is the reader's to press, and is not done by
     * scrolling. The stop is as much taller as its page now is than the window, so everything
     * below it is somewhere else; shut, the page is back at its head.
     */
    function unfold(i) {
      if (!stops[i].held.length) return;
      revealed[i] = !revealed[i];
      over[i] = revealed[i] ? overOpen[i] : overShut[i];
      stops[i].el.style.setProperty("--over", `${over[i]}px`);
      survey();
      for (const layer of layers) if (layer.box && layer.index === i) layer.box.classList.toggle("is-open", revealed[i]);
      // (its notes stand together while it is open, and beside what they are notes to once it has shut)
      if (live && live.index === i) {
        beside(live);
        if (!revealed[i]) setTimeout(() => live && live.index === i && !revealed[i] && beside(live), SHUT);
      }
      if (!revealed[i] && want === i && Math.abs(scrollY - tops[i]) > 1) scrollTo({ top: tops[i], left: 0, behavior: "instant" });
      scrolled();
    }

    /** takes the first letter of the first word in `within` out of it, to be set as a large capital */
    function versal(layer, within) {
      // (the first of what is said: a sign over the step is not a word of it)
      const first = layer.words.find((word) => within.contains(word) && !word.closest(".sign"));
      const text = first ? first.textContent : "";
      if (!/^[A-Za-zÀ-ÖØ-öø-ÿ]/.test(text)) return;
      const capital = make("span", "w versal");
      capital.textContent = text[0];
      first.before(capital);
      const at = layer.words.indexOf(first);
      if (text.length > 1) {
        first.textContent = text.slice(1);
        layer.words.splice(at, 0, capital);
      } else {
        first.remove();
        layer.words[at] = capital;
      }
    }

    /** a section's numeral and name, as a layer for the head of the stage */
    function headLayer(chapter) {
      const el = make("div", "layer peel layer--head");
      for (const child of chapter.querySelector(".chapter__head").children) el.append(child.cloneNode(true));
      return layerOf(el, null);
    }

    /* what the cover says is a layer too, the one at stop 0, but it is the page's own and is never thrown away:
       the word, whose two parts are each taken as a word */
    mark.classList.add("peel");
    const cover = { el: mark, index: 0, words: [...mark.querySelectorAll(".initial, .wordmark__rest")], pieces: null, chars: null, way: 0, since: 0, finish: null };
    for (const w of cover.words) w.classList.add("w");
    // (and what is written under the word, a word at a time)
    for (const under of mark.querySelectorAll(".wordmark__under")) cover.words.push(...wordify(under));

    /* ---- where the scrolling is, and how far each stop's page runs on below the window ---- */

    let tops = []; // where each stop begins, down the page
    let ends = []; // and how far down the scrolling has taken its page to its foot
    const over = stops.map(() => 0); // how much more than a window's height of scrolling each stop is given: as much as its page is taller than its room,
    const overShut = stops.map(() => 0); // which is this with what it holds back shut,
    const overOpen = stops.map(() => 0); // and this with it open
    // the window at its smallest, on a phone whose bars come and go: a page's foot must be in reach then too
    const least = make("div");
    least.style.cssText = "position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
    document.body.append(least);

    /** how far into a stop the scrolling is, of what it is given beyond a window's height */
    const deep = (i) => between(0, scrollY - tops[i], over[i]);

    /** how far a stop's page has been moved up under its heading by the scrolling */
    const into = (i) => deep(i);

    /** stands a page where the scrolling has it: it is drawn larger and smaller about the middle of its room */
    function place(layer) {
      if (layer.index === null || layer === cover) return;
      layer.el.style.transformOrigin = `50% ${(bodyBox.clientHeight / 2).toFixed(1)}px`;
      layer.el.style.transform = `translateY(${-into(layer.index).toFixed(1)}px)`;
    }

    /* ---- letters: taking a layer's words apart, and moving what they are made of ---- */

    /**
     * Takes a layer's words apart into letters that can each be moved, every one exactly where it
     * stood in its word, and all of them `p` of the way to being there (0 unseen, 1 as written).
     * The word itself stays in the line, unseen, so that nothing about the lines changes.
     */
    function split(layer, p) {
      if (layer.chars) return;
      const frame = layer.el.getBoundingClientRect();
      const range = document.createRange();
      const pieces = [];
      const closed = layer.box && !layer.box.classList.contains("is-open") ? layer.box.lastElementChild : null;
      // first everything is measured, and only then is anything changed
      for (const w of layer.words) {
        const text = w.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) continue;
        // what a scroll holds back is not seen while it is shut, and is left whole
        if (closed && closed.contains(w)) continue;
        const box = w.getBoundingClientRect();
        if (!box.width) continue;
        // what is below the window, or above it, is left whole: nobody sees it come or go
        if (box.bottom < -NEAR || box.top > innerHeight + NEAR) continue;
        const slots = [];
        // (a letter is one sign, which is not always one unit of the text: a hieroglyph is two, and is not to be halved)
        for (let at = 0, units = 1; at < text.length; at += units) {
          units = text.data.codePointAt(at) > 0xffff ? 2 : 1;
          range.setStart(text, at);
          range.setEnd(text, at + units);
          const rect = range.getBoundingClientRect();
          slots.push({ real: text.data.slice(at, at + units), left: rect.left - box.left, width: rect.width, x: rect.left - frame.left, y: rect.top - frame.top });
        }
        // (which link of a chain it is in, the first being none: a later one is lettered later)
        const link = w.closest("[data-link]");
        pieces.push({ w, text: text.data, slots, late: link ? Number(link.dataset.link) : 0 });
      }
      const chars = [];
      for (const { w, text, slots, late } of pieces) {
        const ghost = make("span", "w__ghost");
        ghost.textContent = text;
        const set = [ghost];
        for (const slot of slots) {
          const el = make("span", "ch");
          el.textContent = slot.real;
          el.style.left = `${slot.left.toFixed(2)}px`;
          el.style.width = `${slot.width.toFixed(2)}px`;
          if (p < 1) el.style.opacity = "0";
          chars.push({ el, real: slot.real, x: slot.x, y: slot.y, p, drawn: p, wait: 0, late, cipher: false, lead: false, next: 0 });
          set.push(el);
        }
        w.replaceChildren(...set);
      }
      layer.pieces = pieces;
      layer.chars = chars;
    }

    /** puts a layer's words back as they were written */
    function unsplit(layer) {
      if (!layer.chars) return;
      for (const { w, text } of layer.pieces) w.replaceChildren(text);
      layer.pieces = null;
      layer.chars = null;
    }

    /** says how long each letter of a layer waits before it moves: by its column, its line and a little by chance */
    function rain(layer, how) {
      const chars = layer.chars;
      if (!chars.length) return;
      const size = parseFloat(getComputedStyle(layer.el).fontSize) || 20;
      // the lines, from the top: letters are on one line when they are less than half a letter apart in height
      const down = [...chars].sort((a, b) => a.y - b.y);
      let line = 0;
      let lineTop = down[0].y;
      const lineOf = new Map();
      for (const c of down) {
        if (c.y - lineTop > size * 0.5) {
          line += 1;
          lineTop = c.y;
        }
        lineOf.set(c, line);
      }
      const perLine = Math.min(how.line, how.lines / (line + 1));
      const columns = new Map();
      for (const c of chars) {
        const column = Math.floor(c.x / (size * 1.2));
        if (!columns.has(column)) columns.set(column, Math.random() * how.columns);
        // (arriving, a later link of a chain waits for the one before it; leaving, they all go together)
        c.wait = columns.get(column) + lineOf.get(c) * perLine + Math.random() * how.jitter + (how === ARRIVE ? c.late * CHAIN : 0);
      }
    }

    /** draws one letter as far along as it is */
    function paint(c, way, now) {
      const p = c.p;
      const cipher = p > 0 && p < EDGE;
      if (cipher && now >= c.next) {
        c.el.textContent = CIPHER[(Math.random() * CIPHER.length) | 0];
        c.next = now + 45 + Math.random() * 80;
      }
      if (cipher !== c.cipher) {
        c.cipher = cipher;
        c.el.classList.toggle("ch--code", cipher);
        if (!cipher) c.el.textContent = c.real;
      }
      // the first of a column to arrive is the brightest
      const lead = cipher && way > 0 && p < 0.22;
      if (lead !== c.lead) {
        c.lead = lead;
        c.el.classList.toggle("ch--lead", lead);
      }
      if (p === c.drawn) return;
      c.drawn = p;
      const style = c.el.style;
      if (p >= 1) {
        style.opacity = "";
        style.transform = "";
        return;
      }
      const left = (1 - p) * (1 - p);
      style.opacity = Math.min(1, p / 0.4).toFixed(3);
      // arriving, it falls into its place from above and slows; leaving, it falls out of it and quickens
      style.transform = `translateY(${(way > 0 ? -0.7 * left : 1.15 * left).toFixed(3)}em)`;
    }

    const moving = new Set(); // the layers whose letters are in motion
    let frame = 0;
    let before = 0;

    function animate(now) {
      const passed = Math.min(50, now - before);
      before = now;
      for (const layer of [...moving]) {
        const how = layer.way > 0 ? ARRIVE : LEAVE;
        const since = now - layer.since;
        let busy = false;
        for (const c of layer.chars) {
          if (since >= c.wait) c.p = between(0, c.p + (layer.way * passed) / how.length, 1);
          if (layer.way > 0 ? c.p < 1 : c.p > 0) busy = true;
          paint(c, layer.way, now);
        }
        if (!busy) {
          moving.delete(layer);
          layer.finish();
        }
      }
      frame = moving.size ? requestAnimationFrame(animate) : 0;
    }

    function move(layer, way, how, finish) {
      layer.way = way;
      layer.since = performance.now();
      layer.finish = finish;
      rain(layer, how);
      moving.add(layer);
      if (!frame) {
        before = performance.now();
        frame = requestAnimationFrame(animate);
      }
    }

    /* ---- the two halves of a turn ---- */

    const layers = new Set([cover]); // every layer there is: the cover, and whatever is on the stage
    let pull = innerHeight * PULL;
    let at = 0; // where the scrolling is, in stops and parts of the way from one to the next

    /** carries the layers a little way with the scrolling, so that the page is felt to move under the hand */
    function carry() {
      if (still.matches) return;
      for (const layer of layers)
        if (layer.index !== null) layer.el.style.translate = `0 ${(between(-1, layer.index - at, 1) * pull).toFixed(1)}px`;
    }

    /** takes a layer apart and away. It may be one that had not finished arriving. */
    function dissolve(layer) {
      const el = layer.el;
      const end = () => {
        moving.delete(layer);
        if (layer === cover) {
          unsplit(layer);
          el.classList.add("is-gone");
        } else {
          el.remove();
          layers.delete(layer);
        }
      };
      el.classList.remove("is-whole");
      if (still.matches) {
        el.classList.add("is-faint");
        layer.finish = end;
        setTimeout(() => layer.finish === end && end(), FADE);
        return;
      }
      split(layer, 1);
      el.classList.add("is-above");
      move(layer, -1, LEAVE, end);
    }

    /**
     * Puts a layer in its place under what is leaving: in pieces, none of them yet seen. `from` says
     * which way the reader came (1 from above, -1 from below), and the layer begins a little that way off.
     */
    function lay(layer, from = 0) {
      const el = layer.el;
      if (layer === cover) {
        // it may still be leaving
        moving.delete(layer);
        unsplit(layer);
      } else {
        (layer.index === null ? headBox : bodyBox).append(el);
        layers.add(layer);
        place(layer);
      }
      if (still.matches) {
        el.classList.add("is-faint", "is-in");
        el.classList.remove("is-gone");
        return layer;
      }
      // measured as it will lie, then set beneath, and from there let rise
      el.classList.add("is-set");
      el.classList.remove("is-gone", "is-above", "is-faint");
      split(layer, 0);
      el.classList.add("is-below");
      el.classList.remove("is-set");
      if (layer.index !== null) el.style.translate = `0 ${(from * pull * 0.6).toFixed(1)}px`;
      void el.offsetWidth;
      el.classList.remove("is-below");
      // (what of it is not lettered, a note or an arrow, comes in with it)
      el.classList.add("is-in");
      carry();
      return layer;
    }

    /** puts a laid layer together, letter by letter; `done` is called when it is whole */
    function materialise(layer, done) {
      const el = layer.el;
      const end = () => {
        moving.delete(layer);
        // (whole: the opening's last line blinks once it is)
        el.classList.add("is-whole");
        if (done) done();
        // the last letters are still taking their colour: the words are made whole once they have it
        setTimeout(() => layer.finish === end && !moving.has(layer) && unsplit(layer), 340);
      };
      if (still.matches) {
        void el.offsetWidth;
        el.classList.remove("is-faint");
        layer.finish = end;
        setTimeout(() => layer.finish === end && end(), FADE);
        return;
      }
      move(layer, 1, ARRIVE, end);
    }

    /* ---- turning from the stop that is shown to the one the reader is at ---- */

    let shown = 0; // the stop that is lettered, or being lettered
    let want = 0; // the stop the reader is at
    let wantAt = 0; // and since when
    let live = cover; // the layer of the stop that is shown
    let head = null; // the heading over it,
    let headOf = null; // and the section it is the heading of
    /** the section whose heading is read over stop `i`, or null where none is: the cover, the opening, an interlude, an essay */
    const heading = (i) => (stops[i].headed ? stops[i].chapter : null);
    let turning = false;
    let wake = null; // called to stop waiting for a layer to be whole, when the reader has moved on
    let arriving = true; // until the page has settled where the browser put it, steps are placed, not turned to

    async function turn() {
      turning = true;
      clearTimeout(reciting);
      try {
        do {
          const from = shown;
          if (live) dissolve(live);
          live = null;
          notesBox.classList.remove("is-in");
          if (head && heading(want) !== headOf) {
            dissolve(head);
            head = null;
            headOf = undefined;
          }
          await pause(still.matches ? FADE / 2 : OVERLAP);
          while (performance.now() - wantAt < QUIET) await pause(QUIET / 2);

          const to = want;
          // a scroll begins at the first thing it says, however it is come to: left and come back to, it is said again
          phase = 0;
          if (!staged(stops[to])) hurried = false;
          const chapter = heading(to);
          if (headOf !== chapter) {
            // the heading may have been taken away for a section the reader then left again
            if (head) dissolve(head);
            headOf = chapter;
            head = chapter ? lay(headLayer(chapter)) : null;
            if (head) materialise(head);
            enter(Boolean(chapter));
          }
          live = lay(to === 0 ? cover : bodyLayer(to), Math.sign(to - from));
          annotate(to, live);
          shown = to;
          await new Promise((done) => {
            wake = done;
            materialise(live, done);
          });
          wake = null;
        } while (shown !== want);
      } catch (error) {
        console.error(error);
        put(want);
      } finally {
        wake = null;
        turning = false;
      }
      recite();
    }

    /* ---- a scroll that is said a phase at a time ---- */

    let reciting = 0; // the wait for the phase that is shown to have been read
    let hurried = false; // whether the reader has asked to go on

    /** waits for the phase that is shown to have been read, and then says the next */
    function recite() {
      clearTimeout(reciting);
      const stop = stops[shown];
      if (!staged(stop) || phase >= stop.phases.length - 1) {
        hurried = false;
        return;
      }
      const said = stop.phases[phase];
      const letters = said.reduce((sum, each) => sum + each.textContent.replace(/\s+/g, " ").trim().length, 0);
      // (its points, where it has them, are each given their turn first)
      const points = said.reduce((sum, each) => sum + (stop.points.has(each) ? stop.points.get(each).querySelectorAll(":scope > p > span").length : 0), 0);
      const wait = stop.opening ? LINGER + READ * letters : STAY + DWELL * letters + (points ? POINTS + POINT * points : 0);
      reciting = setTimeout(utter, hurried ? 0 : wait);
    }

    /** takes the phase that is shown away, and letters the next in its place (in the opening the last, for a reader going on) */
    async function utter() {
      const stop = stops[shown];
      if (!staged(stop) || want !== shown || phase >= stop.phases.length - 1) return;
      // (a turn that is under way says the next when it is done; a page not yet settled, or not looked at, is waited for)
      if (turning) return;
      if (arriving || document.hidden) {
        reciting = setTimeout(utter, 300);
        return;
      }
      turning = true;
      try {
        const next = hurried && stop.opening ? stop.phases.length - 1 : phase + 1;
        // (a note to the whole scroll stays where it is; one to what is leaving goes with it)
        const was = notesAt(shown, phase);
        const will = notesAt(shown, next);
        const kept = was.length === will.length && was.every((note, n) => note === will[n]);
        if (live) dissolve(live);
        live = null;
        if (!kept) notesBox.classList.remove("is-in");
        await pause(BREATH);
        if (want === shown) {
          phase = next;
          hurried = false;
          live = lay(bodyLayer(shown));
          if (!kept) annotate(shown, live);
          await new Promise((done) => {
            wake = done;
            materialise(live, done);
          });
        }
      } catch (error) {
        // all of it together, then, as it is for a reader who has asked for stillness
        console.error(error);
        stop.phases = null;
        put(want);
      } finally {
        wake = null;
        turning = false;
      }
      if (want !== shown) turn();
      else recite();
    }

    /**
     * Whether going on from here is going on within the scroll: while it still has something to
     * say, the reader who goes on is shown what it says next (in the opening its last line, the
     * answer), and not the next scroll, so that nothing is missed. It is shown at once: what is
     * still being lettered is not waited for. Going on from the last thing it says leaves it.
     */
    function conclude() {
      const stop = stops[want];
      if (!staged(stop) || (shown === want && phase >= stop.phases.length - 1)) return false;
      // (asked again before the next is there, it is still the one asking)
      if (hurried) return true;
      hurried = true;
      if (!turning) recite();
      else if (wake) wake();
      return true;
    }

    /** shows a stop at once, with nothing seen to move: how the page is first set out, and what a failed turn falls back to */
    function put(i) {
      for (const layer of [...layers]) {
        if (layer === cover) continue;
        layer.el.remove();
        layers.delete(layer);
      }
      moving.clear();
      cover.finish = null;
      unsplit(cover);
      mark.classList.remove("is-above", "is-below", "is-set", "is-faint");
      mark.classList.toggle("is-gone", i !== 0);
      headOf = heading(i);
      stage.classList.remove("is-entering");
      head = headOf ? headLayer(headOf) : null;
      if (head) {
        head.el.classList.add("is-in");
        headBox.append(head.el);
        layers.add(head);
      }
      phase = 0;
      hurried = false;
      if (i === 0) live = cover;
      else {
        live = bodyLayer(i);
        live.el.classList.add("is-in");
        bodyBox.append(live.el);
        layers.add(live);
        place(live);
      }
      annotate(i, live);
      shown = i;
      carry();
      recite();
    }

    /** what follows the reader at once, without waiting for the letters: the colours, the contents, the address */
    let address = null;
    function reflect() {
      // the first page is by day; everything under it is read by night
      root.classList.toggle("is-reading", want > 0);
      root.classList.toggle("is-opening", Boolean(stops[want].opening));
      // no heading is read over the opening, an interlude or an essay; an interlude is on a darker ground
      root.classList.toggle("is-bare", want > 0 && !stops[want].headed);
      root.classList.toggle("is-interlude", Boolean(stops[want].chapter) && stops[want].chapter.classList.contains("chapter--interlude"));
      root.classList.toggle("is-essay", Boolean(stops[want].essay));
      if (theme) theme.content = want > 0 ? NIGHT : PAPER;
      const chapter = stops[want].chapter;
      marks.forEach((item, i) => {
        item.classList.toggle("is-past", i <= want);
        item.classList.toggle("is-here", i === want);
        item.classList.toggle("is-current", Boolean(chapter) && stops[i].chapter === chapter);
        if (i === want) item.firstChild.setAttribute("aria-current", "step");
        else item.firstChild.removeAttribute("aria-current");
      });
      // the address names the section (or the opening), so that it can be sent to someone and opens there
      const named = chapter || (stops[want].opening && stops[want].el);
      const next = named && named.id ? `#${named.id}` : location.pathname + location.search;
      if (next !== address) {
        const first = address === null;
        address = next;
        // (as the page opens, the address is already whatever brought the reader here)
        if (!first)
          try {
            history.replaceState(history.state, "", next);
          } catch {
            // a browser may refuse, when asked too often or on a page opened from a file; the address is only a convenience
          }
      }
    }

    function seek(i) {
      if (i === want) return;
      want = i;
      wantAt = performance.now();
      reflect();
      if (arriving) put(i);
      else if (!turning) turn();
      else if (wake) wake();
    }

    /* ---- where the reader is: the scrolling ---- */

    /**
     * Measures the page: how much taller than its room each stop's page is, with what it holds
     * back shut and with it open, which is how much more than a window's height of scrolling the
     * stop is; and where each stop then begins.
     */
    function measure() {
      // the room as it is when the window is at its smallest
      const room = bodyBox.clientHeight - Math.max(0, stage.clientHeight - (least.offsetHeight || stage.clientHeight));
      const more = (i, opened, nth = 0) => {
        const trial = bodyLayer(i, opened, nth).el;
        trial.classList.add("is-trial");
        bodyBox.append(trial);
        const by = Math.ceil(trial.offsetHeight - room);
        // (how far down an essay's page each of its headings is: a link to a section of it leads there)
        if (stops[i].essay) stops[i].heads = [...trial.querySelectorAll(".essay__head")].map((head) => head.offsetTop);
        trial.remove();
        return by > SLACK ? by : 0;
      };
      for (let i = 1; i <= last; i++) {
        // (a scroll said a phase at a time is as tall as the tallest of them)
        const phases = staged(stops[i]) ? stops[i].phases.length : 1;
        const most = () => Math.max(...Array.from({ length: phases }, (_, nth) => more(i, false, nth)));
        // a scroll of a section is set as large as lets all of it be in the window
        fit[i] = 1;
        if (stops[i].chapter && !stops[i].essay) for (const size of FIT) if (((fit[i] = size), !most())) break;
        overShut[i] = most();
        overOpen[i] = stops[i].held.length ? more(i, true) : overShut[i];
        over[i] = revealed[i] ? overOpen[i] : overShut[i];
        stops[i].el.style.setProperty("--over", `${over[i]}px`);
      }
      survey();
      pull = innerHeight * PULL;
    }

    /** finds where each stop begins, and where the scrolling has taken its page to its foot */
    function survey() {
      tops = stops.map(({ el }) => el.getBoundingClientRect().top + scrollY);
      ends = tops.map((from, i) => from + over[i]);
    }

    /** measures again, as when the window has changed, and keeps the reader where they were in what they were reading */
    function remeasure() {
      const i = want;
      // (as far through its page as they were when the scrolling was last followed: by now the window may have changed,
      // and the page with it)
      const part = over[i] ? Math.min(reach, over[i]) / over[i] : 0;
      measure();
      const to = tops[i] + Math.round(part * over[i]);
      if (Math.abs(scrollY - to) > 1) scrollTo({ top: to, left: 0, behavior: "instant" });
      scrolled();
      // (the page may lie otherwise now, and its notes stand beside it)
      beside(live);
    }

    /** how far down the stops the scrolling is: 3 while the third is read, and 3.5 half way from its foot to the fourth */
    function where() {
      const y = scrollY;
      let i = 0;
      while (i < last && y >= tops[i + 1]) i++;
      if (i === last || y <= ends[i]) return i;
      return i + (y - ends[i]) / (tops[i + 1] - ends[i]);
    }

    /** whether what is being read runs on beyond the window that way: 1 is down, -1 up */
    const runsOn = (way) => over[want] > 0 && (way > 0 ? scrollY < ends[want] - 1 : scrollY > tops[want] + 1);

    let asked = false;
    let reach = 0; // how far into the stop that is read the scrolling was, when it was last followed
    const follow = () => {
      asked = false;
      at = where();
      carry();
      seek(Math.round(at));
      reach = deep(want);
      stage.classList.toggle("is-open", revealed[want]);
      if (live) place(live);
      // nothing is below the foot of the last page
      root.classList.toggle("is-last", want === last && !runsOn(1));
    };
    const scrolled = () => {
      if (asked) return;
      asked = true;
      requestAnimationFrame(follow);
    };

    /** goes to a stop: the page is scrolled to where it begins (or, coming back up to it, to its foot), and the rest follows from the scrolling */
    function go(i, foot = false) {
      i = between(0, i, last);
      scrollTo({ top: foot ? ends[i] : tops[i], left: 0, behavior: "instant" });
      scrolled();
    }

    /**
     * Goes to the section the address names, where that is a section of an essay after its first:
     * its heading is in the essay's page and is no stop of its own, so the browser cannot find it.
     */
    function named() {
      const chapter = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
      const i = chapter ? stops.findIndex((stop) => stop.essay && stop.parts.includes(chapter)) : -1;
      const nth = i < 0 ? 0 : stops[i].parts.indexOf(chapter);
      if (!nth) return;
      scrollTo({ top: tops[i] + between(0, (stops[i].heads[nth] ?? 0) - 24, over[i]), left: 0, behavior: "instant" });
      scrolled();
    }

    /** goes a scroll on, or a scroll back: back to the foot of it, which is where it was left */
    const step = (way) => {
      // (going on while a scroll still has something to say goes on to that)
      if (way > 0 && conclude()) return;
      // (there is nothing above the first page, and nothing under the foot of the last)
      if (want + way >= 0 && want + way <= last) go(want + way, way < 0);
    };

    // (the bars of a phone's browser come and go as it is scrolled, and the window with them: that is not measured again,
    // since the page is measured for the window at its smallest, and to measure in the middle of a scroll would move it)
    let wide = innerWidth;
    let tall = innerHeight;
    addEventListener("resize", () => {
      if (innerWidth === wide && Math.abs(innerHeight - tall) < 130) {
        pull = innerHeight * PULL;
        if (live) place(live);
        return;
      }
      wide = innerWidth;
      tall = innerHeight;
      remeasure();
    });

    addEventListener("scroll", scrolled, { passive: true });
    addEventListener("hashchange", named);

    // the arrow at the foot of the window leads on: down a long page while there is more of it, and then to the next scroll
    if (arrow)
      arrow.addEventListener("click", (event) => {
        event.preventDefault();
        if (runsOn(1)) scrollTo({ top: Math.min(ends[want], scrollY + bodyBox.clientHeight * LEAF), left: 0, behavior: still.matches ? "instant" : "smooth" });
        else if (!conclude()) go(want + 1);
      });

    toc.addEventListener("click", (event) => {
      const link = event.target.closest("a[data-stop]");
      if (!link) return;
      event.preventDefault();
      go(Number(link.dataset.stop));
    });

    /*
     * The wheel. A finger on glass is left to the browser, which carries the page to the next scroll
     * and stops it there. A wheel it does not: one notch moves the page a little and it settles back
     * where it was. So the wheel is read here, and each push of it goes one scroll. Within a page
     * that runs on below the window (an essay, or a scroll pressed open) it is the browser's
     * again, and scrolls that page; it is read here once the page's foot (or, going up, its head)
     * has been reached.
     *
     * A push is not one event. A wheel turned quickly sends several, and a trackpad goes on sending
     * them for a second or more after the fingers have left it, each smaller than the last. After a
     * step, then, the wheel is not heard for a moment, and after that not until it has been quiet or
     * is plainly being pushed again, harder than it was coasting. The push that scrolled a page to
     * its foot is coasting too: it does not go on into the next scroll.
     */
    const NOTCH = 40; // how far the wheel must be turned, in pixels, to go a scroll
    const DEAF = 460; // how long after a step it is not heard
    const REST = 170; // how long it must be quiet to count as let go
    let turned = 0;
    let wheelAt = 0;
    let deafUntil = 0;
    let coasting = false;
    let lastPush = 0;
    addEventListener(
      "wheel",
      (event) => {
        // with ctrl it is a pinch, which is the browser's; sideways is nobody's
        if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        const now = event.timeStamp;
        const by = event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1);
        const push = Math.abs(by);
        if (by && runsOn(Math.sign(by))) {
          // the page being read has more that way: the browser scrolls it
          wheelAt = now;
          lastPush = push;
          turned = 0;
          coasting = true;
          return;
        }
        event.preventDefault();
        if (now - wheelAt > REST) {
          turned = 0;
          coasting = false;
        }
        wheelAt = now;
        const harder = push > Math.max(lastPush * 1.5, lastPush + 12);
        lastPush = push;
        if (now < deafUntil) return;
        if (coasting && !harder) return;
        coasting = false;
        if (turned * by < 0) turned = 0;
        turned += by;
        if (Math.abs(turned) < NOTCH) return;
        step(Math.sign(turned));
        turned = 0;
        deafUntil = now + DEAF;
        coasting = true;
      },
      { passive: false },
    );

    // the keys that scroll a page go a scroll at a time, as the wheel does, and scroll a long page as they always do
    addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      const way = key === "ArrowDown" || key === "PageDown" || (key === " " && !event.shiftKey) ? 1 : key === "ArrowUp" || key === "PageUp" || (key === " " && event.shiftKey) ? -1 : 0;
      if (way) {
        if (runsOn(way)) return;
        event.preventDefault();
        step(way);
      } else if (key === "Home" || key === "End") {
        event.preventDefault();
        go(key === "Home" ? 0 : last);
      } else if (key === "Enter" && stops[want].held.length && !(event.target instanceof Element && event.target.closest("a, button, input, select, textarea"))) {
        // what a scroll holds back is pressed open, and shut, from the keyboard too
        event.preventDefault();
        unfold(want);
      }
    });

    /* ---- setting out ---- */

    // the ciphers are Cyrillic, which the page has not needed until now: fetched before the first turn wants them
    if (document.fonts && document.fonts.load) {
      document.fonts.load('500 1em "Cormorant Garamond"', "Жя").catch(() => {});
      document.fonts.load('italic 500 1em "Cormorant Garamond"', "a").catch(() => {});
    }

    // The browser may yet move the page: to where it was before a reload, or to the section the address
    // names. Until it has, the section is simply placed, in its colours, with nothing seen to change.
    root.classList.add("is-arriving");
    measure();
    at = where();
    want = Math.round(at);
    reflect();
    put(want);
    const settled = () => {
      if (!arriving) return;
      measure();
      named();
      follow();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          arriving = false;
          root.classList.remove("is-arriving");
        }),
      );
    };
    addEventListener("load", () => setTimeout(settled, 60), { once: true });
    setTimeout(settled, 1500);
    // a page is as tall as its letters make it, and they may only now have their own face
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
  }

  const start = () => {
    try {
      begin();
    } catch (error) {
      // the plain page, then: all of it is there without this
      root.classList.remove("js", "is-reading", "is-opening", "is-bare", "is-interlude", "is-essay", "is-last", "is-arriving");
      console.error(error);
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
