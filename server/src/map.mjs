/*
 * The corpus as an old survey map: what is drawn on the sheet besides the
 * titles and the lines between them. Contour lines lie faintly behind
 * everything, closing about the essay at the centre as they would about a
 * summit; a whole book has a small open book drawn over its title (or, as it
 * was once, is a territory with a soft and uneven border of its own);
 * and the compass rose stands beside the page's title and over the piece
 * that everything written here set out from.
 *
 * Nothing here is random. A line wavers by sums of sines of where it is, so
 * the same corpus is always drawn the same way, and a territory by the
 * number of its piece, so each has a shape that is its own and stays so.
 */

const round1 = (value) => Math.round(value * 10) / 10;

/* the contours are wider than they are tall, as the arcs the titles stand on are */
const WIDE = 1.22;
const TALL = 0.84;
/* the innermost is this far out, and each next one about this much further */
const FIRST_RING = 74;
const NEXT_RING = 58;
/* how many places a line is drawn through: enough that its wavering reads as a curve */
const POINTS = 44;

/**
 * A closed curve through `points`, as the `d` of a path: it passes through
 * the middle of each pair of neighbours and bends at the points themselves,
 * so there is no corner anywhere on it.
 */
function closed(points) {
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const at = ([x, y]) => `${round1(x)} ${round1(y)}`;
  const count = points.length;
  let d = `M${at(mid(points[count - 1], points[0]))}`;
  for (let i = 0; i < count; i++) d += `Q${at(points[i])} ${at(mid(points[i], points[(i + 1) % count]))}`;
  return `${d}Z`;
}

/**
 * The contour lines of a sheet `width` by `height`, about the point (cx, cy):
 * each the `d` of a path, the innermost first. They reach past the edges of
 * the sheet, so that a window drawn back from it still has them under it.
 */
export function contours({ width, height, cx, cy }) {
  const reach = 1.5 * Math.hypot(Math.max(cx, width - cx) / WIDE, Math.max(cy, height - cy) / TALL);
  const rings = [];
  for (let k = 0, r = FIRST_RING; r < reach && k < 60; k++, r += NEXT_RING + 11 * Math.sin(k * 1.7)) {
    const points = [];
    for (let i = 0; i < POINTS; i++) {
      const a = (i / POINTS) * 2 * Math.PI;
      // the wavering changes a little from one line to the next, so that neighbours run together and then apart
      const waver = 1 + 0.07 * Math.sin(3 * a + 0.55 * k) + 0.045 * Math.sin(5 * a - 0.8 * k + 1) + 0.022 * Math.sin(9 * a + 1.3 * k);
      points.push([cx + r * WIDE * waver * Math.cos(a), cy + r * TALL * waver * Math.sin(a)]);
    }
    rings.push(closed(points));
  }
  return rings;
}

/**
 * The border of a territory about a title, as the `d` of a path measured
 * from the title's place: `node` has the box its words are set in (`hw` to
 * either side, `up` above and `down` below) and an `id` its shape is made
 * from. It stands a little clear of the words all round, squarer than an
 * oval, and wavers as a border does that follows the land.
 */
export function region(node) {
  const seed = (Number(String(node.id).replace(/\D/g, "")) || 1) * 1.37;
  const rx = node.hw + 13;
  const ry = (node.up + node.down) / 2 + 10;
  const cy = (node.down - node.up) / 2;
  const points = [];
  const count = 18;
  const squared = (value) => Math.sign(value) * Math.abs(value) ** 0.62;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * 2 * Math.PI;
    const waver = 1 + 0.06 * Math.sin(2 * a + seed) + 0.05 * Math.sin(3 * a + 1.7 * seed) + 0.035 * Math.sin(5 * a + 0.6 * seed);
    points.push([rx * waver * squared(Math.cos(a)), cy + ry * waver * squared(Math.sin(a))]);
  }
  return closed(points);
}

/**
 * A small open book, as the `d` of a path about its own middle: two leaves
 * that rise from the fold between them and fall away to either side, the
 * fold itself, and a line of writing on each leaf. It is `width` across and
 * a little over half as tall.
 */
export function book(width = 19) {
  const w = width / 2;
  const n = (value) => round1(value * w);
  // the upper edge of the two leaves, from the left-hand corner over the fold to the right; then the lower edge back again
  const leaves = `M${n(-1)} ${n(-0.42)}C${n(-0.68)} ${n(-0.6)} ${n(-0.28)} ${n(-0.58)} 0 ${n(-0.36)}C${n(0.28)} ${n(-0.58)} ${n(0.68)} ${n(-0.6)} ${n(1)} ${n(-0.42)}V${n(0.44)}C${n(0.68)} ${n(0.27)} ${n(0.28)} ${n(0.29)} 0 ${n(0.52)}C${n(-0.28)} ${n(0.29)} ${n(-0.68)} ${n(0.27)} ${n(-1)} ${n(0.44)}Z`;
  const fold = `M0 ${n(-0.36)}V${n(0.52)}`;
  const line = (side, y) => `M${n(side * 0.78)} ${n(y - 0.02)}Q${n(side * 0.46)} ${n(y - 0.1)} ${n(side * 0.2)} ${n(y + 0.08)}`;
  return `${leaves}${fold}${line(-1, -0.17)}${line(-1, 0.06)}${line(1, -0.17)}${line(1, 0.06)}`;
}

/**
 * A compass rose, as the inside of an SVG about its own middle and `r`
 * units from there to the tip of its longest point: a ring, four short
 * points between the quarters and four long ones on them, the one to the
 * north the longest.
 */
export function rose(r = 12) {
  const star = (long, waist) => {
    const w = round1(waist);
    const l = round1(long);
    return `M0 ${-l}L${w} ${-w}L${l} 0L${w} ${w}L0 ${l}L${-w} ${w}L${-l} 0L${-w} ${-w}Z`;
  };
  return `<circle class="rose__ring" r="${round1(r * 0.62)}" /><path class="rose__lesser" transform="rotate(45)" d="${star(r * 0.6, r * 0.13)}" /><path class="rose__points" d="${star(r * 0.86, r * 0.17)}" /><path class="rose__north" d="M0 ${-round1(r)}L${round1(r * 0.17)} ${-round1(r * 0.17)}L${-round1(r * 0.17)} ${-round1(r * 0.17)}Z" />`;
}

/**
 * A pocket compass, as the inside of an SVG about its own middle: the rose
 * above, `r` units to the tip of its north point, inside the case it is
 * carried in, with the stem at the top of the case and the ring it hangs
 * by. The stem and the ring say which way up it is, so that one set down
 * at a tilt is seen to be tilted. It reaches `r * 1.62` above its middle and
 * `r * 1.14` to every other side.
 */
export function compass(r = 10) {
  const rim = round1(r * 1.14);
  const neck = round1(r * 1.3);
  const bow = round1(r * 0.17);
  return `<circle class="rose__case" r="${rim}" /><path class="rose__stem" d="M0 ${-rim}V${-neck}" /><circle class="rose__bow" cy="${-round1(r * 1.3 + r * 0.17)}" r="${bow}" />${rose(r)}`;
}
