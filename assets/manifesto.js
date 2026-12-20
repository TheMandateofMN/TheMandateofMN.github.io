/*
 * The landing page's one script: it stages the manifesto.
 *
 * index.html holds the manifesto as plain text, in sections (.chapter) made of steps (.step):
 * a paragraph, a few lines, a quotation, one of the three tenets, the entries of a dictionary, and so on;
 * styles.css sets each kind as what it is. Left alone, the page is the cover
 * with that text under it, read by scrolling. This script keeps the page scrolling exactly so,
 * a window's height to each step, but hides the text where it lies and letters the step the
 * scrolling has reached onto a stage in front of the cover instead: the section's heading at
 * the top, and under it that one step. So everything that scrolls a page still works (a wheel,
 * a finger, the keyboard, a link to a section), and the text is still in the page for whatever
 * reads it aloud or searches it.
 *
 * Going from one step to the next, what was there is taken apart letter by letter: each turns
 * to a cipher, falls and goes out, column by column as rain does. What comes next is already
 * underneath, small and out of focus, and is put together the same way as it rises into place.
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
  /* how long the reader must have stayed on a step before it is lettered: steps flown past are not */
  const QUIET = 110;
  /* how long one step takes to fade into the next for a reader who has asked for stillness */
  const FADE = 360;
  /* how far a layer is carried by the scrolling, as a part of the window's height */
  const PULL = 0.06;
  /* how many letters long a passage may be and still be set as a line in the middle of the page, and as a larger one still */
  const BRIEF = 170;
  const LINE = 70;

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
    const mark = document.querySelector(".wordmark");
    const arrow = document.querySelector(".descend");
    const theme = document.querySelector('meta[name="theme-color"]');
    if (!track || !mark) throw new Error("the page is not the one this script stages");

    /* ---- the stops: the cover, then every step of the manifesto, each a window's height of scrolling ---- */

    // The cover's stop is written into the page rather than added here: a browser that had already
    // settled on the first paragraph would follow it down when something was put in above it.
    const top = track.querySelector(":scope > .step--cover");
    if (!top) throw new Error("the page has no step for its cover");
    const stops = [{ el: top, chapter: null }];
    for (const chapter of track.querySelectorAll(".chapter"))
      for (const el of chapter.querySelectorAll(":scope > .step")) stops.push({ el, chapter });
    const last = stops.length - 1;

    /* ---- the stage, in front of the cover ---- */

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
      const item = make("li", `toc__item${kind ? ` toc__item--${kind}` : ""}`);
      const link = make("a", "toc__link");
      const { el, chapter } = stops[i];
      link.href = i ? `#${el.id || chapter.id}` : "#";
      link.dataset.stop = i;
      // how tall it stands on the line, in ticks: styles.css makes a section's two and a bit, and a tenet's one and a half
      ticks += kind === "chapter" || kind === "home" ? 2.3 : kind === "tenet" ? 1.45 : 1;
      if (number) link.append(Object.assign(make("span", "toc__number"), { textContent: number }));
      if (name) link.append(Object.assign(make("span", "toc__name"), { textContent: name }));
      if (spoken) link.setAttribute("aria-label", spoken);
      item.append(link);
      list.append(item);
      marks[i] = item;
    };
    entry(0, "home", "G", "", "Gesserit");
    let part = 0;
    for (let i = 1; i <= last; i++) {
      const { el, chapter } = stops[i];
      const number = (chapter.querySelector(".chapter__number")?.textContent || "").trim().replace(/\.$/, "");
      const name = (chapter.querySelector(".chapter__name")?.textContent || "").trim();
      if (stops[i - 1].chapter !== chapter) {
        part = 1;
        entry(i, "chapter", number, name, name ? `${number}. ${name}` : `Section ${number}`);
      } else if (el.classList.contains("step--tenet")) {
        part += 1;
        const numeral = (el.querySelector(".tenet__number")?.textContent || "").trim().replace(/\.$/, "");
        const title = (el.querySelector(".tenet__name")?.textContent || "").trim();
        entry(i, "tenet", numeral, "", `${numeral}. ${title}`);
      } else {
        part += 1;
        entry(i, "", "", "", `Section ${number}, part ${part}`);
      }
    }
    toc.append(list);
    // however many steps the text is given, the line is as tall as the window has room for: a tick is that, shared out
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

    /** the step at stop `i`, as a layer for the stage */
    function bodyLayer(i) {
      const from = stops[i].el;
      // what kind of step it is, as the page says (step--quote, step--lexicon…); a paragraph that says nothing of itself is text
      const kind = (from.className.match(/(?:^|\s)step--([a-z]+)/) || [])[1] || "text";
      const el = make("div", `layer peel layer--${kind}`);
      // a short passage is not set as a paragraph but as a line in the middle of the page, larger the shorter it is;
      // and so is what the page says is to be read a line at a time, however long
      // (a sign over the step is not part of what it says)
      const said = from.cloneNode(true);
      for (const sign of said.querySelectorAll(".sign")) sign.remove();
      const length = said.textContent.trim().replace(/\s+/g, " ").length;
      const brief = kind === "lines" || (kind === "text" && length <= BRIEF);
      if (brief) el.classList.add("layer--brief");
      if (brief && length <= LINE) el.classList.add("layer--line");
      if (from.matches("p, dl")) {
        const copy = from.cloneNode(true);
        copy.removeAttribute("class");
        el.append(copy);
      } else for (const child of from.children) el.append(child.cloneNode(true));
      for (const named of el.querySelectorAll("[id]")) named.removeAttribute("id");
      const layer = layerOf(el, i);
      // the paragraph a section opens on begins with a large capital: its first letter, made a word of its own
      if (kind === "text" && !brief && stops[i - 1].chapter !== stops[i].chapter) versal(layer);
      return layer;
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

    /* the cover's wordmark is a layer too, the one at stop 0, but it is the page's own and is never thrown away */
    mark.classList.add("peel");
    const cover = { el: mark, index: 0, words: [...mark.querySelectorAll(".initial, .wordmark__rest")], pieces: null, chars: null, way: 0, since: 0, finish: null };
    for (const w of cover.words) w.classList.add("w");

    /** makes a step's text smaller until it fits under the heading, on a window too small for it as it is */
    function fit(layer) {
      const el = layer.el;
      const first = el.firstElementChild;
      const last = el.lastElementChild;
      if (!first) return;
      // from the top of its first line to the foot of its last, whatever room is kept above and below it
      const tall = () => last.offsetTop + last.offsetHeight - first.offsetTop;
      let scale = 1;
      el.style.setProperty("--fit", "1");
      while (scale > 0.6 && tall() > el.clientHeight + 1) {
        scale -= 0.04;
        el.style.setProperty("--fit", scale.toFixed(2));
      }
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
      // first everything is measured, and only then is anything changed
      for (const w of layer.words) {
        const text = w.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) continue;
        const box = w.getBoundingClientRect();
        if (!box.width) continue;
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
    let place = 0; // where the scrolling is, in stops and parts of a stop

    /** carries the layers a little way with the scrolling, so that the page is felt to move under the hand */
    function carry() {
      if (still.matches) return;
      for (const layer of layers)
        if (layer.index !== null) layer.el.style.translate = `0 ${(between(-1, layer.index - place, 1) * pull).toFixed(1)}px`;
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
        if (layer.index !== null) fit(layer);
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

    /* ---- turning from the step that is shown to the one the reader is at ---- */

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
        fit(live);
      }
      shown = i;
      carry();
    }

    /** what follows the reader at once, without waiting for the letters: the colours, the contents, the address */
    let address = null;
    function reflect() {
      root.classList.toggle("is-reading", want > 0);
      root.classList.toggle("is-last", want === last);
      if (theme) theme.content = want > 0 ? NIGHT : PAPER;
      const chapter = stops[want].chapter;
      marks.forEach((item, i) => {
        item.classList.toggle("is-past", i <= want);
        item.classList.toggle("is-here", i === want);
        item.classList.toggle("is-current", i > 0 && stops[i].chapter === chapter);
        if (i === want) item.firstChild.setAttribute("aria-current", "step");
        else item.firstChild.removeAttribute("aria-current");
      });
      // the address names the section, so that it can be sent to someone and opens there
      const next = want ? `#${stops[want].el.id || chapter.id}` : location.pathname + location.search;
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

    let tops = [];
    const measure = () => {
      tops = stops.map(({ el }) => el.getBoundingClientRect().top + scrollY);
      pull = innerHeight * PULL;
    };

    /** how far down the stops the scrolling is: 3.5 is half way between the third and the fourth */
    function where() {
      const y = scrollY;
      let i = 0;
      while (i < last && y >= tops[i + 1]) i++;
      if (i === last) return last;
      return i + Math.max(0, (y - tops[i]) / (tops[i + 1] - tops[i]));
    }

    let asked = false;
    const follow = () => {
      asked = false;
      place = where();
      carry();
      seek(Math.round(place));
    };
    const scrolled = () => {
      if (asked) return;
      asked = true;
      requestAnimationFrame(follow);
    };

    /** goes to a stop: the page is scrolled there, and the rest follows from the scrolling */
    function go(i) {
      i = between(0, i, last);
      scrollTo({ top: tops[i], left: 0, behavior: "instant" });
      scrolled();
    }

    addEventListener("scroll", scrolled, { passive: true });
    addEventListener("resize", () => {
      measure();
      if (live && live !== cover && !live.chars) fit(live);
      scrolled();
    });

    if (arrow)
      arrow.addEventListener("click", (event) => {
        event.preventDefault();
        go(want + 1);
      });

    toc.addEventListener("click", (event) => {
      const link = event.target.closest("a[data-stop]");
      if (!link) return;
      event.preventDefault();
      go(Number(link.dataset.stop));
    });

    /*
     * The wheel. A finger on glass is left to the browser, which carries the page to the next step and
     * stops it there. A wheel it does not: one notch moves the page a little and it settles back where
     * it was. So the wheel is read here, and each push of it goes one step.
     *
     * A push is not one event. A wheel turned quickly sends several, and a trackpad goes on sending
     * them for a second or more after the fingers have left it, each smaller than the last. After a
     * step, then, the wheel is not heard for a moment, and after that not until it has been quiet or
     * is plainly being pushed again, harder than it was coasting.
     */
    const NOTCH = 40; // how far the wheel must be turned, in pixels, to go a step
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
        event.preventDefault();
        const now = event.timeStamp;
        const by = event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? innerHeight : 1);
        const push = Math.abs(by);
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
        go(want + Math.sign(turned));
        turned = 0;
        deafUntil = now + DEAF;
        coasting = true;
      },
      { passive: false },
    );

    // the keys that scroll a page go a step at a time, as the wheel does
    addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key;
      let to;
      if (key === "ArrowDown" || key === "PageDown" || (key === " " && !event.shiftKey)) to = want + 1;
      else if (key === "ArrowUp" || key === "PageUp" || (key === " " && event.shiftKey)) to = want - 1;
      else if (key === "Home") to = 0;
      else if (key === "End") to = last;
      else return;
      event.preventDefault();
      go(to);
    });

    /* ---- setting out ---- */

    // the ciphers are Cyrillic, which the page has not needed until now: fetched before the first turn wants them
    if (document.fonts && document.fonts.load) {
      document.fonts.load('500 1em "Cormorant Garamond"', "Жя").catch(() => {});
      document.fonts.load('italic 500 1em "Cormorant Garamond"', "a").catch(() => {});
    }

    // The browser may yet move the page: to where it was before a reload, or to the section the address
    // names. Until it has, the step is simply placed, in its colours, with nothing seen to change.
    root.classList.add("is-arriving");
    measure();
    place = where();
    want = Math.round(place);
    reflect();
    put(want);
    const settled = () => {
      if (!arriving) return;
      measure();
      follow();
      if (live !== cover) fit(live);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          arriving = false;
          root.classList.remove("is-arriving");
        }),
      );
    };
    addEventListener("load", () => setTimeout(settled, 60), { once: true });
    setTimeout(settled, 1500);
    if (document.fonts && document.fonts.ready)
      document.fonts.ready.then(() => {
        measure();
        if (live && live !== cover && !live.chars) fit(live);
      });
  }

  const start = () => {
    try {
      begin();
    } catch (error) {
      // the plain page, then: all of it is there without this
      root.classList.remove("js", "is-reading", "is-last", "is-arriving");
      console.error(error);
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
