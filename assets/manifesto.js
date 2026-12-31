/*
 * The landing page's one script: it stages the manifesto.
 *
 * index.html holds the manifesto as plain text: under the cover and what is presented there
 * (.day: the first page, which is pressed twice, for what is presented to be named in its halo
 * and then for the figure to come about the halo with that writing begun over her, and the
 * page of writing, which is read where it lies and scrolled as any page is, by day), a dialogue (.opening: a
 * quotation said as one, and a line that answers it where there is one), and then its sections
 * (.chapter), each made of what it says (.step): a paragraph, a few lines, a quotation, a note
 * for the margin, and so on; styles.css sets each kind as what it is. A section is written in parts,
 * with a separation (hr.step--break) between one part and the next. Left alone, the page is the
 * cover with that text under it, read by scrolling. This script keeps the page scrolling, but
 * from the dialogue on (where the night begins) it hides the text where it lies and shows what
 * the scrolling has reached on a stage in the window instead.
 *
 * Two ways of reading. The opening and the sections with a numeral and a name (and an interlude
 * between two of them) are read a scroll at a time: a scroll takes a window's height of
 * scrolling to come to, and stays until the reader scrolls on. The essays, and an interlude that
 * stands next to one, are together one page, which is scrolled as any page is, with no stops in
 * it.
 *
 * A scroll at a time:
 *   a section begins on its title, alone in the window: its numeral, large, over its name. That
 *     is a scroll of its own; over the scrolls after it the same heading is a small running head.
 *     (Where the section's first lines begin with its name, those lines are set under the title
 *     on the one scroll, and there is no other.)
 *   a scroll says its things one at a time, centred a little above the middle of the window
 *     (where they leave the room for it): each fades in, stays (as long as a thing stays, or as
 *     long as it takes to read, whichever is the longer), and fades out, and a moment after
 *     that the next fades in; the last stays until the reader scrolls on. Nothing is
 *     scrolled for that. Within one thing, its groups of lines (or its paragraphs) come one after
 *     another, each under the one before, and stay. A paragraph that runs to more than a couple
 *     of lines is written from the left, in its column; what is shorter is set in the middle.
 *   a note (.step--note) is a float: it fades in a moment after what it follows is whole, in
 *     the margin where the window has one and otherwise under it, and goes when that does. One
 *     whose lines each begin with a point (•) is not a float: its lines are the points of what
 *     it follows, which come quickly, one after another, about that line, stay, and go together.
 *   the opening's quotation is said in stacks: what is said (from a line that opens with ‘ to
 *     the one that closes with ’) and who says it are one stack, its lines stepped across the
 *     window; the words "blink" and "blinks" blink, once, when their line is whole.
 *   lines under a term (a group that is one term alone) pop up one at a time, the term first.
 *     Lines with more than one term in them are a unit: a side to each term, side by side; the
 *     first pops up a line at a time, and each after it fades in whole, beside it. A line of
 *     signs with no letter in it keeps changing; a line said again and again under itself is a
 *     row of bubbles, the last of which bursts; a column of single words under a term is adrift.
 *   when what a scroll comes to rest on is whole, the arrow at the foot of the window pops up:
 *     it is time to scroll. (It does not wait for a float, or for the points about a line.)
 *     While a scroll still has a thing to say it is not there.
 *   going on before a scroll has said everything goes on to what it says next (in the dialogue,
 *     to the line that answers it, where there is one); but going on while a thing is still coming shows that thing, whole, so
 *     that it is not passed over by a reader who asked too soon. A scroll left and come back to
 *     is said again from its beginning.
 *   where a scroll has a fold in it (hr.step--fold), everything before the fold is there
 *     together and what follows it only when the reader presses for it.
 *
 * As a page (the arrow keys, which everywhere else go a scroll on, move it by most of a
 * window): an essay opens on its title, as every section does: its numeral over its name,
 * alone, with a window's height to itself, put together letter by letter when it is scrolled
 * to; its numbered heading is then over what it says. Every part (what stands between two
 * separations) is read where it lies. A paragraph
 * fades in as it is scrolled to. A line alone has a window's height to itself. A part that says
 * several things says them one at a time, in one place, as on a scroll, from when it is scrolled
 * to; and such a part and the short paragraphs next to it are a run, one close under another in
 * one window's height. Things come in the order they are written: one that is in the window
 * with the one before it waits for that to have been said.
 *
 * The closing screen is an interlude that begins on a line said over and over
 * (.step--refrain). The line is a wheel: one saying of it in a window in the middle, each
 * notch of the wheel bringing the next up into the window while the one before rolls away over
 * the top, and it stops on the last. (For a reader who has asked for stillness its sayings are
 * one under another, each fainter than the one before.) What is written after the line is said
 * when the line has gone, and stays; and what is written after a separation there is the
 * page's foot, on the last scroll.
 *
 * Within a section everything fades: what the reader leaves by scrolling on goes quickly, and
 * what they have come to begins to come as soon as it has gone; nobody is left looking at an
 * empty window. Between one section and the next the page is lettered, as
 * the cover's own word is: what is left is taken apart letter by letter (of the page that is
 * scrolled, what is in the window), and what the next says first is put together so. A reader
 * who asks for a place by name, in the contents or by its address, is not kept waiting: what
 * is left fades, carried a very little the way the page would have scrolled, and what was
 * asked for comes from the other side. A scroll that is left by a step (a wheel, a key) stays
 * where it was read while it fades: only a finger's scrolling carries it. How long a fade takes, how long a thing stays, how long the window is left empty
 * between two, how long after one line the next pops up and how quickly the points about a line
 * come are said in styles.css (--fade-in, --fade-out, --stay, --gap, --pop, --point,
 * --point-apart) and read from there.
 *
 * So everything that scrolls a page still works (a wheel, a finger, the keyboard, a link to a
 * section), and the text is still in the page for whatever reads it aloud or searches it.
 *
 * It fetches nothing and keeps nothing. If anything here fails, the class it set is taken off
 * again and the page is the plain one.
 */

(() => {
  "use strict";

  const root = document.documentElement;
  // set at once, before the page is drawn, so that the plain layout is never seen first
  root.classList.add("js");

  /* What a letter is while it is neither there nor gone, where a page is lettered: Cyrillic and figures, which the page's own typeface has. */
  const CIPHER = "БГДЖЗИЛПФЦЧШЩЭЮЯбгджзилпфцчшщэюя0123456789";
  /* the colour a phone's browser draws itself in, by day and by night: --paper and --night in styles.css */
  const PAPER = "#ffffff";
  const NIGHT = "#0b0a08";

  /*
   * How letters fall, in milliseconds, where a page is lettered (the cover, and what is left and
   * come to between one section and the next). A letter takes `length` to arrive or leave. Before it starts
   * it waits for its column (each column a random part of `columns`), for its line (`line` a line,
   * but never more than `lines` for the whole text) and a moment of its own (up to `jitter`).
   */
  const ARRIVE = { length: 430, columns: 360, line: 46, lines: 380, jitter: 90 };
  const LEAVE = { length: 380, columns: 240, line: 24, lines: 220, jitter: 70 };
  /* how much of its way a letter goes as a cipher before (or after) it is itself */
  const EDGE = 0.7;
  /* how long after the cover has begun to go the first thing under it begins to come: the night has fallen by then */
  const DUSK = 1100;
  /* how long what is there takes to go for a reader who is passing through, or going on before a scroll has said everything */
  const QUICK = 380;
  /* how long what has been read takes to go when the reader goes on to the next scroll: what comes is not kept waiting behind it */
  const STEP = 520;
  /* how long a thing stays for each letter of it, where that is longer than a thing stays anyway: long enough to be read */
  const READ = 42;
  /* a wheel: how long after it is laid its first saying comes up, and how long from one notch of it to the next (styles.css turns it in less, so that each saying rests a moment) */
  const NOTCH_LEAD = 500;
  const NOTCH_TIME = 2300;
  /* what a thing comes by, in styles.css: what is made whole at once for a reader who asks to go on while it is still coming */
  const COMING = new Set(["arrive", "pop"]);
  /* how lately a scroll must have been come to for the reader who leaves it to be passing through */
  const PASSING = 1500;
  /* how long the reader must have stayed on a scroll before it is shown: those flown past are not */
  const QUIET = 300;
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
  /* the sizes a scroll of a section is tried at, the largest first, until it is all in the window: it is set no smaller than the last */
  const FIT = [1, 0.95, 0.9, 0.86, 0.82, 0.78, 0.74];
  /* how often a line of noise changes */
  const NOISE = 120;
  /* how many letters a paragraph may run to before it is an essay's and not a thing said (and, held back, is said a sentence at a time) */
  const LONG = 260;
  /* how far, in pixels, what is left for a place asked for by name is carried as it goes: up for a place further on, down for one before */
  const GLIDE = 16;
  /* how far up the window, as a part of its height, the foot of a thing in a page may be scrolled before what follows it stops waiting for it */
  const PATIENT = 0.12;
  /* how long the window is left empty between one section's letters going and the next's coming */
  const BREATH = 220;
  /* how long what is come to by the contents (or by its address) takes to come: the reader asked for it, and is not kept waiting */
  const PROMPT = 420;
  /* where in the window what is read is centred, as a part of its height from the top: a little above the middle */
  const CENTRE = 0.46;
  /* how many lines a paragraph may run to and still be set in the middle: a longer one is written from the left */
  const SHORT = 2;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const make = (tag, name) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    return el;
  };
  /* how a line of a note begins that is a point, and not a line for the margin */
  const POINTED = /^\s*[•●·]\s*/;
  /* the words that blink, in the opening */
  const BLINKS = /\b(blinks?)\b/i;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const between = (low, value, high) => Math.max(low, Math.min(high, value));
  const words = (el) => el.textContent.replace(/\s+/g, " ").trim();

  function begin() {
    const tracks = [...document.querySelectorAll(".manifesto")];
    const opening = document.querySelector(".opening");
    const mark = document.querySelector(".wordmark");
    const arrow = document.querySelector(".descend");
    const theme = document.querySelector('meta[name="theme-color"]');
    if (!tracks.length || !mark) throw new Error("the page is not the one this script stages");

    /* the pace, which styles.css says (in seconds) and fades by: read from there, so that the two cannot differ */
    const paced = getComputedStyle(root);
    const pace = (name, otherwise) => {
      const said = paced.getPropertyValue(name).trim();
      const n = parseFloat(said);
      return Number.isFinite(n) && n >= 0 ? (/ms$/.test(said) ? n : n * 1000) : otherwise;
    };
    const IN = pace("--fade-in", 1800);
    const OUT = pace("--fade-out", 1800);
    const STAY = pace("--stay", 3500);
    const GAP = pace("--gap", 500);
    /* how long one of the points about a line takes to come, and how long after one has begun to come the next begins */
    const POINT = pace("--point", 900);
    const POINT_APART = pace("--point-apart", 650);
    /** how long what is said stays before the next takes its place: as long as a thing stays, or as long as it takes to read, whichever is the longer */
    const linger = (said) => Math.max(STAY, READ * said.reduce((letters, each) => letters + words(each).length, 0));
    /* how long after one line of what stands under a term the next pops up */
    const POP = pace("--pop", 700);
    /* and, in a unit, how long after one line of its first side the next pops up, and how long the side after it takes to fade in */
    const UNIT_POP = pace("--pop-unit", 1000);
    const UNIT_FADE = pace("--unit-fade", 2300);
    /* how long a page's letters take to go, and to come, at the most */
    const span = (how) => how.length + how.columns + how.lines + how.jitter;
    const SCATTER = span(LEAVE);

    /* ---- the stops: the cover, what is said under it, then every section of the manifesto, a part at a time ---- */

    // A stop is an element of the page that is a window's height of scrolling (styles.css makes it
    // so), with what is shown while the scrolling is there. The first is the day: the first page and
    // what is presented under it, which are read where they lie, and scrolled as any page is.
    const top = document.querySelector(".day");
    if (!top) throw new Error("the page has no first page to stop at");
    const prelude = top.querySelector(".prelude");
    const stops = [{ el: top, chapter: null, said: [] }];
    // the dialogue is its own stop, where it says anything: it is put among the sections where it lies in the page
    let placed = !(opening && opening.children.length);
    const dialogue = () => {
      placed = true;
      stops.push({ el: opening, chapter: null, said: [...opening.children], opening: true });
    };
    const silent = (el) => el.classList.contains("step--break") || el.classList.contains("step--fold");
    const isLines = (el) => el.classList.contains("step--lines");
    /** the groups of what is said a line at a time: each p of it, or itself where it is one */
    const groupsOf = (block) => (block.matches("p") ? [block] : [...block.querySelectorAll(":scope > p")]);
    /** whether a group is a term alone: what the lines under it are of */
    const isLabel = (group) => group.children.length === 1 && group.firstElementChild.matches("dfn") && words(group) === words(group.firstElementChild);

    // Which sections are read as a page: the essays, and an interlude that stands next to one. Those that follow
    // one another are one stop, at the head of the first, and everything they say is its page.
    const chapters = tracks.flatMap((track) => [...track.querySelectorAll(":scope > .chapter")]);
    const isEssay = (chapter) => Boolean(chapter) && chapter.classList.contains("chapter--essay");
    const isInterlude = (chapter) => Boolean(chapter) && chapter.classList.contains("chapter--interlude");
    // (But an interlude that begins on a line said over and over is the closing screen: a scroll of its own.)
    const says = (chapter) => [...chapter.children].filter((child) => !child.classList.contains("chapter__head") && !silent(child));
    const closing = (chapter) => isInterlude(chapter) && says(chapter).length > 0 && says(chapter)[0].classList.contains("step--refrain");
    const beside = (chapter, other) => Boolean(other) && other.parentNode === chapter.parentNode && isEssay(other);
    const paged = chapters.map((chapter, n) => isEssay(chapter) || (isInterlude(chapter) && !closing(chapter) && (beside(chapter, chapters[n - 1]) || beside(chapter, chapters[n + 1]))));

    // Of a section read a scroll at a time, the first part is shown at its head's stop (an interlude's is a rule),
    // and each part after it at the separation it begins with. A separation with nothing before it in its
    // section, or nothing after it, separates nothing, and is no stop. A section with a numeral and a name has
    // its title for its first scroll, at its head, and what it says first at a stop put in after the head for
    // it (.step--first); unless what it says first is lines that begin with its name, which are then its title.
    let zone = null;
    chapters.forEach((chapter, n) => {
      const head = chapter.querySelector(":scope > .chapter__head");
      if (!head) throw new Error("a section has no head to stop at");
      if (!placed && opening.compareDocumentPosition(chapter) & Node.DOCUMENT_POSITION_FOLLOWING) {
        dialogue();
        zone = null;
      }
      if (paged[n]) {
        // (styles.css is told which they are, so that only the first of them is a stop)
        chapter.classList.add("chapter--paged");
        if (!zone) {
          chapter.classList.add("chapter--paged-first");
          stops.push((zone = { el: head, chapter, said: [], first: true, paged: true, parts: [], heads: [] }));
        }
        zone.parts.push(chapter);
        return;
      }
      zone = null;
      const named = head.children.length > 0;
      const lead = [...chapter.children].find((child) => child !== head && !silent(child)) || null;
      const name = named ? words(chapter.querySelector(".chapter__name") || head) : "";
      const entitled = Boolean(named && lead && isLines(lead) && groupsOf(lead).length && words(groupsOf(lead)[0]).toLowerCase() === name.toLowerCase());
      let part = { el: head, chapter, said: [], first: true, named };
      if (named && !entitled) {
        stops.push({ el: head, chapter, said: [], first: true, named, title: true });
        if (!lead) return;
        const filler = make("div", "step--first");
        filler.setAttribute("aria-hidden", "true");
        head.after(filler);
        part = { el: filler, chapter, said: [], named };
      }
      for (const child of [...chapter.children]) {
        if (child === head || child.classList.contains("step--first")) continue;
        if (!child.classList.contains("step--break")) part.said.push(child);
        else if (part.said.length) {
          stops.push(part);
          part = { el: child, chapter, said: [], named };
        }
      }
      if (part.said.length || part.first) stops.push(part);
      if (entitled) stops.find((stop) => stop.chapter === chapter).entitled = lead;
    });
    if (!placed) dialogue();
    const last = stops.length - 1;
    if (!stops.some((stop) => stop.chapter)) throw new Error("the page has no sections");

    /**
     * What the opening says, as the things it is said in. A quotation of several paragraphs is a
     * dialogue: a paragraph that opens with ‘ begins a stack, which runs to the next such; in it
     * what is said (as far as the line that closes with ’) is told from who says it. A paragraph
     * before any stack is said alone. Whose the quotation is goes with the last of them.
     */
    function voices(said) {
      const out = [];
      for (const each of said) {
        const lines = each.matches("blockquote") ? [...each.querySelectorAll(":scope > p")] : [];
        if (lines.length < 2) {
          out.push(each);
          continue;
        }
        const sets = [];
        for (const line of lines) {
          const opens = /^[‘‚]/.test(words(line));
          if (opens || !sets.length || !sets.at(-1).stack) sets.push({ stack: opens, lines: [] });
          sets.at(-1).lines.push(line);
        }
        sets.forEach((set, at) => {
          const one = each.cloneNode(false);
          let saying = true;
          one.classList.add(set.stack ? "stack" : "alone");
          if (set.stack) one.classList.add(`stack--${Math.min(set.lines.length, 4)}`);
          for (const line of set.lines) {
            const copy = line.cloneNode(true);
            copy.classList.add(!set.stack ? "voice--first" : saying ? "voice--said" : "voice--who");
            if (/[’][.,;…]*$/.test(words(line))) saying = false;
            one.append(copy);
          }
          if (at === sets.length - 1) for (const rest of each.querySelectorAll(":scope > :not(p)")) one.append(rest.cloneNode(true));
          out.push(one);
        });
      }
      return out;
    }

    // What of each scroll is seen, what it holds back, and its notes: { shown, held, notes, noteTo, points }.
    // What follows a fold is held, if there is a fold with something over it, until the reader presses for it
    // (`revealed`, below). A note is neither: it is a float beside what is said before it on its scroll
    // (`noteTo`; to the whole scroll, where nothing is). One whose lines each begin with a point is not a
    // float: its lines are the points of what it follows (`points`).
    // `headed` is whether the section's heading is read over the scroll as a running head: not over its title,
    // nor over an interlude, which has none, nor over a page, whose headings are in it.
    const pointed = (note) => {
      const rows = [...note.querySelectorAll(":scope > p > span")];
      return rows.length > 1 && rows.length === note.querySelectorAll(":scope > p > *").length && rows.every((row) => POINTED.test(row.textContent));
    };
    for (const stop of stops) {
      if (stop.opening) stop.said = voices(stop.said);
      const note = (each) => !stop.paged && each.classList.contains("step--note");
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
      stop.headed = Boolean(stop.chapter) && Boolean(stop.named) && !stop.title && !stop.entitled;
      // (the closing screen: styles.css sets what it says after its line as the page's last word)
      stop.closing = Boolean(stop.chapter) && !stop.paged && closing(stop.chapter);
      // (and what it says after a separation is the page's foot: by day again, on the first page's paper)
      stop.foot = stop.closing && !stop.first;
      // A scroll that holds nothing back says its things one at a time: each is a phase of it, which gives way
      // to the next, and the last stays (one thing is one phase). (`phase`, below, is which is shown.)
      stop.phases = null;
      if ((stop.chapter || stop.opening) && !stop.paged && !stop.held.length && stop.shown.length) stop.phases = stop.shown.map((each) => [each]);
    }
    /** which phase of the scroll that is shown is on the stage: always the first, when a scroll is come to */
    let phase = 0;
    /** whether a scroll is said a phase at a time: not for a reader who has asked for stillness, who is shown all of it together */
    const staged = (stop) => Boolean(stop.phases) && !still.matches;

    /** how large each scroll of a section is set, as a part of the size of the text: as large as lets it all be in the window (`measure` finds it) */
    const fit = stops.map(() => 1);
    /** what has been pressed open, of what the scrolls hold back: it stays open until it is pressed again */
    const revealed = stops.map(() => false);

    /* ---- the stage, in front of the cover ---- */

    // behind everything, in the window: the paper by day and the night after it (styles.css draws it)
    const sky = make("div", "sky");
    sky.setAttribute("aria-hidden", "true");
    document.body.prepend(sky);

    const stage = make("div", "stage");
    // the text itself is in the page, where it is read aloud from; this is its picture
    stage.setAttribute("aria-hidden", "true");
    const headBox = make("div", "stage__head");
    const bodyBox = make("div", "stage__body");
    const column = make("div", "stage__column");
    column.append(headBox, bodyBox);
    stage.append(column);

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
      // how tall it stands on the line, in ticks: styles.css makes a part a little over half of one, a page one and a bit, and the first page and a section's beginning two and a bit
      ticks += kind === "part" ? 0.6 : kind === "page" ? 1.4 : 2.3;
      if (number) link.append(Object.assign(make("span", "toc__number"), { textContent: number }));
      if (name) link.append(Object.assign(make("span", "toc__name"), { textContent: name }));
      if (spoken) link.setAttribute("aria-label", spoken);
      item.append(link);
      list.append(item);
      marks[i] = item;
    };
    entry(0, "home", "G", "", "Gesserit");
    // what is presented under the first page is no stop of its own (it is on the first page's page), and has a mark
    // as what is read as a page has: the browser itself goes where it leads
    let presentedMark = null;
    if (prelude && prelude.id) {
      presentedMark = make("li", "toc__item toc__item--page");
      const link = make("a", "toc__link");
      link.href = `#${prelude.id}`;
      link.setAttribute("aria-label", words(prelude.querySelector(".prelude__name") || prelude));
      ticks += 1.4;
      presentedMark.append(link);
      list.append(presentedMark);
    }
    for (let i = 1, part = 1; i <= last; i++) {
      const { chapter, first, named } = stops[i];
      if (!chapter) {
        entry(i, "part", "", "", stops[i].el.getAttribute("aria-label") || "Opening");
        continue;
      }
      // what is read as a page has one mark for all of it, with no numeral and no name: darker than a tick
      if (stops[i].paged) {
        entry(i, "page", "", "", chapter.getAttribute("aria-label") || (chapter.querySelector(".chapter__name")?.textContent || "").trim() || "Interlude");
        continue;
      }
      part = first ? 1 : part + 1;
      // an interlude has no numeral: each scroll of it is a tick on the line
      if (!named) {
        entry(i, "part", "", "", `${chapter.getAttribute("aria-label") || "Interlude"}, part ${part}`);
        continue;
      }
      const number = (chapter.querySelector(".chapter__number")?.textContent || "").trim().replace(/\.$/, "");
      const name = (chapter.querySelector(".chapter__name")?.textContent || "").trim();
      // (a section may have a name and no numeral)
      const spoken = number && name ? `${number}. ${name}` : name || `Section ${number}`;
      // a section's beginning carries its numeral; each scroll after it is a tick on the line
      if (first) entry(i, "chapter", number, name, spoken);
      else entry(i, "part", "", "", `${spoken}, part ${part}`);
    }
    toc.append(list);
    // however many scrolls the text is given, the line is as tall as the window has room for: a tick is that, shared out
    toc.style.setProperty("--ticks", ticks.toFixed(2));
    document.body.append(stage, toc);

    /* ---- layers: what is shown on the stage ---- */

    const plainStep = (el) => el.matches("p.step, div.step") && !/(?:^|\s)step--/.test(el.className);
    const copyOf = (said) => {
      const copy = said.cloneNode(true);
      // a heading in a page is a heading there, and not the stop the page's own is
      if (copy.classList.contains("chapter__head")) copy.className = "essay__head";
      for (const named of [copy, ...copy.querySelectorAll("[id]")]) named.removeAttribute("id");
      return copy;
    };
    const secs = (ms) => (ms / 1000).toFixed(2);

    /**
     * Says when each part of a thing comes: its groups of lines, or its paragraphs (a
     * quotation's too, where it has several), one after
     * another from `from` (in milliseconds after its layer is laid), each when the one before is
     * whole, or all at once where they come `together`. Gives back when the last of them is whole.
     */
    function inTurn(block, from = 0, together = false) {
      if (block.classList.contains("unit")) {
        // the first side a line at a time, and each side after it whole, when the one before is
        let at = from;
        [...block.querySelectorAll(":scope > .side")].forEach((side, n) => {
          if (!n) at = popped(side, from, together, UNIT_POP);
          else {
            side.classList.add("in");
            side.style.setProperty("--at", secs(together ? from : at));
            at = (together ? from : at) + UNIT_FADE;
          }
        });
        return at;
      }
      if (block.classList.contains("labelled")) return popped(block, from, together);
      const several = ((isLines(block) || plainStep(block)) && block.matches("div")) || (block.matches("blockquote") && block.querySelectorAll(":scope > p").length > 1);
      const parts = several ? [...block.querySelectorAll(":scope > p")] : [block];
      const when = (n) => from + (together ? 0 : n * IN);
      parts.forEach((part, n) => {
        part.classList.add("in");
        part.style.setProperty("--at", secs(when(n)));
      });
      // (whose a quotation is, under its paragraphs, comes with the last of them)
      if (several)
        for (const rest of block.querySelectorAll(":scope > :not(p)")) {
          rest.classList.add("in");
          rest.style.setProperty("--at", secs(when(parts.length - 1)));
        }
      return from + (together ? 1 : Math.max(1, parts.length)) * IN;
    }

    /**
     * What stands under a term (a block of lines, or one side of a unit) pops up a line at a
     * time: the term, and then each line under it, a moment apart (`apart`). Gives back when the
     * last of them is there.
     */
    function popped(box, from = 0, together = false, apart = POP) {
      const rows = [...box.querySelectorAll(":scope > p")].flatMap((group) => {
        const lines = [...group.children];
        return lines.length > 1 && lines.every((line) => line.matches("span")) ? lines : [group];
      });
      rows.forEach((row, n) => {
        row.classList.add("in", "pop");
        row.style.setProperty("--at", secs(together ? from : from + n * apart));
      });
      return from + (together ? 1 : Math.max(1, rows.length)) * apart;
    }

    /**
     * Sets a thing as what it is, beyond what styles.css can tell from the page. Of lines: a
     * group that is a term alone is the label of what follows it (.label, and the block
     * .labelled; alone in its block, .lone), and lines with more than one such term are a unit
     * (.unit): a side to each term (.side), side by side. A line of signs with no letter in it
     * is noise (.glyphs); a line said again straight under itself is one of a row of bubbles
     * (.bubble, the last of them .bubble--last); and a group of more than two lines of one word
     * each is a column of them, at the left (.column). A passage of several paragraphs is prose,
     * at the left to one measure (.prose); one paragraph is a beat, in the middle.
     */
    function dress(block) {
      if (!isLines(block)) {
        if (plainStep(block)) block.classList.add(block.matches("div") && block.querySelectorAll(":scope > p").length > 1 ? "prose" : "beat");
        return;
      }
      const groups = groupsOf(block);
      const terms = isLabel(groups[0] || block) ? groups.filter(isLabel) : [];
      for (const term of terms) term.classList.add("label");
      if (terms.length) block.classList.add(groups.length === 1 ? "lone" : terms.length > 1 ? "unit" : "labelled");
      groups.forEach((group) => {
        const rows = group.children.length && [...group.children].every((row) => row.matches("span")) ? [...group.children] : [group];
        const same = (one, other) => Boolean(one && other) && words(one) === words(other);
        let run = 0;
        rows.forEach((row, r) => {
          const said = words(row);
          if (said.length > 3 && !/\p{L}/u.test(said)) row.classList.add("glyphs");
          const again = same(row, rows[r - 1]);
          if (!again && !same(row, rows[r + 1])) return;
          run = again ? run + 1 : 0;
          // (what swells is the saying itself, about its own middle, and not the line it is on)
          const inner = make("span", "bubble__in");
          inner.append(...row.childNodes);
          row.append(inner);
          row.classList.add("bubble");
          row.style.setProperty("--n", run);
          if (!same(row, rows[r + 1])) row.classList.add("bubble--last");
        });
        if (rows.length > 2 && !rows.some((row) => row.classList.contains("bubble")) && rows.every((row) => !/\s/.test(words(row)))) {
          group.classList.add("column");
          block.classList.add("has-column");
        }
      });
      // a unit: each term with what follows it, as far as the next term, is a side of it
      if (terms.length > 1) {
        const sides = [];
        for (const group of groups) {
          if (isLabel(group)) sides.push(make("div", "side labelled"));
          sides.at(-1).append(group);
        }
        block.replaceChildren(...sides);
      }
    }

    /** wraps the words that blink, in what a quotation of the opening says */
    function blinks(el) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const texts = [];
      while (walker.nextNode()) if (BLINKS.test(walker.currentNode.data)) texts.push(walker.currentNode);
      for (const text of texts) {
        const set = document.createDocumentFragment();
        text.data.split(BLINKS).forEach((run, n) => {
          if (!run) return;
          if (n % 2) set.append(Object.assign(make("span", "blink"), { textContent: run }));
          else set.append(run);
        });
        text.replaceWith(set);
      }
    }

    /** a section's numeral and its name, as its title: to stand alone, or over the lines that begin with it */
    function titleOf(chapter, tag = "div") {
      const title = make(tag, "title");
      for (const child of chapter.querySelector(".chapter__head").children) title.append(child.cloneNode(true));
      return title;
    }

    /**
     * The points of something said (a note whose lines each begin with a point), set about it:
     * the first two over it, at the left and at the right, the next two under it the same way,
     * and any more under those in the middle. They come quickly, each a moment after the one
     * before it has begun to (--at), stay together long enough to be read, and go together
     * (--out). Gives back when they have gone.
     */
    function constellate(copy, note, from) {
      const box = make("div", "constellation");
      const rows = [...note.querySelectorAll(":scope > p > span")];
      const place = ["ul", "ur", "ll", "lr"];
      let at = from + GAP;
      const points = rows.map((row, n) => {
        const point = make("span", `point point--${place[n] || "foot"}`);
        point.append(...row.cloneNode(true).childNodes);
        const first = document.createTreeWalker(point, NodeFilter.SHOW_TEXT).nextNode();
        if (first) first.data = first.data.replace(POINTED, "");
        point.style.setProperty("--at", secs(at));
        at += n < rows.length - 1 ? POINT_APART : POINT;
        return point;
      });
      const out = at + STAY * 1.5;
      box.style.setProperty("--out", secs(out));
      copy.replaceWith(box);
      copy.classList.add("constellation__of");
      box.append(...points.slice(0, 2), copy, ...points.slice(2));
      return out + OUT;
    }

    /** what is said at stop `i`, as a layer for the stage: one page, with what the scroll holds back under what it shows, open or not */
    function bodyLayer(i, open = revealed[i], at = phase) {
      const stop = stops[i];
      if (stop.paged) return pageLayer(i);
      // (a phase at a time, where the scroll is said so: `nth` is which)
      const alone = staged(stop);
      const nth = alone ? Math.min(at, stop.phases.length - 1) : 0;
      // (an interlude before the first section is what all of them are the text of: styles.css sets it as a title)
      const leading = Boolean(stop.chapter) && stop.chapter === chapters[0] && isInterlude(stop.chapter);
      const el = make("div", `layer layer--page${stop.opening ? " layer--opening" : ""}${leading ? " layer--leading" : ""}${stop.foot ? " layer--foot" : ""}${stop.title ? " layer--title" : ""}${stop.closing ? " layer--closing" : ""}${alone || stop.title ? " layer--alone" : " layer--whole"}`);
      // (in a block of its own: the page is held in the middle of its room, and what it says is spaced as on the plain page)
      const flow = make("div", "layer__flow");
      const press = () => unfold(i);
      const layer = { el, index: i, phase: nth, whole: IN, cue: IN, box: null, noise: [] };
      // (for a reader who has asked for stillness everything in it is simply there: styles.css is told, and it is measured so)
      el.classList.toggle("is-still", still.matches);
      // (a scroll of a section is set as large as lets it be in the window: `measure` finds how large)
      if (stop.chapter && fit[i] !== 1) flow.style.fontSize = `${fit[i]}em`;
      el.append(flow);
      if (stop.title) {
        const title = titleOf(stop.chapter);
        title.classList.add("in");
        flow.append(title);
        return layer;
      }
      const said = alone ? stop.phases[nth] : stop.shown;
      const copies = new Map();
      const wholeAt = new Map();
      let whole = 0;
      for (const each of said) {
        const copy = copyOf(each);
        // a line said over and over is a wheel, where it is said alone (and for a reader who has not asked for stillness)
        if (alone && said.length === 1 && copy.classList.contains("step--refrain") && copy.children.length > 2) {
          layer.wheel = wheelOf(copy);
          copies.set(each, layer.wheel.el);
          flow.append(layer.wheel.el);
          continue;
        }
        copies.set(each, copy);
        // the lines that begin with the section's name have its title for that line
        if (each === stop.entitled) {
          const first = groupsOf(copy)[0];
          first.replaceChildren(...titleOf(stop.chapter, "span").childNodes);
          first.classList.add("title");
          copy.classList.add("entitled");
        }
        dress(copy);
        if (stop.opening) blinks(copy);
        // pressed, what is shown opens what is under it, as the arrow does
        if (stop.held.length) {
          copy.classList.add("opens");
          copy.addEventListener("click", press);
        }
        flow.append(copy);
      }
      for (const each of said) {
        // (a title with the lines under it is there from the start, all of it; and so is everything a scroll shows
        // where it is not said a thing at a time)
        // (a wheel is whole when it has stopped)
        const done = layer.wheel ? NOTCH_LEAD + layer.wheel.count * NOTCH_TIME : inTurn(copies.get(each), 0, !alone || each === stop.entitled);
        wholeAt.set(each, done);
        whole = Math.max(whole, done);
      }
      // the lines a scroll comes to rest on are held: the last thing it says, where that is lines (not under a term)
      const rests = alone ? nth === stop.phases.length - 1 && said.at(-1) : stop.shown.at(-1);
      if (rests && isLines(rests) && !copies.get(rests).matches(".unit, .labelled, .lone")) copies.get(rests).classList.add("held");
      if (stop.opening && rests && rests.matches(".retort")) copies.get(rests).classList.add("held");
      // (when they are whole the reader may go on: its points and its floats are not waited for)
      layer.cue = whole || IN;
      // the points of what is said are set about it: each in its turn, once it is whole, and then gone
      for (const [of, note] of stop.points) {
        const copy = copies.get(of);
        if (copy) whole = Math.max(whole, constellate(copy, note, wholeAt.get(of)));
      }
      if (stop.held.length) {
        // an arrow, and under it, unseen until it is pressed open, the rest of what the scroll says
        const box = (layer.box = make("div", "more"));
        const toggle = make("div", "more__toggle");
        const panel = make("div", "more__panel");
        const inner = make("div", "more__inner");
        const text = make("div", "more__text");
        for (const held of stop.held) {
          const copy = copyOf(held);
          // what is held is read as statements, and a paragraph of an essay's length is not one
          if (plainStep(copy)) for (const p of copy.matches("p") ? [copy] : copy.querySelectorAll(":scope > p")) sentences(p);
          text.append(copy);
        }
        // each thing said there arrives in its turn as it opens: a statement, a sentence of a long one, an entry, or whatever else is one thing
        let n = 0;
        const each = (of) => (of.querySelector(":scope > .sentence") ? [...of.querySelectorAll(":scope > .sentence")] : [of]);
        for (const step of text.children) {
          const parts = step.matches(".step--lexicon")
            ? [...step.querySelectorAll(":scope > .entry")]
            : step.matches("p") || /(?:^|\s)step--/.test(step.className)
              ? each(step)
              : [...step.querySelectorAll(":scope > p")].flatMap(each);
          for (const part of parts.length ? parts : [step]) {
            part.classList.add("said");
            part.style.setProperty("--n", Math.min(n++, 9));
          }
        }
        inner.append(text);
        panel.append(inner);
        box.append(toggle, panel);
        box.classList.toggle("is-open", open);
        toggle.addEventListener("click", press);
        flow.append(box);
      }
      // A note is a float: it comes a moment after what it is a note to is whole, and goes when that does. It is
      // written after that (or at the foot, where it is a note to the whole scroll): styles.css stands it in
      // the margin where the window has one, and leaves it under what it follows where it has not.
      for (const note of stop.notes) {
        const of = stop.noteTo.get(note);
        if (of && !copies.has(of)) continue;
        const copy = copyOf(note);
        copy.classList.add("float", "in");
        const from = (of ? wholeAt.get(of) : whole) + (alone ? GAP : 0);
        copy.style.setProperty("--at", secs(alone ? from : 0));
        whole = Math.max(whole, from + IN);
        const anchor = of ? copies.get(of) : null;
        let after = anchor && (anchor.closest(".constellation") || anchor);
        while (after && after.nextElementSibling && after.nextElementSibling.classList.contains("float")) after = after.nextElementSibling;
        if (after) after.after(copy);
        else if (layer.box) layer.box.before(copy);
        else flow.append(copy);
      }
      layer.whole = whole || IN;
      // (the noise: the lines of it, which are kept changing while it is read)
      layer.noise = [...flow.querySelectorAll(".glyphs")];
      return layer;
    }

    /**
     * A line said over and over, as a wheel: its sayings set about a drum, of which the window
     * shows one (styles.css, .wheel: --k is which saying a line is, and --turn how many notches
     * the wheel has been turned). `roll` turns it.
     */
    function wheelOf(refrain) {
      const el = make("div", "wheel");
      const lines = [...refrain.children];
      lines.forEach((line, n) => {
        const one = make("span", "wheel__line");
        one.append(...line.cloneNode(true).childNodes);
        one.style.setProperty("--k", n + 1);
        el.append(one);
      });
      el.style.setProperty("--turn", 0);
      return { el, count: lines.length, timer: 0 };
    }

    /** turns a layer's wheel, from when it is laid: a notch at a time, each bringing the next saying up into the window, and it stops on the last, which is then alone there */
    function roll(layer) {
      const wheel = layer.wheel;
      let turned = 0;
      const stopped = () => wheel.el.classList.add("is-stopped");
      const notch = () => {
        turned += 1;
        wheel.el.style.setProperty("--turn", turned);
        wheel.timer = setTimeout(turned < wheel.count ? notch : stopped, NOTCH_TIME);
      };
      wheel.timer = setTimeout(notch, NOTCH_LEAD);
    }

    /** and stops it where it is (`on` its last saying, for a reader who asks to go on while it is turning) */
    function unroll(layer, on = false) {
      const wheel = layer.wheel;
      if (!wheel) return;
      clearTimeout(wheel.timer);
      if (!on) return;
      wheel.el.style.setProperty("--turn", wheel.count);
      wheel.el.classList.add("is-stopped");
    }

    /**
     * What is read as a page, as a layer: a part for each of its sections (.part), which opens,
     * where the section has a numeral and a name, on its title (.screen--title: alone, with a
     * window's height to itself, and put together letter by letter when it is scrolled to: see
     * `letter`) and then has the section's heading; and in it what stands between each two
     * separations, set where it lies. One paragraph is writing (an essay's, where it is long: .essay__text;
     * otherwise a beat), which fades in as it is scrolled to (.reveal). A line, or several
     * things together, has a window's height to itself (.screen); the several things are in one
     * place there (.seq) and are said one at a time from when it is scrolled to, each coming
     * (--at) and going (--out) but the last, which stays. Things said in one place and the short
     * paragraphs beside them are one run (.run), close together, in one window's height.
     * `layer.items` are what is watched as the page is scrolled (see `look`): each waits for the
     * one before it in its section (`after`), so that they come in the order they are written.
     */
    function pageLayer(i) {
      const stop = stops[i];
      const el = make("div", "layer layer--page layer--paged");
      const flow = make("div", "layer__flow");
      const layer = { el, index: i, phase: 0, whole: IN, box: null, noise: [], paged: true, items: [], parts: [] };
      el.classList.toggle("is-still", still.matches);
      const watch = (of, more = {}) => {
        const item = { el: of, on: false, done: false, timer: 0, length: IN, ...more };
        layer.items.push(item);
        return item;
      };
      stop.parts.forEach((chapter) => {
        const interlude = isInterlude(chapter);
        const part = make("div", `part ${interlude ? "part--interlude" : "part--essay"}`);
        layer.parts.push({ el: part, chapter, interlude });
        const head = chapter.querySelector(":scope > .chapter__head");
        // what was last watched in this section: what follows it waits for it to have been said, where both are in the window
        let before = null;
        const next = (of, more = {}) => (before = watch(of, { after: before, ...more }));
        if (head.children.length) {
          // every section opens on its title: here it is a window's height of the page, and the heading is over what follows it
          const opener = make("div", "screen screen--title");
          const title = titleOf(chapter);
          title.classList.add("reveal");
          opener.append(title);
          part.append(opener, copyOf(head));
          next(opener, { screen: true, title, length: span(ARRIVE) + 340 });
        }
        // what stands between two separations is one part of it (a fold is nothing here: everything is said)
        const beats = [[]];
        for (const child of chapter.children) {
          if (child === head || child.classList.contains("step--fold")) continue;
          if (!child.classList.contains("step--break")) beats.at(-1).push(child);
          else if (beats.at(-1).length) beats.push([]);
        }
        let notes = 0;
        const made = beats
          .map((beat) => {
            const said = beat.filter((each) => !each.classList.contains("step--note")).map(copyOf);
            // its notes stand in the margins turn about, the first of them at the right (below a window with margins, between the paragraphs)
            const asides = beat
              .filter((each) => each.classList.contains("step--note"))
              .map((each) => {
                const copy = copyOf(each);
                copy.classList.toggle("step--left", notes++ % 2 === 1);
                return copy;
              });
            const writing = said.length === 1 && plainStep(said[0]);
            for (const each of said) {
              dress(each);
              // (lines, in a page, are what it comes to rest on)
              if (isLines(each) && !each.matches(".unit, .labelled, .lone")) each.classList.add("held");
            }
            return { said, asides, several: said.length > 1, writing, short: writing && words(said[0]).length < LONG };
          })
          .filter((one) => one.said.length);
        const set = (one, run) => {
          const into = run || part;
          const { said } = one;
          if (one.several) {
            // several things, in one place: each in its turn, and the last stays
            const slot = make("div", run ? "seq" : "screen seq");
            let at = 0;
            said.forEach((member, n) => {
              member.classList.add("seq__one");
              member.style.setProperty("--at", secs(at));
              if (n < said.length - 1) {
                // (it stays as long as it takes to read)
                const stay = linger([member]);
                member.style.setProperty("--out", secs(at + IN + stay));
                at += IN + stay + OUT + GAP;
              } else member.classList.add("seq__last");
              slot.append(member);
            });
            into.append(slot);
            next(slot, { screen: !run, timed: true, length: at + IN });
          } else if (!one.writing) {
            // a line alone: a window's height to itself
            const screen = make("div", "screen");
            said[0].classList.add("reveal");
            screen.append(said[0]);
            into.append(screen);
            next(screen, { screen: true });
          } else {
            const text = said[0];
            text.classList.remove("beat", "prose");
            text.classList.add("reveal", one.short ? "beat" : "essay__text");
            into.append(text);
            next(text);
          }
          into.append(...one.asides);
        };
        // Things said in one place and the short paragraphs next to them are a run (.run): one under another, close
        // as the paragraphs of one piece of writing are, with a window's height to themselves together.
        const near = (one) => Boolean(one) && (one.several || one.short);
        for (let n = 0; n < made.length; ) {
          let end = n;
          if (near(made[n])) while (near(made[end + 1])) end++;
          const members = made.slice(n, end + 1);
          const run = members.length > 1 && members.some((one) => one.several) ? make("div", "screen run") : null;
          for (const one of members) set(one, run);
          if (run) part.append(run);
          n = end + 1;
        }
        flow.append(part);
      });
      el.append(flow);
      layer.noise = [...flow.querySelectorAll(".glyphs")];
      return layer;
    }

    /**
     * Keeps a line of noise from keeping still: while its scroll is the one read, signs of it
     * change places, again and again. The line is as long as it was, being made of the same
     * signs. Not where motion is not wanted.
     */
    let unrest = 0;
    function restless() {
      if (unrest) return;
      unrest = setInterval(() => {
        if (still.matches || document.hidden || !live || !live.noise || !live.noise.length) return;
        for (const row of live.noise) {
          const text = row.firstChild;
          if (!text || text.nodeType !== Node.TEXT_NODE || row.childNodes.length !== 1) continue;
          const signs = [...text.data];
          if (signs.length < 2) continue;
          for (let times = 0; times < 3; times++) {
            const one = (Math.random() * signs.length) | 0;
            const other = (one + 1 + ((Math.random() * (signs.length - 1)) | 0)) % signs.length;
            [signs[one], signs[other]] = [signs[other], signs[one]];
          }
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
      if (words(p).length < least) return;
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
      if (!revealed[i] && want === i && Math.abs(scrollY - tops[i]) > 1) scrollTo({ top: tops[i], left: 0, behavior: "instant" });
      scrolled();
    }

    /** a section's numeral and name, as a layer for the head of the stage: the running head over its scrolls */
    function headLayer(chapter) {
      const el = make("div", "layer layer--head");
      for (const child of chapter.querySelector(".chapter__head").children) el.append(child.cloneNode(true));
      return { el, index: null, phase: 0, whole: IN, box: null, noise: [] };
    }

    /* ---- letters: the cover (the page's own, the layer at stop 0), and what is left and come to between sections ---- */

    /** wraps each word of what is written in `el` in a span of its own, and gives the spans back */
    function wordify(el) {
      const found = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      for (const text of texts) {
        // (what was made a word before is one still)
        if (text.parentNode.classList.contains("w")) {
          if (text.parentNode.childNodes.length === 1) found.push(text.parentNode);
          continue;
        }
        const set = document.createDocumentFragment();
        for (const run of text.data.split(/([ \t\n\r\f]+)/)) {
          if (!run) continue;
          if (/^[ \t\n\r\f]+$/.test(run)) {
            set.append(" ");
            continue;
          }
          const w = make("span", "w");
          w.textContent = run;
          set.append(w);
          found.push(w);
        }
        text.replaceWith(set);
      }
      return found;
    }

    // what the cover says, a word at a time (and the word that stood there large, where it is brought back: its two parts are each taken as a word)
    mark.classList.add("peel");
    const cover = { el: mark, index: 0, words: [...mark.querySelectorAll(".initial, .wordmark__rest")], pieces: null, chars: null, way: 0, since: 0, finish: null, noise: [] };
    for (const w of cover.words) w.classList.add("w");
    for (const under of mark.querySelectorAll(".wordmark__under, .wordmark__says")) cover.words.push(...wordify(under));

    /**
     * Takes a layer's words (`layer.words`) apart into letters that can each be moved, every one exactly where it
     * stood in its word, and all of them `p` of the way to being there (0 unseen, 1 as written).
     * The word itself stays in the line, unseen, so that nothing about the lines changes.
     */
    function split(layer, p) {
      if (layer.chars) return;
      const frame = layer.el.getBoundingClientRect();
      const range = document.createRange();
      const pieces = [];
      // first everything is measured, and only then is anything changed
      for (const w of layer.words) {
        const text = w.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) continue;
        const box = w.getBoundingClientRect();
        if (!box.width) continue;
        if (box.bottom < -NEAR || box.top > innerHeight + NEAR) continue;
        const slots = [];
        // (a letter is one sign, which is not always one unit of the text)
        for (let at = 0, units = 1; at < text.length; at += units) {
          units = text.data.codePointAt(at) > 0xffff ? 2 : 1;
          range.setStart(text, at);
          range.setEnd(text, at + units);
          const rect = range.getBoundingClientRect();
          slots.push({ real: text.data.slice(at, at + units), left: rect.left - box.left, width: rect.width, x: rect.left - frame.left, y: rect.top - frame.top });
        }
        pieces.push({ w, text: text.data, slots });
      }
      const chars = [];
      for (const { w, text, slots } of pieces) {
        const ghost = make("span", "w__ghost");
        ghost.textContent = text;
        const set = [ghost];
        for (const slot of slots) {
          const el = make("span", "ch");
          el.textContent = slot.real;
          el.style.left = `${slot.left.toFixed(2)}px`;
          el.style.width = `${slot.width.toFixed(2)}px`;
          if (p < 1) el.style.opacity = "0";
          chars.push({ el, real: slot.real, x: slot.x, y: slot.y, p, drawn: p, wait: 0, cipher: false, lead: false, next: 0 });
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

    /** says how long each letter waits before it moves: by its column, its line and a little by chance */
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
        c.wait = columns.get(column) + lineOf.get(c) * perLine + Math.random() * how.jitter;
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
    let frame = 0; // the frame in which they are next moved
    let before = 0;

    function animate(now) {
      const passed = Math.min(50, now - before);
      before = now;
      for (const layer of [...moving]) {
        const how = layer.way > 0 ? ARRIVE : LEAVE;
        const since = now - layer.since;
        let busy = false;
        for (const c of layer.chars || []) {
          if (since >= c.wait) c.p = between(0, c.p + (layer.way * passed) / how.length, 1);
          if (layer.way > 0 ? c.p < 1 : c.p > 0) busy = true;
          paint(c, layer.way, now);
        }
        if (!busy) {
          moving.delete(layer);
          if (layer.finish) layer.finish();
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

    /** whether the first page is in the window: it is the head of a page that is scrolled, and may be far above it */
    const seen = () => scrollY < innerHeight * 0.85;

    /** takes the cover apart and away. It may not have finished arriving. (Where nobody can see it, it only goes.) */
    function uncover() {
      const end = () => {
        cover.finish = null;
        unsplit(cover);
        mark.classList.add("is-gone");
      };
      if (still.matches || !seen()) {
        mark.classList.add("is-faint");
        cover.finish = end;
        setTimeout(() => cover.finish === end && end(), FADE);
        return;
      }
      split(cover, 1);
      mark.classList.add("is-above");
      move(cover, -1, LEAVE, end);
    }

    /** puts the cover together again, letter by letter. It may still have been leaving. */
    function recover() {
      cover.finish = null;
      moving.delete(cover);
      unsplit(cover);
      if (still.matches || !seen()) {
        mark.classList.add("is-faint");
        mark.classList.remove("is-gone", "is-above", "is-below", "is-set");
        void mark.offsetWidth;
        mark.classList.remove("is-faint");
        return;
      }
      // measured as it will lie, then set beneath, and from there let rise
      mark.classList.add("is-set");
      mark.classList.remove("is-gone", "is-above", "is-faint");
      split(cover, 0);
      mark.classList.add("is-below");
      mark.classList.remove("is-set");
      void mark.offsetWidth;
      mark.classList.remove("is-below");
      move(cover, 1, ARRIVE, () => {
        cover.finish = null;
        // the last letters are still taking their colour: the words are made whole once they have it
        setTimeout(() => !cover.finish && live === cover && unsplit(cover), 340);
      });
    }

    /* ---- where the scrolling is, and how far each stop's page runs on below the window ---- */

    let tops = []; // where each stop begins, down the page
    let ends = []; // and how far down the scrolling has taken its page to its foot
    const over = stops.map(() => 0); // how much more than a window's height of scrolling each stop is given: as much as its page is taller than its room,
    const overShut = stops.map(() => 0); // which is this with what it holds back shut,
    const overOpen = stops.map(() => 0); // and this with it open
    // the window at its smallest, on a phone whose bars come and go: a page's foot must be in reach then too
    const least = make("div");
    least.style.cssText = "position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
    // and at its tallest, which is what a stop is a window's height of
    const most = make("div");
    most.style.cssText = "position:fixed;top:0;left:0;width:0;height:100vh;height:100lvh;visibility:hidden;pointer-events:none";
    document.body.append(least, most);

    /*
     * The first page is come to three times before it is scrolled (`act`): the halo says who presents (0); pressed,
     * it says what is presented (1); pressed again, the figure comes about it and what is presented is written over
     * her (2), and from then on the page is scrolled as any page is. styles.css shows each (html.is-act-1,
     * html.is-act-2); until the last the page is held where it is (html.is-held).
     */
    let act = 0;
    /** whether a press that way (1 is on, -1 back) is the first page's to answer: it is at its head, and has another face that way */
    const held = (way) => want === 0 && scrollY < 2 && (way > 0 ? act < 2 : act > 0);
    function perform(to) {
      to = between(0, to, 2);
      if (to === act) return;
      act = to;
      root.classList.toggle("is-act-1", act === 1);
      root.classList.toggle("is-act-2", act === 2);
      reflect();
      scrolled();
    }

    /** how far into a stop the scrolling is, of what it is given beyond a window's height: how far its page has been moved up by the scrolling */
    const into = (i) => between(0, scrollY - tops[i], over[i]);

    /** stands a page where the scrolling has it */
    function place(layer) {
      if (layer.index === null || layer === cover) return;
      layer.el.style.transform = `translateY(${-into(layer.index).toFixed(1)}px)`;
    }

    /* ---- laying a layer on the stage, and taking one off ---- */

    const layers = new Set(); // every layer on the stage
    const leaving = new Set(); // those that are going
    let pull = innerHeight * PULL;
    let room = 0; // how tall the room for a page is
    let foot = 0; // how much of it a page keeps clear of the arrow, at its foot
    let under = 0; // and how much it keeps under what it says where it can, so that this is centred a little above the middle of the window
    let at = 0; // where the scrolling is, in stops and parts of the way from one to the next

    /** carries the layers a little way with the scrolling, so that the page is felt to move under the hand (a finger's scrolling: a step is all at once) */
    function carry() {
      if (still.matches) return;
      for (const layer of layers) {
        if (layer.index === null || layer.paged) continue;
        const off = layer.index - at;
        // (what the scrolling has left all at once, by a step or for a place asked for by name, stays where it was
        // read, and only fades: it is not thrown up or down the window as it goes)
        if (layer.stayed || Math.abs(off) >= 1 || Math.abs(off - (layer.off ?? off)) > 0.5) {
          layer.stayed = true;
          continue;
        }
        layer.off = off;
        layer.el.style.translate = `0 ${(off * pull).toFixed(1)}px`;
      }
    }

    /**
     * Sets a paragraph that runs to more lines than a few from the left, in its column, as
     * writing is: only what is short is set in the middle. (It is as many lines either way.)
     */
    function align(layer) {
      for (const p of layer.el.querySelectorAll("p.beat, .beat > p")) {
        p.classList.remove("long");
        const line = parseFloat(getComputedStyle(p).lineHeight);
        if (line && Math.round(p.getBoundingClientRect().height / line) > SHORT) p.classList.add("long");
      }
    }

    /**
     * Keeps as much room under a page as centres what it says where the window is read (`under`,
     * which `measure` finds), or as much of that as there is: a page with more to say than leaves
     * that room has what room there is, and is never made taller than its room by it.
     */
    function settle(layer) {
      const el = layer.el;
      if (layer.index === null || layer.paged) return;
      el.style.setProperty("--pad-rest", "0px");
      el.style.minHeight = "0";
      const spare = room - el.offsetHeight;
      el.style.minHeight = "";
      el.style.setProperty("--pad-rest", `${Math.round(foot + between(0, spare, under - foot))}px`);
    }

    /**
     * Lays a layer on the stage: what is in it comes as styles.css has it come, each part in its
     * turn. Where it is `lettered` (a section come to from another), what it says first is put
     * together letter by letter instead; where it is `prompt` (the reader asked for it by name),
     * it comes at once, a little from the `way` it lies.
     */
    function lay(layer, { lettered = false, prompt = false, way = 0 } = {}) {
      const el = layer.el;
      (layer.index === null ? headBox : bodyBox).append(el);
      layers.add(layer);
      layer.since = performance.now();
      place(layer);
      el.classList.toggle("is-still", still.matches);
      layer.prompt = prompt && !lettered;
      el.classList.toggle("layer--prompt", layer.prompt);
      // (and it comes from the way the page would have: from below for a place further on, from above for one before)
      el.style.setProperty("--way", layer.prompt ? way : 0);
      align(layer);
      settle(layer);
      if (lettered && !still.matches && !layer.paged) {
        // what is there from the start: its letters, none of them yet seen
        const first = [...el.querySelectorAll(".in")].filter((part) => !(parseFloat(part.style.getPropertyValue("--at")) > 0));
        const outer = first.filter((part) => !first.some((other) => other !== part && other.contains(part)));
        for (const part of outer) part.classList.add("lettered");
        layer.words = outer.flatMap(wordify);
        split(layer, 0);
      }
      void el.offsetWidth;
      el.classList.add("is-in");
      carry();
      if (layer.chars)
        move(layer, 1, ARRIVE, () => {
          layer.finish = null;
          // the last letters are still taking their colour: the words are made whole once they have it
          setTimeout(() => !leaving.has(layer) && !moving.has(layer) && unsplit(layer), 340);
        });
      if (layer.noise.length) restless();
      if (layer.wheel) roll(layer);
      return layer;
    }

    /**
     * Takes a layer off the stage letter by letter, as the cover is taken: what is left for
     * another section. Gives back how long it takes.
     */
    function scatter(layer) {
      const el = layer.el;
      if (leaving.has(layer)) return 0;
      leaving.add(layer);
      const gone = () => {
        leaving.delete(layer);
        layers.delete(layer);
        moving.delete(layer);
        el.remove();
      };
      layer.gone = gone;
      for (const item of layer.items || []) {
        clearTimeout(item.timer);
        unletter(item);
      }
      unroll(layer);
      el.classList.add("is-out");
      // (letters that were still coming are made whole first; what is not yet seen, or already gone, stays so)
      moving.delete(layer);
      unsplit(layer);
      // (of a page that is scrolled, only what is in the window, or near it)
      const within = (part) => {
        const box = part.getBoundingClientRect();
        return box.bottom > -NEAR && box.top < innerHeight + NEAR;
      };
      const flow = el.querySelector(".layer__flow") || el;
      layer.words = layer.paged ? [...flow.querySelectorAll(":scope > .part > *")].filter(within).flatMap(wordify) : wordify(flow);
      split(layer, 1);
      move(layer, -1, LEAVE, gone);
      layer.going = setTimeout(gone, SCATTER + 400);
      return SCATTER;
    }

    /** takes a layer off the stage: it fades, over `ms`, and is then gone (carried `by` pixels as it goes, where it is) */
    function leave(layer, ms, by = 0) {
      const el = layer.el;
      if (leaving.has(layer)) return;
      leaving.add(layer);
      for (const item of layer.items || []) clearTimeout(item.timer);
      unroll(layer);
      const gone = () => {
        leaving.delete(layer);
        layers.delete(layer);
        el.remove();
      };
      layer.gone = gone;
      const from = getComputedStyle(el).opacity;
      el.classList.add("is-out");
      if (el.animate) {
        // (from where it is: a finger may have carried it a little already)
        const lies = parseFloat((getComputedStyle(el).translate || "").split(" ")[1]) || 0;
        const away = by ? [{ opacity: from, translate: `0 ${lies}px` }, { opacity: 0, translate: `0 ${lies + by}px` }] : [{ opacity: from }, { opacity: 0 }];
        layer.fading = el.animate(away, { duration: ms, easing: "ease", fill: "forwards" });
        layer.going = setTimeout(gone, ms + 40);
      } else {
        el.style.opacity = "0";
        layer.going = setTimeout(gone, 0);
      }
    }

    /** has what is still going gone quickly: the reader has moved on */
    function hasten() {
      for (const layer of leaving) {
        if (layer.hastened) continue;
        layer.hastened = true;
        clearTimeout(layer.going);
        const from = getComputedStyle(layer.el).opacity;
        if (layer.fading) layer.fading.cancel();
        if (layer.el.animate) layer.fading = layer.el.animate([{ opacity: from }, { opacity: 0 }], { duration: QUICK, easing: "ease-out", fill: "forwards" });
        layer.going = setTimeout(layer.gone, QUICK + 40);
      }
    }

    /* ---- turning from the stop that is shown to the one the reader is at ---- */

    let shown = 0; // the stop that is shown, or being shown
    let want = 0; // the stop the reader is at
    let wantAt = 0; // and since when
    let live = cover; // the layer of the stop that is shown
    let head = null; // the running head over it,
    let headOf = null; // and the section it is the heading of
    /** the section whose heading is read over stop `i`, or null where none is: the cover, the opening, a title, an interlude, a page */
    const heading = (i) => (stops[i].headed ? stops[i].chapter : null);
    let turning = false;
    let wake = null; // called to stop waiting, when the reader has moved on
    let arriving = true; // until the page has settled where the browser put it, stops are placed, not turned to
    let timer = 0; // the wait for what is shown to be whole, and then to have been read
    let hurried = false; // whether the reader has asked to go on
    let prompt = false; // whether the reader asked for where they are going by name (the contents, an address): it is not made to wait
    /** whether going from stop `a` to stop `b` is going from one section to another (the cover's leaving and coming are its own) */
    const crossing = (a, b) => a !== 0 && b !== 0 && a !== b && stops[a].chapter !== stops[b].chapter;

    /** waits `ms`, or until the reader moves on: says whether it waited all of it */
    const rest = (ms) =>
      new Promise((done) => {
        const end = (whole) => {
          clearTimeout(waiting);
          if (wake === early) wake = null;
          done(whole);
        };
        const early = () => end(false);
        const waiting = setTimeout(() => end(true), ms);
        wake = early;
      });

    /** says whether the reader is to scroll: the arrow at the foot of the window is shown when they are */
    const ready = (is) => root.classList.toggle("is-ready", Boolean(is));

    /** sets the running head for stop `to`: the one that was there goes (over `out`) where it is not the same */
    function behead(to, out) {
      const chapter = heading(to);
      if (head && chapter !== headOf) {
        leave(head, out);
        head = null;
      }
      return chapter;
    }

    async function turn() {
      turning = true;
      clearTimeout(timer);
      ready(false);
      try {
        do {
          const from = shown;
          const asked = want;
          const asap = prompt;
          prompt = false;
          // The reader has asked to go on, and is not kept waiting: what is left goes quickly, and what comes begins
          // to come as soon as it has gone (quicker still for a reader who is only passing through, is going back to
          // the cover, or asked for where they are going by name). The cover itself is taken apart, and the night
          // falls. And what is left for another section is taken apart too, letter by letter, as the cover is (of a
          // page read by scrolling, what is in the window), and the window left empty a moment. What is left for a
          // place asked for by name is carried a little the way the page would have gone, as it fades.
          const passing = live && live !== cover && performance.now() - live.since < PASSING;
          const quick = asked === 0 || passing || asap;
          const apart = !still.matches && !quick && live && live !== cover && crossing(from, asked);
          const out = still.matches ? FADE : from === 0 ? DUSK : quick ? QUICK : apart ? SCATTER : STEP;
          if (live === cover) uncover();
          else if (live && apart) scatter(live);
          else if (live) leave(live, out, asap && !still.matches ? -Math.sign(asked - from) * GLIDE : 0);
          live = null;
          behead(asked, out);
          let whole = await rest(out);
          if (whole && apart) whole = await rest(BREATH);
          if (!whole) hasten();
          while (performance.now() - wantAt < QUIET) await pause(QUIET / 2);

          const to = want;
          // a scroll begins at the first thing it says, however it is come to: left and come back to, it is said again
          phase = 0;
          hurried = false;
          const chapter = behead(to, QUICK);
          if (chapter && !head) head = lay(headLayer(chapter));
          headOf = chapter;
          if (to === 0) {
            recover();
            live = cover;
          } else {
            // (come to from another section, it is put together letter by letter; asked for by name, it is simply there)
            const soon = asap || prompt;
            prompt = false;
            live = lay(bodyLayer(to), { lettered: crossing(from, to) && whole && !soon, prompt: soon, way: Math.sign(to - from) });
          }
          shown = to;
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

    /** waits for what is shown to be whole; then, where the scroll has more to say, for it to have been read, and says the next; and otherwise says that the reader is to scroll */
    function recite() {
      clearTimeout(timer);
      const stop = stops[shown];
      const layer = live;
      if (!layer || layer === cover) return ready(false);
      if (layer.paged) return look();
      ready(false);
      const more = staged(stop) && phase < stop.phases.length - 1;
      if (more && hurried) return void utter();
      // (what a scroll comes to rest on: the arrow is shown as soon as that is whole, whatever is still to come beside it)
      timer = setTimeout(
        () => {
          if (live !== layer) return;
          layer.el.classList.add("is-whole");
          if (more) timer = setTimeout(utter, linger(stop.phases[layer.phase]));
          else ready(true);
        },
        still.matches ? FADE : layer.there ? 0 : more ? layer.whole : Math.min(layer.whole, (layer.cue || layer.whole) - (layer.prompt ? IN - PROMPT : 0)),
      );
    }

    /** takes the phase that is shown away, and shows the next in its place (in the dialogue its answer, where it has one, for a reader going on) */
    async function utter() {
      const stop = stops[shown];
      if (!staged(stop) || want !== shown || phase >= stop.phases.length - 1) return;
      // (a turn that is under way says the next when it is done; a page not yet settled, or not looked at, is waited for)
      if (turning) return;
      if (arriving || document.hidden) {
        timer = setTimeout(utter, 300);
        return;
      }
      turning = true;
      clearTimeout(timer);
      try {
        // (asked to go on, what is there goes at once and the next comes; left to itself, it goes as it came and the window is empty a moment)
        const quick = hurried;
        const answered = stop.opening && stop.phases.at(-1)[0].matches(".retort");
        const next = quick && answered ? stop.phases.length - 1 : phase + 1;
        if (live) leave(live, quick ? QUICK : OUT);
        live = null;
        let whole = await rest(quick ? QUICK : OUT);
        if (whole && !quick) whole = await rest(GAP);
        if (!whole) hasten();
        if (want === shown) {
          phase = next;
          hurried = false;
          live = lay(bodyLayer(shown));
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

    /** whether what a layer says is still coming: it has not yet been long enough on the stage to be whole, and has not been made so */
    const coming = (layer) => !layer.there && performance.now() - layer.since < (layer.cue || layer.whole);

    /** has everything that is still coming in a layer there at once */
    function arrived(layer) {
      layer.there = true;
      unroll(layer, true);
      if (!layer.el.getAnimations) return;
      for (const one of layer.el.getAnimations({ subtree: true })) {
        if (!COMING.has(one.animationName) || one.playState === "finished") continue;
        try {
          one.finish();
        } catch {
          // (one that never ends cannot be finished, and is left as it is)
        }
      }
    }

    /**
     * Whether going on from here is going on within the scroll: while it still has something to
     * say, the reader who goes on is shown what it says next (in the dialogue its answer, where
     * it has one), and not the next scroll, so that nothing is missed. It is shown at once. But a
     * reader who goes on while a thing is still coming is shown that thing first, whole: it
     * is not passed over because they asked too soon, and going on again goes on from it.
     * Going on from the last thing a scroll says leaves it.
     */
    function conclude() {
      const stop = stops[want];
      if (!staged(stop) || (shown === want && phase >= stop.phases.length - 1)) return false;
      // (a scroll that is still being come to is come to at once, at its first thing)
      if (turning) {
        if (shown === want && !hurried) hurried = true;
        if (wake) wake();
        return true;
      }
      if (hurried) return true;
      if (live && live !== cover && !live.paged && shown === want && coming(live)) arrived(live);
      else hurried = true;
      recite();
      return true;
    }

    /** shows a stop at once: how the page is first set out, and what a failed turn falls back to */
    function put(i) {
      clearTimeout(timer);
      for (const layer of [...layers]) {
        clearTimeout(layer.going);
        for (const item of layer.items || []) clearTimeout(item.timer);
        unroll(layer);
        layer.el.remove();
      }
      layers.clear();
      leaving.clear();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      moving.clear();
      cover.finish = null;
      unsplit(cover);
      mark.classList.remove("is-above", "is-below", "is-set", "is-faint");
      mark.classList.toggle("is-gone", i !== 0);
      prompt = false;
      headOf = heading(i);
      head = headOf ? lay(headLayer(headOf)) : null;
      phase = 0;
      hurried = false;
      live = i === 0 ? cover : lay(bodyLayer(i));
      shown = i;
      recite();
    }

    /* ---- a page, as it is scrolled: what of it is seen, and what it then does ---- */

    let reading = null; // the section of a page that is at the middle of the window

    /** which part of the page at stop `i` is at the middle of the window */
    function partAt(i) {
      const heads = stops[i].heads;
      const y = into(i) + bodyBox.clientHeight / 2;
      let k = 0;
      while (k + 1 < heads.length && heads[k + 1] <= y) k++;
      return k;
    }

    /**
     * Puts the title a section of a page opens on together letter by letter, as what a section
     * begins on is wherever it is come to from another: when it is scrolled to. (For a reader
     * who has asked for stillness it fades in, as the rest of the page does.)
     */
    function letter(item) {
      unletter(item);
      const el = item.title;
      el.classList.toggle("lettered", !still.matches);
      if (still.matches) return;
      const set = (item.letters = { el, words: wordify(el), pieces: null, chars: null, way: 0, since: 0, finish: null });
      split(set, 0);
      move(set, 1, ARRIVE, () => {
        set.finish = null;
        // the last letters are still taking their colour: the words are made whole once they have it
        setTimeout(() => item.letters === set && unletter(item), 340);
      });
    }

    /** and makes its words whole again, wherever their letters had got to */
    function unletter(item) {
      const set = item.letters;
      if (!set) return;
      item.letters = null;
      moving.delete(set);
      unsplit(set);
    }

    /** begins what a part of a page does when it is scrolled to */
    function start(item) {
      item.on = true;
      item.done = false;
      item.waiting = false;
      item.el.classList.add("is-seen");
      if (item.title) letter(item);
      clearTimeout(item.timer);
      const end = () => {
        item.done = true;
        look();
      };
      item.timer = setTimeout(end, still.matches ? 0 : item.length);
    }

    /** and puts it back as it was before, once it has been scrolled out of the window: come back to, it begins again */
    function reset(item) {
      item.on = false;
      item.done = false;
      item.waiting = false;
      clearTimeout(item.timer);
      item.el.classList.remove("is-seen");
      if (item.title) unletter(item);
    }

    /**
     * Looks at the page that is read as one: begins whatever has been scrolled to, puts back what
     * has been scrolled away from, and says which of its sections is at the middle of the window
     * (an interlude is on a darker ground, and the address names the section). The arrow is shown
     * while nothing in the window is still to come, and there is more below. Things come in the
     * order they are written: one that is in the window with the one before it waits for that.
     */
    function look() {
      const layer = live;
      if (!layer || !layer.paged || shown !== want) return;
      const tall = innerHeight;
      let busy = false;
      for (const item of layer.items) {
        const box = item.el.getBoundingClientRect();
        // (a part with a window to itself is seen when what it says is well within the window)
        const said = item.screen && item.el.firstElementChild ? item.el.firstElementChild.getBoundingClientRect() : null;
        const middle = said ? (said.top + said.bottom) / 2 : 0;
        item.middle = (box.top + box.bottom) / 2;
        item.foot = box.bottom;
        // (and things said in one place, in a run, when the place is: they are not begun while it is still at the foot of the window)
        const seen = said
          ? middle > tall * 0.14 && middle < tall * 0.72
          : item.timed
            ? item.middle > tall * 0.1 && item.middle < tall * 0.8
            : box.top < tall * 0.86 && box.bottom > tall * 0.08;
        const gone = box.bottom < -20 || box.top > tall + 20;
        // (it waits for the one before it in its section, where that is in the window and still has something to say:
        // unless the reader has scrolled on, and that one is all but out of the top of the window)
        const first = item.after;
        const waits = Boolean(first) && (first.waiting || (first.on && !first.done)) && first.foot > tall * PATIENT;
        item.waiting = !item.on && seen && waits;
        if (!item.on && seen && !waits) start(item);
        else if (item.on && gone) reset(item);
        if (item.waiting || (item.on && !item.done && item.timed)) busy = true;
      }
      const part = layer.parts[partAt(layer.index)];
      root.classList.toggle("is-interlude", Boolean(part && part.interlude));
      if (part && part.chapter !== reading) {
        reading = part.chapter;
        reflect();
      }
      ready(!busy);
    }

    /** what follows the reader at once, without waiting for what is shown: the colours, the contents, the address */
    let address = null;
    function reflect() {
      const stop = stops[want];
      // the first page is by day, and so is the page's foot; everything between them is read by night
      const night = want > 0 && !stop.foot;
      root.classList.toggle("is-reading", night);
      root.classList.toggle("is-opening", Boolean(stop.opening));
      // no heading is read over the opening, a title, an interlude or a page
      root.classList.toggle("is-bare", want > 0 && !stop.headed);
      root.classList.toggle("is-paged", Boolean(stop.paged));
      // an interlude is on a darker ground (in a page, the part of it that is one: `look` says)
      if (!stop.paged) {
        root.classList.toggle("is-interlude", night && isInterlude(stop.chapter));
        reading = null;
      }
      if (theme) theme.content = night ? NIGHT : PAPER;
      const chapter = stop.paged ? reading || stop.chapter : stop.chapter;
      // (by day the reader is at the first page, or at what is presented under it)
      const under = want === 0 && act === 2;
      marks.forEach((item, i) => {
        if (!item) return;
        const here = i === want && !(under && i === 0);
        item.classList.toggle("is-past", i <= want);
        item.classList.toggle("is-here", here);
        item.classList.toggle("is-current", Boolean(stop.chapter) && stops[i].chapter === stop.chapter);
        if (here) item.firstChild.setAttribute("aria-current", "step");
        else item.firstChild.removeAttribute("aria-current");
      });
      if (presentedMark) {
        presentedMark.classList.toggle("is-past", want > 0 || under);
        presentedMark.classList.toggle("is-here", under);
        if (under) presentedMark.firstChild.setAttribute("aria-current", "step");
        else presentedMark.firstChild.removeAttribute("aria-current");
      }
      // the address names the section (or the opening, or what is presented), so that it can be sent to someone and opens there
      const named = chapter || (stop.opening && stop.el) || (under && prelude.id && prelude);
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
      ready(false);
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
      room = bodyBox.clientHeight - Math.max(0, stage.clientHeight - (least.offsetHeight || stage.clientHeight));
      // (a part of a page that has a window's height to itself is as tall as this)
      stage.style.setProperty("--room", `${room}px`);
      // What is read is centred a little above the middle of the window (`CENTRE`): a page keeps as much room under
      // it as puts the middle of the rest there. (A page with more to say than that leaves room for has the room
      // under it, as far as the arrow: it is measured with no more kept than that, as a trial is.)
      const probe = make("div", "layer layer--page is-trial");
      bodyBox.append(probe);
      const above = parseFloat(getComputedStyle(probe).paddingTop) || 0;
      foot = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
      probe.remove();
      const whole = least.offsetHeight || innerHeight;
      const headed = bodyBox.getBoundingClientRect().top - stage.getBoundingClientRect().top;
      under = Math.max(foot, Math.round(room - 2 * (CENTRE * whole - headed) + above));
      stage.style.setProperty("--pad-rest", `${under}px`);
      const more = (i, opened, nth = 0) => {
        const trial = bodyLayer(i, opened, nth).el;
        trial.classList.add("is-trial");
        bodyBox.append(trial);
        const by = Math.ceil(trial.offsetHeight - room);
        // (how far down a page each of its sections begins: the address of one leads there, and the page knows which is read)
        if (stops[i].paged) stops[i].heads = [...trial.querySelectorAll(".part")].map((part) => part.offsetTop);
        trial.remove();
        return by > SLACK ? by : 0;
      };
      for (let i = 1; i <= last; i++) {
        // (a scroll said a phase at a time is as tall as the tallest of them)
        const phases = staged(stops[i]) ? stops[i].phases.length : 1;
        const most = () => Math.max(...Array.from({ length: phases }, (_, nth) => more(i, false, nth)));
        // a scroll of a section is set as large as lets all of it be in the window
        fit[i] = 1;
        if (stops[i].chapter && !stops[i].paged) for (const size of FIT) if (((fit[i] = size), !most())) break;
        overShut[i] = most();
        overOpen[i] = stops[i].held.length ? more(i, true) : overShut[i];
        over[i] = revealed[i] ? overOpen[i] : overShut[i];
        stops[i].el.style.setProperty("--over", `${over[i]}px`);
      }
      // (the day is read where it lies: it is as much taller than the window as it is)
      over[0] = overShut[0] = overOpen[0] = Math.max(0, Math.ceil(top.offsetHeight - (most.offsetHeight || innerHeight)));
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
      for (const layer of layers) if (!leaving.has(layer)) (align(layer), settle(layer));
      const to = tops[i] + Math.round(part * over[i]);
      if (Math.abs(scrollY - to) > 1) scrollTo({ top: to, left: 0, behavior: "instant" });
      scrolled();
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
      reach = into(want);
      // (by day: a page that has been scrolled has been pressed for, however it came to be scrolled)
      if (want === 0 && scrollY > 2 && act < 2) perform(2);
      // (and whether the reader is in the day's writing, where the arrow would lie over it: it is there at the first page
      // until the writing is, and again at the page's foot)
      root.classList.toggle("is-held", want === 0 && act < 2);
      root.classList.toggle("is-down", want === 0 && scrollY > innerHeight * 0.3);
      root.classList.toggle("is-under", want === 0 && act === 2 && runsOn(1));
      // (a page read where it lies is scrolled freely: the scrolling is not held at its head while it is read)
      root.classList.toggle("is-free", want === 0 || Boolean(stops[want].paged));
      repose();
      stage.classList.toggle("is-open", revealed[want]);
      if (live) place(live);
      // nothing is below the foot of the last page
      root.classList.toggle("is-last", want === last && !runsOn(1));
      look();
    };
    /*
     * Where the scrolling comes to rest. The browser holds it at a stop; but a page read where it lies is scrolled
     * freely (a phone's browser may not let a page taller than the window be read at all, when it must stop at its
     * head), and may then be left between its foot and the next stop, or short of the stop it was thrown toward. Once
     * the scrolling has been still for a moment, and no finger is on the glass, it is brought to the nearer of the two.
     */
    let resting = 0;
    let rested = 0; // where the scrolling last lay at rest in a stop
    let fingers = 0;
    const repose = () => {
      clearTimeout(resting);
      resting = setTimeout(() => {
        if (fingers || arriving) return;
        const y = scrollY;
        for (let i = 0; i <= last; i++) {
          if (y < tops[i] - 2) break;
          if (y <= ends[i] + 2) return void (rested = y);
          const next = i < last ? tops[i + 1] : Infinity;
          if (y >= next - 2) continue;
          // (the way it was going, from the page's foot or from the stop under it: a short pull is enough to turn the page.
          // From the middle of the page, thrown past its foot: whichever is nearer)
          const far = innerHeight * 0.12;
          const on = Math.abs(rested - ends[i]) <= 2 ? y - ends[i] > far : rested >= next - 2 ? next - y < far : y - ends[i] > next - y;
          scrollTo({ top: on ? next : ends[i], left: 0, behavior: still.matches ? "instant" : "smooth" });
          return;
        }
      }, 180);
    };
    const scrolled = () => {
      if (asked) return;
      asked = true;
      requestAnimationFrame(follow);
    };

    /** goes to a stop: the page is scrolled to where it begins (or, coming back up to it, to its foot), and the rest follows from the scrolling */
    function go(i, foot = false, smooth = false) {
      i = between(0, i, last);
      scrollTo({ top: foot ? ends[i] : tops[i], left: 0, behavior: smooth && !still.matches ? "smooth" : "instant" });
      scrolled();
    }

    /**
     * Goes to the section the address names, unless the scrolling is in it already: to its first
     * scroll, or, where it is a section of a page, to where it begins in that page (which is no
     * stop of its own, so the browser cannot find it).
     */
    function named() {
      const chapter = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
      if (!chapter) return;
      // (what is presented is on the first page: its address leads to the face of it that shows it)
      if (chapter === prelude) {
        // (the browser goes to where it begins down the page, which is in the middle of the first page)
        if (!(want === 0 && act === 2) || Math.abs(prelude.getBoundingClientRect().top) < 4) present();
        return;
      }
      const i = stops.findIndex((stop) => (stop.paged ? stop.parts.includes(chapter) : stop.chapter === chapter || stop.el === chapter));
      if (i < 0) return;
      const stop = stops[i];
      const here = stops[Math.round(where())];
      if (!stop.paged) {
        if (here.chapter !== chapter && here.el !== chapter) {
          prompt = i !== want;
          go(i);
        }
        return;
      }
      const nth = stop.parts.indexOf(chapter);
      if (here === stop && partAt(i) === nth) return;
      prompt = i !== want;
      scrollTo({ top: tops[i] + (nth ? between(0, (stop.heads[nth] ?? 0) - 24, over[i]) : 0), left: 0, behavior: "instant" });
      scrolled();
    }

    /** goes to what is presented: the first page with the figure on it, and the writing begun over her */
    function present() {
      prompt = want !== 0;
      perform(2);
      go(0);
    }

    /** goes a scroll on, or a scroll back: back to the foot of it, which is where it was left */
    const step = (way) => {
      // (the first page has three faces, and is pressed from one to the next)
      if (held(way)) return perform(act + way);
      // (going on while a scroll still has something to say goes on to that)
      if (way > 0 && conclude()) return;
      // (there is nothing above the first page, and nothing under the foot of the last; between the day's page and
      // the night the page is seen to scroll, as that page does)
      if (want + way >= 0 && want + way <= last) go(want + way, way < 0, want === 0 || want + way === 0);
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

    /** moves a long page on (or back) by most of a window: what the arrow at the foot of the window does, and the arrow keys */
    const leaf = (way) => {
      const to = scrollY + way * bodyBox.clientHeight * LEAF;
      scrollTo({ top: between(tops[want], to, ends[want]), left: 0, behavior: still.matches ? "instant" : "smooth" });
    };

    // the arrow at the foot of the window leads on: down a long page while there is more of it, and then to the next scroll
    if (arrow)
      arrow.addEventListener("click", (event) => {
        event.preventDefault();
        if (!held(1) && runsOn(1)) leaf(1);
        else step(1);
      });

    // the first page is pressed anywhere: a click on it, or a finger drawn up the glass, goes to its next face
    top.addEventListener("click", (event) => {
      if (!held(1) || (event.target instanceof Element && event.target.closest("a, button"))) return;
      step(1);
    });
    let touchedAt = null;
    addEventListener(
      "touchstart",
      (event) => {
        fingers = event.touches.length;
        touchedAt = fingers === 1 && held(1) ? event.touches[0].clientY : null;
      },
      { passive: true },
    );
    addEventListener(
      "touchmove",
      (event) => {
        // (the page is not scrolled until it has been pressed for what is under it)
        if (touchedAt !== null && event.touches.length === 1 && event.cancelable) event.preventDefault();
      },
      { passive: false },
    );
    const lifted = (event) => {
      fingers = event.touches.length;
      const from = touchedAt;
      touchedAt = null;
      if (!fingers) repose();
      if (from === null || event.type === "touchcancel" || !event.changedTouches.length) return;
      if (from - event.changedTouches[0].clientY > 28 && held(1)) step(1);
    };
    addEventListener("touchend", lifted, { passive: true });
    addEventListener("touchcancel", lifted, { passive: true });

    // what is presented is on the first page: its mark in the contents leads to the page's last face
    if (presentedMark)
      presentedMark.addEventListener("click", (event) => {
        event.preventDefault();
        present();
      });

    toc.addEventListener("click", (event) => {
      const link = event.target.closest("a[data-stop]");
      if (!link) return;
      event.preventDefault();
      // (asked for by name: it comes at once)
      prompt = Number(link.dataset.stop) !== want;
      // (and the first page, asked for, is as it is first come to)
      if (Number(link.dataset.stop) === 0) perform(0);
      go(Number(link.dataset.stop));
    });

    /*
     * The wheel. A finger on glass is left to the browser, which carries the page to the next scroll
     * and stops it there. A wheel it does not: one notch moves the page a little and it settles back
     * where it was. So the wheel is read here, and each push of it goes one scroll. Within a page
     * that runs on below the window (what is read as a page, or a scroll pressed open) it is the
     * browser's again, and scrolls that page; it is read here once the page's foot (or, going up,
     * its head) has been reached.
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
    let lull = false;
    addEventListener(
      "wheel",
      (event) => {
        // with ctrl it is a pinch, which is the browser's; sideways is nobody's
        if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
        const now = event.timeStamp;
        const by = event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1);
        const push = Math.abs(by);
        // (the push that pressed the first page for its writing is still coasting: it does not go on to scroll it)
        if (lull && by > 0 && want === 0 && scrollY < 2) {
          if (now - wheelAt > REST || push > Math.max(lastPush * 1.5, lastPush + 12)) lull = false;
          else {
            event.preventDefault();
            wheelAt = now;
            lastPush = push;
            return;
          }
        }
        if (by && !held(Math.sign(by)) && runsOn(Math.sign(by))) {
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
        lull = held(Math.sign(turned));
        step(Math.sign(turned));
        turned = 0;
        deafUntil = now + DEAF;
        coasting = true;
      },
      { passive: false },
    );

    // the keys that scroll a page go a scroll at a time, as the wheel does, and scroll a long page as they always do
    // (but the arrows, which everywhere else go a scroll on, move what is read as a page by most of a window, and
    // not by a line or two: the reader who has come this far by them is not made to press a dozen times)
    addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      const way = key === "ArrowDown" || key === "PageDown" || (key === " " && !event.shiftKey) ? 1 : key === "ArrowUp" || key === "PageUp" || (key === " " && event.shiftKey) ? -1 : 0;
      if (way) {
        if (!held(way) && runsOn(way)) {
          if (!(stops[want].paged || want === 0) || !/^Arrow/.test(key)) return;
          event.preventDefault();
          leaf(way);
          return;
        }
        event.preventDefault();
        step(way);
      } else if (key === "Home" || key === "End") {
        event.preventDefault();
        prompt = (key === "Home" ? 0 : last) !== want;
        if (key === "Home") perform(0);
        go(key === "Home" ? 0 : last);
      } else if (key === "Enter" && stops[want].held.length && !(event.target instanceof Element && event.target.closest("a, button, input, select, textarea"))) {
        // what a scroll holds back is pressed open, and shut, from the keyboard too
        event.preventDefault();
        unfold(want);
      }
    });

    /* ---- setting out ---- */

    // the cover's ciphers are Cyrillic, which the page has not needed until now: fetched before the first turn wants them
    if (document.fonts && document.fonts.load) {
      document.fonts.load('500 1em "Cormorant Garamond"', "Жя").catch(() => {});
      document.fonts.load('italic 500 1em "Cormorant Garamond"', "a").catch(() => {});
    }

    // The browser may yet move the page: to where it was before a reload, or to the section the address
    // names. Until it has, the stop is simply placed, in its colours.
    root.classList.add("is-arriving");
    measure();
    at = where();
    want = Math.round(at);
    reflect();
    put(want);
    const settled = () => {
      if (!arriving) return;
      measure();
      // (a page that opens scrolled has been pressed for already)
      if (scrollY > 2) perform(2);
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
      root.classList.remove("js", "is-reading", "is-opening", "is-bare", "is-interlude", "is-paged", "is-last", "is-ready", "is-arriving", "is-under", "is-down", "is-held", "is-free", "is-act-1", "is-act-2");
      for (const added of document.querySelectorAll(".step--first, .stage, .toc, .sky")) added.remove();
      for (const chapter of document.querySelectorAll(".chapter--paged")) chapter.classList.remove("chapter--paged", "chapter--paged-first");
      console.error(error);
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
