/*
 * A picture made of squares, which go on being rearranged: a few of them at a
 * time, far from one another, two changing places or one turning a quarter
 * round, slowly. It is for a picture whose address says it is a grid
 * ("#grid=8x7": eight squares across, seven down), as a painting cut up and
 * pieced together again is.
 *
 * The picture itself stays where it is, for its size and for what it is said
 * to show; the squares are laid over it, each showing its own part of the
 * same picture, and it is those that move. Nothing is fetched but the picture
 * that is there already, and nothing is kept: every visit begins from the
 * picture as it was sent. It rests while it is out of the window or the page
 * is out of sight, and is not done at all where stillness is asked for.
 */
(() => {
  "use strict";

  /* how many changes are begun together, at the fewest and at the most */
  const TOGETHER = [2, 3];
  /* how far apart, in squares, the ones that change together are kept */
  const APART = 2;
  /* how far, in squares, one goes to change places with another */
  const REACH = 3;
  /* how long the squares rest between one lot of changes and the next, as a part of the time a change takes */
  const REST = 0.35;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  if (still.matches) return;

  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));

  for (const figure of document.querySelectorAll(".prose figure.figure--grid[data-grid]")) {
    const picture = figure.querySelector("img");
    const [across, down] = figure.dataset.grid.split("x").map(Number);
    if (!picture || !(across >= 2 && down >= 2)) continue;
    // (a picture low on the page is fetched when it is come to; this one is wanted whole, now)
    picture.loading = "eager";
    const begin = () => lay(figure, picture, across, down);
    if (picture.complete && picture.naturalWidth > 0) begin();
    else picture.addEventListener("load", begin, { once: true });
  }

  function lay(figure, picture, across, down) {
    const sheet = document.createElement("div");
    sheet.className = "mosaic";
    sheet.setAttribute("aria-hidden", "true");
    // each square: the place it is in (`at`, counted along the rows), and how far round it has been turned
    const squares = [];
    for (let i = 0; i < across * down; i++) {
      const el = document.createElement("i");
      el.className = "mosaic__square";
      el.style.backgroundImage = `url("${picture.currentSrc || picture.src}")`;
      sheet.append(el);
      squares.push({ el, part: i, at: i, turned: 0, busy: false });
    }
    const place = (square) => {
      square.el.style.translate = `${(square.at % across) * 100}% ${Math.floor(square.at / across) * 100}%`;
      square.el.style.rotate = `${square.turned * 90}deg`;
    };

    /* the squares are whole dots of the screen wide, so that no line of the page shows between two of them */
    function fit() {
      const side = Math.floor(picture.offsetWidth / across);
      const tall = Math.floor(picture.offsetHeight / down);
      if (side < 4 || tall < 4) return false;
      Object.assign(sheet.style, {
        width: `${side * across}px`,
        height: `${tall * down}px`,
        left: `${picture.offsetLeft + Math.floor((picture.offsetWidth - side * across) / 2)}px`,
        top: `${picture.offsetTop + Math.floor((picture.offsetHeight - tall * down) / 2)}px`,
      });
      for (const square of squares) {
        Object.assign(square.el.style, {
          width: `${side}px`,
          height: `${tall}px`,
          backgroundSize: `${side * across}px ${tall * down}px`,
          backgroundPosition: `${-(square.part % across) * side}px ${-Math.floor(square.part / across) * tall}px`,
        });
      }
      return true;
    }
    if (!fit()) return;
    squares.forEach(place);
    figure.append(sheet);
    figure.classList.add("is-moved");
    if (typeof ResizeObserver === "function") new ResizeObserver(fit).observe(picture);
    else addEventListener("resize", fit);

    const pace = parseFloat(getComputedStyle(sheet).getPropertyValue("--mosaic-pace")) || 2600;
    const column = (at) => at % across;
    const row = (at) => Math.floor(at / across);
    const apart = (a, b) => Math.max(Math.abs(column(a) - column(b)), Math.abs(row(a) - row(b)));

    /** lifts a square, lets `change` be made to it, and sets it down again when that is done */
    function move(square, change) {
      square.busy = true;
      square.el.classList.add("is-lifted", "is-above");
      change();
      place(square);
      setTimeout(() => square.el.classList.remove("is-lifted"), pace / 2);
      setTimeout(() => {
        square.el.classList.remove("is-above");
        // (a square turned right round is as it began: its turns are counted from nought again, without its being seen to move)
        if (Math.abs(square.turned) >= 4) {
          square.turned %= 4;
          square.el.style.transition = "none";
          place(square);
          void square.el.offsetWidth;
          square.el.style.transition = "";
        }
        square.busy = false;
      }, pace + 60);
    }

    /** a few changes, begun together: each to squares that are far from the others' */
    function change() {
      const taken = [];
      const free = (square) => !square.busy && taken.every((at) => apart(at, square.at) >= APART);
      for (let n = between(...TOGETHER); n > 0; n--) {
        const open = squares.filter(free);
        if (open.length === 0) break;
        const one = pick(open);
        const near = open.filter((other) => other !== one && apart(other.at, one.at) <= REACH);
        if (near.length > 0 && Math.random() < 0.55) {
          // two change places
          const other = pick(near);
          taken.push(one.at, other.at);
          const [a, b] = [one.at, other.at];
          move(one, () => (one.at = b));
          move(other, () => (other.at = a));
        } else {
          // one turns a quarter round, either way
          taken.push(one.at);
          const way = Math.random() < 0.5 ? 1 : -1;
          move(one, () => (one.turned += way));
        }
      }
    }

    /* it goes on for as long as it is to be seen */
    let seen = true;
    let timer = 0;
    const turn = () => {
      timer = 0;
      if (!seen || document.hidden) return;
      change();
      timer = setTimeout(turn, pace * (1 + REST));
    };
    const wake = () => {
      if (!timer && seen && !document.hidden) timer = setTimeout(turn, pace * REST);
    };
    if (typeof IntersectionObserver === "function") {
      new IntersectionObserver(([entry]) => {
        seen = entry.isIntersecting;
        wake();
      }).observe(figure);
    }
    document.addEventListener("visibilitychange", wake);
    // the first changes come once the page has been looked at for a moment
    timer = setTimeout(turn, 1400);
  }
})();
