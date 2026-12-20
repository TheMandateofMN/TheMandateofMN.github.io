/*
 * A map that folds. It is for a picture whose address says it is the net of a solid
 * ("#fold=dymaxion": the world on Fuller's icosahedron, laid flat as his map is): the faces it
 * is made of are drawn over it, each showing its own part of the same picture, and it is those
 * that move. When the picture is come to, its faces gather from a little apart into the map.
 * Then, slowly and for as long as it is looked at: the map folds up along its edges into the
 * solid it was cut from, which turns once about and opens out flat again; and after a rest the
 * faces draw apart, and are pieced together again.
 *
 * And space that folds ("#fold=space"), which is drawn and not cut from the picture: a sheet of
 * points joined by lines, lying flat and seen from a little above. A way is traced along its
 * lines from one point to another far from it, the long way; then the far half of the sheet is
 * turned up and over, about a line that lies midway between the two, until the one point hangs
 * over the other with almost nothing between them; what was to travel crosses there; and the sheet is laid flat again, with the
 * traveller at the far end of the way it did not go. Then again, between another two.
 *
 * The picture itself stays where it is, for its size and for what it is said to show. Nothing
 * is fetched but the picture that is there already, and nothing is kept. It rests while it is
 * out of the window or the page is out of sight, and is not done at all where stillness is
 * asked for.
 */
(() => {
  "use strict";

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  if (still.matches) return;

  /*
   * The nets that are known, by the name a picture gives: the size the picture was drawn at, how long an edge of the
   * solid is (as a part of the picture's width), and its pieces. Each piece: its corners (`at`, as parts of the
   * picture's width and height), the piece it hangs from (`from`, by its place in this list: the first hangs from
   * none) and the two ends of the edge it turns about (`by`). A piece is listed after the one it hangs from.
   * This one is made, with its picture, by dymaxion.py, which is kept with the piece the picture heads.
   */
  const NETS = {
    dymaxion: {
      wide: 1800,
      high: 865,
      edge: 0.17899,
      pieces: [
        { at: [[0.45525, 0.33875], [0.54475, 0.66131], [0.63424, 0.33875]], from: -1, by: null },
        { at: [[0.45525, 0.33875], [0.36576, 0.66131], [0.54475, 0.66131]], from: 0, by: [[0.45525, 0.33875], [0.54475, 0.66131]] },
        { at: [[0.54475, 0.66131], [0.63424, 0.33875], [0.72374, 0.66131]], from: 0, by: [[0.54475, 0.66131], [0.63424, 0.33875]] },
        { at: [[0.45525, 0.33875], [0.27626, 0.33875], [0.36576, 0.66131]], from: 1, by: [[0.45525, 0.33875], [0.36576, 0.66131]] },
        { at: [[0.36576, 0.66131], [0.54475, 0.66131], [0.45525, 0.98388]], from: 1, by: [[0.36576, 0.66131], [0.54475, 0.66131]] },
        { at: [[0.54475, 0.66131], [0.63424, 0.98388], [0.72374, 0.66131]], from: 2, by: [[0.54475, 0.66131], [0.72374, 0.66131]] },
        { at: [[0.63424, 0.33875], [0.81323, 0.33875], [0.72374, 0.66131]], from: 2, by: [[0.63424, 0.33875], [0.72374, 0.66131]] },
        { at: [[0.45525, 0.33875], [0.36576, 0.01618], [0.27626, 0.33875]], from: 3, by: [[0.45525, 0.33875], [0.27626, 0.33875]] },
        { at: [[0.27626, 0.33875], [0.36576, 0.66131], [0.18677, 0.66131]], from: 3, by: [[0.27626, 0.33875], [0.36576, 0.66131]] },
        { at: [[0.36576, 0.66131], [0.36576, 0.87635], [0.45525, 0.98388]], from: 4, by: [[0.36576, 0.66131], [0.45525, 0.98388]] },
        { at: [[0.63424, 0.98388], [0.72374, 0.66131], [0.81323, 0.98388]], from: 5, by: [[0.63424, 0.98388], [0.72374, 0.66131]] },
        { at: [[0.72374, 0.01618], [0.63424, 0.33875], [0.81323, 0.33875]], from: 6, by: [[0.63424, 0.33875], [0.81323, 0.33875]] },
        { at: [[0.81323, 0.33875], [0.72374, 0.66131], [0.90273, 0.66131]], from: 6, by: [[0.81323, 0.33875], [0.72374, 0.66131]] },
        { at: [[0.45525, 0.33875], [0.36576, 0.01618], [0.54475, 0.01618]], from: 7, by: [[0.45525, 0.33875], [0.36576, 0.01618]] },
        { at: [[0.36576, 0.01618], [0.27626, 0.33875], [0.18677, 0.01618]], from: 7, by: [[0.36576, 0.01618], [0.27626, 0.33875]] },
        { at: [[0.27626, 0.33875], [0.09727, 0.33875], [0.18677, 0.66131]], from: 8, by: [[0.27626, 0.33875], [0.18677, 0.66131]] },
        { at: [[0.36576, 0.66131], [0.18677, 0.66131], [0.27626, 0.98388], [0.27626, 0.76883]], from: 8, by: [[0.36576, 0.66131], [0.18677, 0.66131]] },
        { at: [[0.81323, 0.33875], [0.99222, 0.33875], [0.90273, 0.66131]], from: 12, by: [[0.81323, 0.33875], [0.90273, 0.66131]] },
        { at: [[0.18677, 0.66131], [0.27626, 0.98388], [0.09727, 0.98388]], from: 16, by: [[0.18677, 0.66131], [0.27626, 0.98388]] },
        { at: [[0.90273, 0.01618], [0.81323, 0.33875], [0.99222, 0.33875]], from: 17, by: [[0.81323, 0.33875], [0.99222, 0.33875]] },
        { at: [[0.99222, 0.33875], [0.99222, 0.66131], [0.90273, 0.66131]], from: 17, by: [[0.99222, 0.33875], [0.90273, 0.66131]] },
        { at: [[0.00778, 0.66131], [0.18677, 0.66131], [0.14202, 0.82259]], from: 18, by: [[0.18677, 0.66131], [0.09727, 0.98388]] },
      ],
    },
  };

  /* how far a face of an icosahedron is turned from the one beside it, the solid being closed */
  const TURN = Math.PI - Math.acos(-Math.sqrt(5) / 3);
  /* how far behind a face the middle of the solid lies, an edge being one long */
  const DEPTH = (Math.sqrt(3) * (3 + Math.sqrt(5))) / 12;
  /* how much larger the solid is shown than the faces of the flat map are */
  const GROWN = 1.22;
  /* how far it is tipped toward whoever looks, closed, so that it is seen a little from above */
  const TIPPED = 0.3;
  /* what is done, in turn, and for how long (in thousandths of a second); after the first, they go round */
  const FIRST = { does: "gather", lasts: 3000 };
  const ROUND = [
    { does: "rest", lasts: 4200 },
    { does: "fold", lasts: 5400 },
    { does: "spin", lasts: 11000 },
    { does: "open", lasts: 5400 },
    { does: "rest", lasts: 3800 },
    { does: "part", lasts: 2800 },
    { does: "rest", lasts: 500, apart: true },
    { does: "gather", lasts: 3000 },
  ];
  /* how long, of the time the faces take to part or gather, the last of them waits before it begins (as a part of it) */
  const STAGGER = 0.38;

  /* ---- and for space that folds ---- */
  /* the sheet: how many points across and down, how far each strays from its place in the rows (as a part of the
     space between two), and how far the sheet reaches either way from its middle (across being one) */
  const ACROSS = 17;
  const DOWN = 10;
  const STRAY = 0.34;
  const REACH = 0.6;
  /* how tight the bend is: the two halves of a folded sheet stand twice this apart */
  const BEND = 0.085;
  /* from how far above the sheet it is seen (an angle), from how far off, and how far it swings to either side */
  const ABOVE = 0.56;
  const OFF = 4.4;
  const SWING = 0.3;
  /* the graphite the sheet is drawn in, the gold of the way, and the red chalk of what travels */
  const LEAD = "120 112 102";
  const GOLD = "170 126 24";
  const CHALK = "172 76 48";
  const TRAVEL = [
    { does: "trace", lasts: 3000 },
    { does: "rest", lasts: 900 },
    { does: "fold", lasts: 5600 },
    { does: "rest", lasts: 500 },
    { does: "cross", lasts: 1200 },
    { does: "rest", lasts: 800 },
    { does: "open", lasts: 5600 },
    { does: "rest", lasts: 1800 },
  ];

  /* ---- what moves a point in space: sixteen numbers, a column at a time ---- */
  const same = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const after = (a, b) => {
    // (what `b` does, and then what `a` does)
    const c = new Array(16);
    for (let col = 0; col < 4; col++)
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
        c[col * 4 + row] = sum;
      }
    return c;
  };
  const moved = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const grown = (s) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
  /** a turn about a line through the middle of things that points along (x, y, z), which is one long */
  const turned = (x, y, z, angle) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const t = 1 - c;
    return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1];
  };
  /** the same turn, about a line through the point (px, py, pz) */
  const turnedAbout = (px, py, pz, x, y, z, angle) => after(moved(px, py, pz), after(turned(x, y, z, angle), moved(-px, -py, -pz)));
  
  /* slowly begun and slowly ended */
  const eased = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10));

  for (const figure of document.querySelectorAll(".prose figure.figure--fold[data-fold]")) {
    const picture = figure.querySelector("img");
    const net = NETS[figure.dataset.fold];
    const space = figure.dataset.fold === "space";
    if (!picture || (!net && !space)) continue;
    // (a picture low on the page is fetched when it is come to; this one is wanted whole, now)
    picture.loading = "eager";
    const begin = () => (space ? laySpace(figure, picture) : lay(figure, picture, net));
    if (picture.complete && picture.naturalWidth > 0) begin();
    else picture.addEventListener("load", begin, { once: true });
  }

  function lay(figure, picture, net) {
    // (the faces are drawn, not set out as things of the page each cut to its shape and turned: browsers do not agree
    // about a cut thing that is turned in space, and some lose it)
    const sheet = document.createElement("canvas");
    sheet.className = "fold";
    sheet.setAttribute("aria-hidden", "true");
    const pen = sheet.getContext("2d");
    if (!pen) return;
    const pieces = net.pieces.map((said, index) => {
      // how it lies apart from the rest, when they are apart: which way it leans and turns, and how long it waits
      const chance = (n) => {
        const x = Math.sin((index + 1) * 12.9898 + n * 78.233) * 43758.5453;
        return x - Math.floor(x);
      };
      return { said, lean: chance(1) * Math.PI * 2, tilt: 0.25 + chance(2) * 0.45, twist: (chance(3) - 0.5) * 0.5, waits: chance(4) * STAGGER };
    });

    let wide = 0;
    let high = 0;
    let beside = 0; // how much of the page the sheet takes in on either side of the picture, and
    let above = 0; //  above and below it: room for the faces when they are apart
    let fine = 1; //   how many of the screen's points there are to one of the page's
    /* the pieces as they lie on the flat map at the size the picture now has: corners, middle, and the line each turns about */
    function fit() {
      wide = picture.offsetWidth;
      high = picture.offsetHeight;
      if (wide < 40 || high < 20) return false;
      // (no wider than the window has room for: the page is never made to be moved sideways)
      const box = picture.getBoundingClientRect();
      beside = Math.floor(Math.max(0, Math.min(wide * 0.14, box.left, document.documentElement.clientWidth - box.right)));
      above = Math.floor(high * 0.16);
      fine = Math.min(2, devicePixelRatio || 1);
      sheet.width = Math.round((wide + 2 * beside) * fine);
      sheet.height = Math.round((high + 2 * above) * fine);
      Object.assign(sheet.style, { width: `${wide + 2 * beside}px`, height: `${high + 2 * above}px`, left: `${picture.offsetLeft - beside}px`, top: `${picture.offsetTop - above}px` });
      for (const piece of pieces) {
        const corners = piece.said.at.map(([x, y]) => [x * wide, y * high]);
        piece.corners = corners;
        piece.mid = corners.reduce((sum, [x, y]) => [sum[0] + x / corners.length, sum[1] + y / corners.length], [0, 0]);
        // the part of the picture it shows: what is taken from the picture as it was sent, and where that lies on the flat map
        const xs = corners.map((corner) => corner[0]);
        const ys = corners.map((corner) => corner[1]);
        const [x0, y0] = [Math.max(0, Math.floor(Math.min(...xs)) - 1), Math.max(0, Math.floor(Math.min(...ys)) - 1)];
        const [x1, y1] = [Math.min(wide, Math.ceil(Math.max(...xs)) + 1), Math.min(high, Math.ceil(Math.max(...ys)) + 1)];
        const [kx, ky] = [picture.naturalWidth / wide, picture.naturalHeight / high];
        piece.shows = [x0 * kx, y0 * ky, (x1 - x0) * kx, (y1 - y0) * ky, x0, y0, x1 - x0, y1 - y0];
        if (piece.said.by) {
          const [[ax, ay], [bx, by]] = piece.said.by.map(([x, y]) => [x * wide, y * high]);
          const long = Math.hypot(bx - ax, by - ay) || 1;
          const [ux, uy] = [(bx - ax) / long, (by - ay) / long];
          // which way round carries the piece back from whoever looks, and not toward them
          const way = ux * (piece.mid[1] - ay) - uy * (piece.mid[0] - ax) > 0 ? -1 : 1;
          piece.hinge = { ax, ay, ux, uy, way };
        }
      }
      return true;
    }
    if (!fit()) return;

    /* where things stand: how far folded (0 flat, 1 closed), how far turned about, how far apart the faces are, and how clearly they are seen */
    const now = { folded: 0, spun: 0, apart: 1, clear: 0 };
    /* where the light comes from: above, and from the left of whoever looks (it is one long) */
    const LIGHT = [-0.33, -0.42, 0.845];

    /** draws every piece where it is, for how things stand */
    function draw() {
      const edge = net.edge * wide;
      const root = pieces[0].mid;
      const e = now.folded;
      // the solid's middle lies behind the face the rest hang from; closed, it is brought to the middle of the picture, nearer, and turned
      const depth = DEPTH * edge;
      const whole = after(
        moved(root[0] + (wide / 2 - root[0]) * e, root[1] + (high / 2 - root[1]) * e, -depth * (1 - e)),
        after(grown(1 + (GROWN - 1) * e), after(turned(1, 0, 0, -TIPPED * e), after(turned(0, 1, 0, now.spun), moved(-root[0], -root[1], depth))))
      );
      const middle = [wide / 2, high / 2];
      // how far off the eye is, and how far the faces go from their places when they are apart (less where there is less room)
      const eye = wide * 2.8;
      const out = Math.min(0.16, (1.6 * beside) / wide);
      for (const piece of pieces) {
        const hangs = piece.said.from;
        const h = piece.hinge;
        piece.lies = hangs < 0 ? same() : after(pieces[hangs].lies, turnedAbout(h.ax, h.ay, 0, h.ux, h.uy, 0, h.way * TURN * e));
        let m = piece.lies;
        // apart: each a little further from the middle of the map, lifted, leaning and turned, the later ones later
        const a = eased((now.apart - piece.waits) / (1 - STAGGER));
        if (a > 0) {
          const [x, y] = piece.mid;
          const lean = turnedAbout(x, y, 0, Math.cos(piece.lean), Math.sin(piece.lean), 0, piece.tilt * a);
          const twist = turnedAbout(x, y, 0, 0, 0, 1, piece.twist * a);
          m = after(moved((x - middle[0]) * out * a, (y - middle[1]) * 0.2 * a, edge * 0.3 * a), after(twist, after(lean, m)));
        }
        m = after(whole, m);
        // where its corners are in space, and where they are seen
        let far = 0;
        piece.seen = piece.corners.map(([x, y]) => {
          const [px, py, pz] = [m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13], m[2] * x + m[6] * y + m[14]];
          far += pz / piece.corners.length;
          const near = eye / (eye - pz);
          return [middle[0] + (px - middle[0]) * near, middle[1] + (py - middle[1]) * near];
        });
        piece.far = far;
        // which way it faces (the third column of what moved it is where its face points, which was at whoever looks)
        const size = Math.hypot(m[8], m[9], m[10]) || 1;
        const faces = [m[8] / size, m[9] / size, m[10] / size];
        const [[ax, ay], [bx, by], [cx, cy]] = piece.seen;
        const [[fx, fy], [gx, gy], [hx, hy]] = piece.corners;
        piece.back = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * ((gx - fx) * (hy - fy) - (gy - fy) * (hx - fx)) < 0;
        // a face is darker the less it is turned to the light
        const lit = (faces[0] * LIGHT[0] + faces[1] * LIGHT[1] + faces[2] * LIGHT[2]) * (piece.back ? -1 : 1);
        piece.shade = Math.max(0, Math.min(0.62, 0.62 * (1 - lit / LIGHT[2])));
      }
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, sheet.width, sheet.height);
      if (now.clear <= 0) return;
      pen.globalAlpha = now.clear;
      // the furthest first, so that the nearer lie over them
      for (const piece of [...pieces].sort((one, other) => one.far - other.far)) {
        // (the solid closed, a face turned away is behind the others, and is not drawn at all)
        if (piece.back && e > 0.985) continue;
        const [[ax, ay], [bx, by], [cx, cy]] = piece.seen;
        pen.save();
        pen.setTransform(fine, 0, 0, fine, beside * fine, above * fine);
        // its shape, a hair larger than it is, so that no line of the page shows between two that lie together
        const mid = piece.seen.reduce((sum, [x, y]) => [sum[0] + x / piece.seen.length, sum[1] + y / piece.seen.length], [0, 0]);
        pen.beginPath();
        piece.seen.forEach(([x, y], index) => {
          const off = Math.hypot(x - mid[0], y - mid[1]) || 1;
          const more = piece.back ? 0 : 0.7;
          const [sx, sy] = [x + ((x - mid[0]) / off) * more, y + ((y - mid[1]) / off) * more];
          if (index) pen.lineTo(sx, sy);
          else pen.moveTo(sx, sy);
        });
        pen.closePath();
        if (piece.back) {
          // its back: the paper the map is printed on
          pen.fillStyle = "rgb(205 190 156)";
          pen.fill();
        } else {
          pen.clip();
          // the picture, carried so that the three corners of the face on the flat map fall where they are seen
          const [[fx, fy], [gx, gy], [hx, hy]] = piece.corners;
          const over = (gx - fx) * (hy - fy) - (hx - fx) * (gy - fy);
          const a = ((bx - ax) * (hy - fy) - (cx - ax) * (gy - fy)) / over;
          const c = ((cx - ax) * (gx - fx) - (bx - ax) * (hx - fx)) / over;
          const b = ((by - ay) * (hy - fy) - (cy - ay) * (gy - fy)) / over;
          const d = ((cy - ay) * (gx - fx) - (by - ay) * (hx - fx)) / over;
          pen.transform(a, b, c, d, ax - a * fx - c * fy, ay - b * fx - d * fy);
          pen.drawImage(picture, ...piece.shows);
        }
        if (piece.shade > 0.01) {
          pen.setTransform(fine, 0, 0, fine, beside * fine, above * fine);
          pen.fillStyle = `rgb(9 17 20 / ${piece.shade.toFixed(3)})`;
          pen.fill();
        }
        pen.restore();
      }
    }

    draw();
    figure.append(sheet);
    if (typeof ResizeObserver === "function") new ResizeObserver(() => fit() && draw()).observe(picture);
    addEventListener("resize", () => fit() && draw());

    /* ---- what is done in turn ---- */
    let doing = FIRST;
    let next = 0; // which of the round comes after
    let spent = 0; // how long what is being done has been going
    function step(passed) {
      spent += passed;
      const x = Math.min(1, spent / doing.lasts);
      if (doing.does === "fold") now.folded = eased(x);
      else if (doing.does === "open") now.folded = 1 - eased(x);
      else if (doing.does === "spin") now.spun = Math.PI * 2 * (x * x * (3 - 2 * x));
      else if (doing.does === "part") now.apart = x;
      else if (doing.does === "gather") now.apart = 1 - x;
      else now.apart = doing.apart ? 1 : 0;
      // (the first time, the faces are also coming to be seen)
      now.clear = doing === FIRST ? Math.min(1, x * 3) : 1;
      draw();
      if (x >= 1) {
        if (doing.does === "spin") now.spun = 0;
        doing = ROUND[next];
        next = (next + 1) % ROUND.length;
        spent = 0;
      }
    }

    whileSeen(figure, step);
  }

  /** has `step` called with the time that has passed, again and again, for as long as the figure is to be seen */
  function whileSeen(figure, step) {
    let seen = typeof IntersectionObserver !== "function";
    let going = 0;
    let last = 0;
    const frame = (time) => {
      going = 0;
      if (!seen || document.hidden) return;
      // (a long gap is a window that was away: it is taken up where it was left, not leapt over)
      step(Math.min(48, last ? time - last : 16));
      last = time;
      going = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (going || !seen || document.hidden) return;
      // (only now is the picture given over to what is drawn over it: until it is first seen it is as it was sent)
      figure.classList.add("is-moved");
      last = 0;
      going = requestAnimationFrame(frame);
    };
    if (typeof IntersectionObserver === "function") {
      new IntersectionObserver(([entry]) => {
        seen = entry.isIntersecting;
        wake();
      }).observe(figure);
    }
    document.addEventListener("visibilitychange", wake);
    wake();
  }

  /* ------------------------------------------------------------------ space that folds */

  function laySpace(figure, picture) {
    const sheet = document.createElement("canvas");
    sheet.className = "fold";
    sheet.setAttribute("aria-hidden", "true");
    const pen = sheet.getContext("2d");
    if (!pen) return;

    // (chance that falls out the same each time, so that the sheet is the one the still picture shows)
    let seed = 20261219;
    const chance = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    /* the points, row by row, and the lines between them: each to the next across and the next down, and one line
       aslant through every square of four, now one way and now the other */
    const points = [];
    const gap = 2 / (ACROSS - 1);
    for (let j = 0; j < DOWN; j++)
      for (let i = 0; i < ACROSS; i++) {
        const inner = i > 0 && i < ACROSS - 1 && j > 0 && j < DOWN - 1;
        points.push({
          u: -1 + i * gap + (inner ? (chance() - 0.5) * STRAY * gap : 0),
          v: -REACH + (j * 2 * REACH) / (DOWN - 1) + (inner ? (chance() - 0.5) * STRAY * gap : 0),
          inner,
          star: chance() < 0.16,
          joins: [],
        });
      }
    const lines = [];
    const join = (a, b) => {
      lines.push([a, b]);
      points[a].joins.push(b);
      points[b].joins.push(a);
    };
    for (let j = 0; j < DOWN; j++)
      for (let i = 0; i < ACROSS; i++) {
        const at = j * ACROSS + i;
        if (i < ACROSS - 1) join(at, at + 1);
        if (j < DOWN - 1) join(at, at + ACROSS);
        if (i < ACROSS - 1 && j < DOWN - 1) chance() < 0.5 ? join(at, at + ACROSS + 1) : join(at + 1, at + ACROSS);
      }
    const apart = (a, b) => Math.hypot(points[a].u - points[b].u, points[a].v - points[b].v);

    /** the shortest way along the lines from one point to another: the points it passes, the first and the last among them */
    function wayBetween(from, to) {
      const far = points.map(() => Infinity);
      const by = points.map(() => -1);
      const left = new Set(points.keys());
      far[from] = 0;
      while (left.size) {
        let near = -1;
        for (const each of left) if (near < 0 || far[each] < far[near]) near = each;
        left.delete(near);
        if (near === to) break;
        for (const next of points[near].joins) {
          const reach = far[near] + apart(near, next);
          if (reach < far[next]) {
            far[next] = reach;
            by[next] = near;
          }
        }
      }
      const way = [to];
      while (way[0] !== from) way.unshift(by[way[0]]);
      return way;
    }

    /* between which two it is folded now: where each is, the way between them along the lines, and the line it bends
       about (through `mid`, across `along`) */
    const now = { from: -1, to: -1, way: [], folded: 0, traced: 0, crossed: 0, faded: 0, clear: 0, swung: 0 };
    function choose() {
      // the next is far from where the traveller stands, with the middle between them near the middle of the sheet
      const inner = points.map((point, index) => (point.inner ? index : -1)).filter((index) => index >= 0);
      const from = now.to >= 0 ? now.to : inner.find((index) => points[index].u < -0.62 && Math.abs(points[index].v) < 0.2);
      let to = -1;
      for (let tries = 0; tries < 400 && to < 0; tries++) {
        const each = inner[Math.floor(chance() * inner.length)];
        const mid = [(points[from].u + points[each].u) / 2, (points[from].v + points[each].v) / 2];
        if (apart(from, each) > 1.05 && Math.hypot(mid[0], mid[1] * 1.6) < 0.3) to = each;
      }
      if (to < 0) to = inner.reduce((best, each) => (apart(from, each) > apart(from, best) ? each : best), inner[0]);
      const long = apart(from, to);
      Object.assign(now, {
        from,
        to,
        way: wayBetween(from, to),
        mid: [(points[from].u + points[to].u) / 2, (points[from].v + points[to].v) / 2],
        along: [(points[to].u - points[from].u) / long, (points[to].v - points[from].v) / long],
      });
    }
    choose();

    /**
     * Where a point of the sheet is in space, the sheet being bent so far (0 flat, 1 shut): across, away, and up.
     * The half the traveller stands on lies still. The other is turned up and over it, round a bend of its own
     * width, until it lies above the first and face down; and the line it bends about is so placed that the point
     * that is made for then hangs straight over the traveller.
     */
    function bent(u, v, folded) {
      const [mx, my] = now.mid;
      const [nx, ny] = now.along;
      const d = (u - mx) * nx + (v - my) * ny + (Math.PI * BEND) / 2;
      const s = -(u - mx) * ny + (v - my) * nx;
      const turn = folded * Math.PI;
      const round = BEND * turn;
      let [x, z] = [d, 0];
      if (d > 0 && turn > 0) {
        if (d <= round) [x, z] = [BEND * Math.sin(d / BEND), BEND * (1 - Math.cos(d / BEND))];
        else [x, z] = [BEND * Math.sin(turn) + (d - round) * Math.cos(turn), BEND * (1 - Math.cos(turn)) + (d - round) * Math.sin(turn)];
      }
      const e = x - (Math.PI * BEND) / 2;
      return [mx + nx * e - ny * s, my + ny * e + nx * s, z];
    }
    /** and where that is seen, before it is fitted to the picture: across, down, and how far off */
    function seenAt([x, y, z], swung) {
      const [c, s] = [Math.cos(swung), Math.sin(swung)];
      const across = x * c - y * s;
      const away = x * s + y * c;
      const up = z * Math.cos(ABOVE) + away * Math.sin(ABOVE);
      const off = away * Math.cos(ABOVE) - z * Math.sin(ABOVE);
      const near = OFF / (OFF + off);
      return [across * near, -up * near, off];
    }

    let wide = 0;
    let high = 0;
    let fine = 1;
    /* how what is seen is fitted to the picture, the sheet flat, half turned over and shut: how much larger, and where its middle goes */
    let fits = [];
    function fitFor(folded) {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const swung of [-SWING, 0, SWING])
        for (const point of points) {
          const [x, y] = seenAt(bent(point.u, point.v, folded), swung);
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        }
      const grown = Math.min((wide * 0.94) / (x1 - x0), (high * 0.9) / (y1 - y0));
      return { grown, x: wide / 2 - (grown * (x0 + x1)) / 2, y: high / 2 - (grown * (y0 + y1)) / 2 };
    }
    function fit() {
      wide = picture.offsetWidth;
      high = picture.offsetHeight;
      if (wide < 40 || high < 20) return false;
      fine = Math.min(2, devicePixelRatio || 1);
      sheet.width = Math.round(wide * fine);
      sheet.height = Math.round(high * fine);
      Object.assign(sheet.style, { width: `${wide}px`, height: `${high}px`, left: `${picture.offsetLeft}px`, top: `${picture.offsetTop}px` });
      fits = [fitFor(0), fitFor(0.5), fitFor(1)];
      return true;
    }
    if (!fit()) return;

    function draw() {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, sheet.width, sheet.height);
      if (now.clear <= 0) return;
      pen.setTransform(fine, 0, 0, fine, 0, 0);
      const e = now.folded;
      // (fitted as for the nearest two of the three, going smoothly from the one to the other)
      const [one, other] = e < 0.5 ? [fits[0], fits[1]] : [fits[1], fits[2]];
      const between = eased(e < 0.5 ? e * 2 : e * 2 - 1);
      const fitted = { grown: one.grown + (other.grown - one.grown) * between, x: one.x + (other.x - one.x) * between, y: one.y + (other.y - one.y) * between };
      const place = (where) => {
        const [x, y, off] = seenAt(where, now.swung);
        return [fitted.x + x * fitted.grown, fitted.y + y * fitted.grown, off];
      };
      const at = points.map((point) => place(bent(point.u, point.v, e)));
      // what is nearer is drawn more firmly
      const firm = (off) => Math.max(0.3, Math.min(1, 0.7 - off * 0.42));
      const size = Math.max(0.7, wide / 760);
      pen.lineCap = "round";
      pen.lineJoin = "round";
      pen.lineWidth = 0.9 * size;
      for (const [a, b] of lines) {
        pen.strokeStyle = `rgb(${LEAD} / ${(now.clear * 0.9 * firm((at[a][2] + at[b][2]) / 2)).toFixed(3)})`;
        pen.beginPath();
        pen.moveTo(at[a][0], at[a][1]);
        pen.lineTo(at[b][0], at[b][1]);
        pen.stroke();
      }
      points.forEach((point, index) => {
        pen.fillStyle = `rgb(${LEAD} / ${(now.clear * firm(at[index][2])).toFixed(3)})`;
        pen.beginPath();
        pen.arc(at[index][0], at[index][1], (point.star ? 2.3 : 1.15) * size, 0, Math.PI * 2);
        pen.fill();
      });
      // the way along the lines, as far as it has been traced, going out as the traveller no longer needs it
      const way = now.way.map((index) => at[index]);
      const whole = way.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - way[index][0], y - way[index][1]), 0);
      const shown = now.clear * (1 - now.faded);
      if (shown > 0 && now.traced > 0) {
        let left = whole * now.traced;
        pen.strokeStyle = `rgb(${GOLD} / ${(0.95 * shown).toFixed(3)})`;
        pen.lineWidth = 1.9 * size;
        pen.beginPath();
        pen.moveTo(way[0][0], way[0][1]);
        for (let k = 1; k < way.length && left > 0; k++) {
          const long = Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]);
          const part = Math.min(1, left / (long || 1));
          pen.lineTo(way[k - 1][0] + (way[k][0] - way[k - 1][0]) * part, way[k - 1][1] + (way[k][1] - way[k - 1][1]) * part);
          left -= long;
        }
        pen.stroke();
      }
      // the two it is folded between, each in its ring
      const [from, to] = [at[now.from], at[now.to]];
      pen.lineWidth = 1.3 * size;
      for (const [x, y] of [from, to]) {
        pen.strokeStyle = `rgb(${GOLD} / ${now.clear.toFixed(3)})`;
        pen.beginPath();
        pen.arc(x, y, 6.5 * size, 0, Math.PI * 2);
        pen.stroke();
      }
      // the crossing: a short line straight from the one to the other, and what travels, which is at one or the other or between
      const c = now.crossed;
      const ship = [from[0] + (to[0] - from[0]) * c, from[1] + (to[1] - from[1]) * c];
      if (c > 0 && c < 1) {
        pen.strokeStyle = `rgb(${CHALK} / ${(0.9 * now.clear).toFixed(3)})`;
        pen.beginPath();
        pen.moveTo(from[0], from[1]);
        pen.lineTo(ship[0], ship[1]);
        pen.stroke();
      }
      pen.fillStyle = `rgb(${CHALK} / ${now.clear.toFixed(3)})`;
      pen.beginPath();
      pen.arc(ship[0], ship[1], 3.6 * size, 0, Math.PI * 2);
      pen.fill();
      // arrived, a ring goes out from where it stands
      if (now.rung > 0 && now.rung < 1) {
        pen.strokeStyle = `rgb(${CHALK} / ${((1 - now.rung) * 0.8 * now.clear).toFixed(3)})`;
        pen.beginPath();
        pen.arc(to[0], to[1], (6.5 + 26 * now.rung) * size, 0, Math.PI * 2);
        pen.stroke();
      }
    }

    draw();
    figure.append(sheet);
    if (typeof ResizeObserver === "function") new ResizeObserver(() => fit() && draw()).observe(picture);
    addEventListener("resize", () => fit() && draw());

    let next = 0;
    let doing = TRAVEL[0];
    let spent = 0;
    let lived = 0;
    function step(passed) {
      spent += passed;
      lived += passed;
      const x = Math.min(1, spent / doing.lasts);
      if (doing.does === "trace") now.traced = eased(x);
      else if (doing.does === "fold") now.folded = eased(x);
      else if (doing.does === "cross") now.crossed = eased(x);
      else if (doing.does === "open") {
        now.folded = 1 - eased(x);
        now.faded = Math.min(1, x * 2.2);
      }
      // (after the crossing, for a little while, the ring)
      now.rung = now.crossed >= 1 && !now.faded ? Math.min(1, (now.rung || 0) + passed / 900) : now.crossed >= 1 ? 1 : 0;
      now.clear = Math.min(1, lived / 1600);
      now.swung = SWING * Math.sin(lived / 7000);
      draw();
      if (x >= 1) {
        next = (next + 1) % TRAVEL.length;
        doing = TRAVEL[next];
        spent = 0;
        if (next === 0) {
          // the traveller stands where it came to, and another far point is chosen
          choose();
          Object.assign(now, { traced: 0, crossed: 0, faded: 0, rung: 0 });
          fits = [fitFor(0), fitFor(0.5), fitFor(1)];
        }
      }
    }
    whileSeen(figure, step);
  }
})();
