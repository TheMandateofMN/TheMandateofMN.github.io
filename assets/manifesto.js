/*
 * The landing page's one script: it stages the manifesto.
 *
 * index.html holds the manifesto as plain text: under the cover what it opens on (.opening: a
 * line, and a quotation over it where there is one), and then its sections (.chapter), each made of what it says
 * (.step): a paragraph, a few lines, a quotation, one of the three tenets, the entries of a
 * dictionary, and so on; styles.css sets each kind as what it is. A section is written in parts,
 * with a separation (hr.step--break) between one part and the next. Left alone, the page is the
 * cover with that text under it, read by scrolling. This script keeps the page scrolling, but
 * hides the text where it lies and letters what the scrolling has reached onto a stage in front
 * of the cover instead, a scroll at a time: first the opening, and then each part of each
 * section, its section's heading at the top and under it all the part says, as one page. A scroll
 * takes a window's height of scrolling to come to. A page that is taller than the window takes as
 * much more as it is taller, and is moved up under its heading by that scrolling, as any page is.
 * A scroll is not shown whole at first: the first thing in it that is said a line at a time is
 * its headline, and is what is seen, with a small arrow under it. The rest of what the scroll
 * says opens out under the headline as the reader scrolls on: a scroll that holds something
 * back is a little longer than the window, and the first of that scrolling is what opens it;
 * scrolled back to its head, it shuts. (The arrow, the headline and Enter do the same.) Nothing
 * is drawn about what opens. A scroll with no headline shows all it says, unless the page has
 * a fold in it (hr.step--fold), and then what follows the fold is what is held back.
 * So everything that scrolls a page still works (a wheel, a finger, the keyboard, a link to a
 * section), and the text is still in the page for whatever reads it aloud or searches it.
 *
 * Going from one scroll to the next, what was there is taken apart letter by letter: each turns
 * to a cipher, falls and goes out, column by column as rain does. What comes next is already
 * underneath, small and out of focus, and is put together the same way as it rises into place.
 * (Only what is in the window is taken apart or put together: the rest of a long page is simply
 * there when it is scrolled to.)
 *
 * Which section is being read is also said apart from its heading, for the eye alone: its numeral
 * (a roman one, as in the heading) very large and in outline at the edge of the window, and beside the heading a small seal in
 * vermilion that numbers it as a chapter is numbered in Japanese (第二章). When the reader comes
 * into another section the numeral is seen to change, and a line of light passes down the window
 * once. What a scroll holds back arrives a statement at a time as it opens.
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
  /* how much scrolling a scroll that holds something back is given to open in, as a part of the window's height */
  const LEAD = 0.14;
  /* and how much of that must be scrolled before it opens */
  const AJAR = 0.3;
  /* how many letters a paragraph a scroll holds back may run to before it is said a sentence at a time */
  const LONG = 260;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const make = (tag, name) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    return el;
  };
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
    // so), with what is shown while the scrolling is there: { el, chapter, said, first, opening }.
    // They are all written into the page rather than added here: a browser that had already settled
    // on a section would follow it down when something was put in above it.
    const top = document.querySelector(".step--cover");
    if (!top) throw new Error("the page has no stop for its cover");
    const stops = [{ el: top, chapter: null, said: [] }];
    // what the manifesto opens on is its own stop, where it says anything
    if (opening && opening.children.length) stops.push({ el: opening, chapter: null, said: [...opening.children], opening: true });
    // A section's first part is shown at its heading's stop, and each part after it at the separation
    // it begins with. A separation with nothing before it in its section, or nothing after it,
    // separates nothing, and is no stop (nor does styles.css make it one).
    for (const chapter of track.querySelectorAll(":scope > .chapter")) {
      const head = chapter.querySelector(":scope > .chapter__head");
      if (!head) throw new Error("a section has no heading");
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

    // What of each scroll is seen at first, and what it holds back: { headline, shown, held }. The
    // headline is the first thing a section's scroll says a line at a time, and with one, all
    // else is held. Without one, what follows a fold is held, if there is a fold with something
    // over it. Whether what is held is open is a matter of where the scrolling is (`opened`, below).
    for (const stop of stops) {
      const fold = stop.said.findIndex((said) => said.classList.contains("step--fold"));
      const said = stop.said.filter((each) => !each.classList.contains("step--fold"));
      stop.headline = (stop.chapter && said.find((each) => each.classList.contains("step--lines"))) || null;
      stop.held = said.filter((each) => (stop.headline ? each !== stop.headline : fold > 0 && stop.said.indexOf(each) > fold));
      stop.shown = said.filter((each) => !stop.held.includes(each));
    }

    /* ---- the stage, in front of the cover ---- */

    const stage = make("div", "stage");
    // the text itself is in the page, where it is read aloud from; this is its picture
    stage.setAttribute("aria-hidden", "true");
    const headBox = make("div", "stage__head");
    const bodyBox = make("div", "stage__body");
    const column = make("div", "stage__column");
    column.append(headBox, bodyBox);
    // which section it is, for the eye: its numeral in outline, its seal beside the heading, and the line that passes when it changes
    const ghost = make("div", "stage__ghost");
    const seal = make("span", "stage__seal");
    seal.lang = "ja";
    const scan = make("div", "stage__scan");
    headBox.append(seal);
    stage.append(ghost, column, scan);

    /** a number as it is written in Japanese: 二, 十二, 二十三 (as far as ninety-nine, which is further than the sections go) */
    const KANJI = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
    const kanji = (n) => (n < 10 ? KANJI[n] : `${n >= 20 ? KANJI[Math.floor(n / 10)] : ""}十${KANJI[n % 10]}`);
    const chapters = [...track.querySelectorAll(":scope > .chapter")];
    /** a number in roman numerals, as the sections' are written (IV, XII), and one read back from them (0 where they are none) */
    const ROMAN = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    const roman = (n) => {
      let said = "";
      for (const [worth, sign] of ROMAN) for (; n >= worth; n -= worth) said += sign;
      return said;
    };
    const fromRoman = (said) => {
      let n = 0;
      for (let at = 0; at < said.length; ) {
        const found = ROMAN.find(([, sign]) => said.startsWith(sign, at));
        if (!found) return 0;
        n += found[0];
        at += found[1].length;
      }
      return roman(n) === said ? n : 0;
    };
    /** the number a section goes by: the one written in its heading (in roman numerals, or in figures), or else its place among the sections */
    const numberOf = (chapter) => {
      const written = (chapter.querySelector(".chapter__number")?.textContent || "").trim().replace(/\.$/, "");
      return fromRoman(written.toUpperCase()) || parseInt(written, 10) || chapters.indexOf(chapter) + 1;
    };

    /** how wide the numeral is for its height, III being three times what I is: styles.css sets it no larger than the margin has room for */
    function span() {
      const size = parseFloat(getComputedStyle(ghost).fontSize);
      if (size && ghost.offsetWidth) ghost.style.setProperty("--span", (ghost.offsetWidth / size).toFixed(3));
    }

    /**
     * Says which section is read, or that none is: the numeral and the seal. `entered` is whether
     * the reader has just come into it from elsewhere, which is when it is seen to change.
     */
    function sign(chapter, entered) {
      const n = chapter ? numberOf(chapter) : 0;
      stage.classList.toggle("has-section", n > 0 && n < 100);
      stage.classList.remove("is-entering");
      if (!(n > 0 && n < 100)) return;
      ghost.textContent = roman(n);
      span();
      seal.textContent = `第${kanji(n)}章`;
      if (!entered || still.matches) return;
      // (looked at, so that what is seen to change begins again from its beginning)
      void stage.offsetWidth;
      stage.classList.add("is-entering");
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
      const { chapter, first } = stops[i];
      if (!chapter) {
        entry(i, "part", "", "", "Opening");
        continue;
      }
      const number = (chapter.querySelector(".chapter__number")?.textContent || "").trim().replace(/\.$/, "");
      const name = (chapter.querySelector(".chapter__name")?.textContent || "").trim();
      const spoken = name ? `${number}. ${name}` : `Section ${number}`;
      part = first ? 1 : part + 1;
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
      while (walker.nextNode()) texts.push(walker.currentNode);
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

    /** what is said at stop `i`, as a layer for the stage: one page, with what the scroll holds back under what it shows, open or not */
    function bodyLayer(i, open = opened(i)) {
      const stop = stops[i];
      const el = make("div", `layer peel layer--page${stop.opening ? " layer--opening" : ""}`);
      // (in a block of its own: the page is held in the middle of its room, and what it says is spaced as on the plain page)
      const flow = make("div", "layer__flow");
      const press = () => unfold(i);
      for (const said of stop.shown) {
        const copy = said.cloneNode(true);
        if (said === stop.headline) {
          copy.classList.add("headline");
          if (stop.held.length) {
            copy.classList.add("headline--opens");
            copy.addEventListener("click", press);
          }
        }
        flow.append(copy);
      }
      let box = null;
      if (stop.held.length) {
        // an arrow, and under it, unseen until the scroll is opened, the rest of what the scroll says
        box = make("div", "more");
        const toggle = make("div", "more__toggle");
        const panel = make("div", "more__panel");
        const inner = make("div", "more__inner");
        const text = make("div", "more__text");
        for (const said of stop.held) {
          const copy = said.cloneNode(true);
          // what is held is read as statements, and a paragraph of an essay's length is not one
          if (!/(?:^|\s)step--/.test(copy.className)) for (const p of copy.matches("p") ? [copy] : copy.querySelectorAll(":scope > p")) sentences(p);
          text.append(copy);
        }
        // each thing said there arrives in its turn as the scroll opens: a statement, a sentence of a long one, an entry, or whatever else is one thing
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
      for (const named of flow.querySelectorAll("[id]")) named.removeAttribute("id");
      el.append(flow);
      const layer = layerOf(el, i);
      layer.box = box;
      // a section that opens on a paragraph begins with a large capital: its first letter, made a word of its own
      const first = flow.firstElementChild;
      if (stop.first && stop.shown[0] === stop.said[0] && first && first.matches("p.step, div.step") && !/(?:^|\s)step--/.test(first.className)) versal(layer);
      return layer;
    }

    /**
     * Sets a long paragraph a sentence at a time: each sentence of it in a span of its own, which
     * styles.css stands apart from the next. The words are as they were, and so is whatever in
     * them is marked (a phrase picked out, a term): it goes with the sentence it is in.
     */
    function sentences(p) {
      if (p.textContent.replace(/\s+/g, " ").trim().length < LONG) return;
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

    /** opens scroll `i`, or shuts it, as the scrolling would: by going to where it is open, or back to its head */
    function unfold(i) {
      if (!lead[i]) return;
      scrollTo({ top: tops[i] + (opened(i) ? 0 : lead[i]), left: 0, behavior: "instant" });
      scrolled();
    }

    /** takes the first letter of a layer's first word out of it, to be set as a large capital */
    function versal(layer) {
      // (the first of what is said: a sign over the step is not a word of it)
      const first = layer.words.find((word) => !word.closest(".sign"));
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

    /* ---- where the scrolling is, and how far each stop's page runs on below the window ---- */

    let tops = []; // where each stop begins, down the page
    let ends = []; // and how far down the scrolling has taken its page to its foot
    const over = stops.map(() => 0); // how much more than a window's height of scrolling each stop is given:
    const lead = stops.map(() => 0); // this much for what it holds back to open in, and the rest as its open page is taller than its room
    // the window at its smallest, on a phone whose bars come and go: a page's foot must be in reach then too
    const least = make("div");
    least.style.cssText = "position:fixed;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
    document.body.append(least);

    /** how far into a stop the scrolling is, of what it is given beyond a window's height */
    const deep = (i) => between(0, scrollY - tops[i], over[i]);

    /** how far a stop's page has been moved up under its heading by the scrolling: not at all while it opens */
    const into = (i) => Math.max(0, deep(i) - lead[i]);

    /** whether what stop `i` holds back is open: once the scrolling has gone a little way into it */
    const opened = (i) => lead[i] > 0 && scrollY - tops[i] >= lead[i] * AJAR;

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
      const shut = layer.box && !layer.box.classList.contains("is-open") ? layer.box.lastElementChild : null;
      // first everything is measured, and only then is anything changed
      for (const w of layer.words) {
        const text = w.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) continue;
        // what a scroll holds back is not seen while it is shut, and is left whole
        if (shut && shut.contains(w)) continue;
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
        el.classList.add("is-faint");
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
      carry();
      return layer;
    }

    /** puts a laid layer together, letter by letter; `done` is called when it is whole */
    function materialise(layer, done) {
      const el = layer.el;
      const end = () => {
        moving.delete(layer);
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
    let turning = false;
    let wake = null; // called to stop waiting for a layer to be whole, when the reader has moved on
    let arriving = true; // until the page has settled where the browser put it, steps are placed, not turned to

    async function turn() {
      turning = true;
      try {
        do {
          const from = shown;
          if (live) dissolve(live);
          live = null;
          if (head && stops[want].chapter !== headOf) {
            dissolve(head);
            head = null;
            headOf = undefined;
          }
          await pause(still.matches ? FADE / 2 : OVERLAP);
          while (performance.now() - wantAt < QUIET) await pause(QUIET / 2);

          const to = want;
          const chapter = stops[to].chapter;
          if (headOf !== chapter) {
            // the heading may have been taken away for a section the reader then left again
            if (head) dissolve(head);
            headOf = chapter;
            head = chapter ? lay(headLayer(chapter)) : null;
            if (head) materialise(head);
            sign(chapter, true);
          }
          live = lay(to === 0 ? cover : bodyLayer(to), Math.sign(to - from));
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
      headOf = stops[i].chapter;
      sign(headOf, false);
      head = headOf ? headLayer(headOf) : null;
      if (head) {
        headBox.append(head.el);
        layers.add(head);
      }
      if (i === 0) live = cover;
      else {
        live = bodyLayer(i);
        bodyBox.append(live.el);
        layers.add(live);
        place(live);
      }
      shown = i;
      carry();
    }

    /** what follows the reader at once, without waiting for the letters: the colours, the contents, the address */
    let address = null;
    function reflect() {
      // the first page is by day; everything under it is read by night
      root.classList.toggle("is-reading", want > 0);
      root.classList.toggle("is-opening", Boolean(stops[want].opening));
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
     * Measures the page: how much taller than its room each stop's page is when it is open, which
     * with what it is given to open in is how much more than a window's height of scrolling the
     * stop is, and where each stop then begins.
     */
    function measure() {
      // the room as it is when the window is at its smallest
      const room = bodyBox.clientHeight - Math.max(0, stage.clientHeight - (least.offsetHeight || stage.clientHeight));
      const given = Math.round(innerHeight * LEAD);
      for (let i = 1; i <= last; i++) {
        const trial = bodyLayer(i, true).el;
        trial.classList.add("is-trial");
        bodyBox.append(trial);
        const more = Math.ceil(trial.offsetHeight - room);
        trial.remove();
        lead[i] = stops[i].held.length ? given : 0;
        over[i] = lead[i] + (more > SLACK ? more : 0);
        stops[i].el.style.setProperty("--over", `${over[i]}px`);
      }
      tops = stops.map(({ el }) => el.getBoundingClientRect().top + scrollY);
      ends = tops.map((from, i) => from + over[i]);
      pull = innerHeight * PULL;
    }

    /** measures again, as when the window has changed, and keeps the reader where they were in what they were reading */
    function remeasure() {
      const i = want;
      // (as far through its opening, or through its page, as they were when the scrolling was last followed: by now the
      // window may have changed, and the page with it)
      const was = Math.min(reach, over[i]);
      const opening = lead[i];
      const page = over[i] - lead[i];
      measure();
      const part = was <= opening ? (opening ? (was / opening) * lead[i] : 0) : lead[i] + (page ? ((was - opening) / page) * (over[i] - lead[i]) : 0);
      const to = tops[i] + Math.round(part);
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
      reach = deep(want);
      // what a scroll holds back is open or shut as the scrolling has it
      for (const layer of layers) if (layer.box) layer.box.classList.toggle("is-open", opened(layer.index));
      stage.classList.toggle("is-open", opened(want));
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

    /** goes a scroll on, or a scroll back: back to the foot of it, which is where it was left */
    const step = (way) => {
      // (there is nothing above the first page, and nothing under the foot of the last)
      if (want + way >= 0 && want + way <= last) go(want + way, way < 0);
    };

    /** whether going that way is, first, opening what the scroll holds back (1, down) or shutting it (-1, up, from the head of its open page) */
    const opens = (way) => {
      const from = scrollY - tops[want];
      return lead[want] > 0 && (way > 0 ? from >= -1 && from < lead[want] - 1 : from > 1 && from <= lead[want] + 1);
    };

    /** goes on that way as a wheel or a key does: opens the scroll, or shuts it, where that is what comes first, and otherwise goes a scroll */
    function advance(way) {
      if (!opens(way)) return step(way);
      scrollTo({ top: tops[want] + (way > 0 ? lead[want] : 0), left: 0, behavior: "instant" });
      scrolled();
    }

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

    // the arrow at the foot of the window leads on: it opens a scroll that holds something back, goes down a long page while there is more of it, and then to the next scroll
    if (arrow)
      arrow.addEventListener("click", (event) => {
        event.preventDefault();
        if (opens(1)) advance(1);
        else if (runsOn(1)) scrollTo({ top: Math.min(ends[want], scrollY + bodyBox.clientHeight * LEAF), left: 0, behavior: still.matches ? "instant" : "smooth" });
        else go(want + 1);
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
     * where it was. So the wheel is read here, and each push of it goes one scroll, or opens the
     * scroll it is at where that holds something back (and, going up, shuts it). Within a page
     * that runs on below the window it is the browser's again, and scrolls that page; it is read here
     * once the page's foot (or, going up, its head) has been reached.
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
        if (by && !opens(Math.sign(by)) && runsOn(Math.sign(by))) {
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
        advance(Math.sign(turned));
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
        if (!opens(way) && runsOn(way)) return;
        event.preventDefault();
        advance(way);
      } else if (key === "Home" || key === "End") {
        event.preventDefault();
        go(key === "Home" ? 0 : last);
      } else if (key === "Enter" && stops[want].held.length && !(event.target instanceof Element && event.target.closest("a, button, input, select, textarea"))) {
        // what a scroll holds back is opened and shut from the keyboard too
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
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => (span(), remeasure()));
  }

  const start = () => {
    try {
      begin();
    } catch (error) {
      // the plain page, then: all of it is there without this
      root.classList.remove("js", "is-reading", "is-opening", "is-last", "is-arriving");
      console.error(error);
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
