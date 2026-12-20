import assert from "node:assert/strict";
import { test } from "node:test";
import { FURTHEST, layout, LIGHTBOX, scatter } from "../src/graph.mjs";
import { numeral } from "../src/works.mjs";

const post = (n, extra = {}) => ({ id: `p${n}`, kind: "article", label: `Article number ${n}`, weight: n % 5, ...extra });
const person = (n) => ({ id: `u${n}`, kind: "person", label: `Member ${n}`, weight: 0 });

/** a graph of `count` posts in a chain, each written by one of three people */
function chain(count) {
  const nodes = [...Array(count).keys()].map((n) => post(n + 1));
  const edges = nodes.slice(1).map((node, i) => ({ kind: "link", from: node.id, to: nodes[i].id }));
  for (const n of [1, 2, 3]) nodes.push(person(n));
  nodes.slice(0, count).forEach((node, i) => edges.push({ kind: "wrote", from: `u${(i % 3) + 1}`, to: node.id }));
  return { nodes, edges };
}

test("every node is given a place on the sheet", () => {
  for (const count of [1, 2, 9, 60]) {
    const { nodes, edges } = chain(count);
    const drawn = layout(nodes, edges);
    assert.equal(drawn.nodes.length, nodes.length);
    assert.equal(drawn.edges.length, edges.length);
    for (const node of drawn.nodes) {
      assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y), `${node.id} has a place`);
      assert.ok(node.x >= node.r && node.x <= drawn.width - node.r, `${node.id} is within the width`);
      assert.ok(node.y >= node.r && node.y <= drawn.height - node.r, `${node.id} is within the height`);
    }
    for (const edge of drawn.edges)
      assert.ok([edge.x1, edge.y1, edge.x2, edge.y2].every(Number.isFinite), "an edge has both its ends");
  }
});

test("no two nodes are set down on top of each other", () => {
  const { nodes, edges } = chain(24);
  const drawn = layout(nodes, edges).nodes;
  for (let i = 0; i < drawn.length; i++) {
    for (let j = i + 1; j < drawn.length; j++) {
      const apart = Math.hypot(drawn[i].x - drawn[j].x, drawn[i].y - drawn[j].y);
      assert.ok(apart > drawn[i].r + drawn[j].r, `${drawn[i].id} and ${drawn[j].id} are apart`);
    }
  }
});

test("the same graph is always drawn the same way", () => {
  const { nodes, edges } = chain(12);
  assert.deepEqual(layout(nodes, edges), layout(structuredClone(nodes), structuredClone(edges)));
});

test("what is connected is drawn closer than what is not", () => {
  const nodes = [post(1), post(2), post(3), post(4)];
  const drawn = layout(nodes, [{ kind: "commentary", from: "p2", to: "p1" }]).nodes;
  const at = Object.fromEntries(drawn.map((node) => [node.id, node]));
  const apart = (a, b) => Math.hypot(at[a].x - at[b].x, at[a].y - at[b].y);
  assert.ok(apart("p1", "p2") < apart("p1", "p3"));
  assert.ok(apart("p1", "p2") < apart("p2", "p4"));
});

test("a title takes the room its words need, on more lines than one if they are many; a member's name that is long is cut", () => {
  const drawn = layout(
    [post(1), post(2, { label: "A title that runs on longer than a line" }), { ...person(1), label: "A member whose name runs on for longer than a name should" }],
    []
  ).nodes;
  assert.deepEqual(drawn[0].lines, ["Article number 1"]);
  assert.ok(drawn[1].lines.length > 1 && drawn[1].lines.join(" ") === "A title that runs on longer than a line");
  assert.ok(drawn[1].up + drawn[1].down > drawn[0].up + drawn[0].down);
  assert.ok(drawn[2].text.length <= 31 && drawn[2].text.endsWith("…"));
});

test("an edge to nowhere is left out, and an empty graph is an empty sheet", () => {
  assert.equal(layout([post(1)], [{ kind: "link", from: "p1", to: "p9" }]).edges.length, 0);
  const empty = layout([], []);
  assert.deepEqual([empty.nodes, empty.edges], [[], []]);
  assert.ok(empty.width > 0 && empty.height > 0);
});

/* ------------------------------------------------- the corpus as a whole */

const work = (n, extra = {}) => ({ id: `p${100 + n}`, kind: "work", label: `A work numbered ${n}`, extent: "Book (whole)", weight: 0, order: n, ...extra });

/** a corpus of `written` pieces about a main essay and `works` works, in the order they are numbered in */
function corpus(written, works) {
  const nodes = [post(1, { main: true, label: "The essay at the centre of it all" })];
  for (let n = 2; n <= written; n++) nodes.push(post(n, { order: n, ...(n % 3 === 0 ? { kind: "commentary" } : {}) }));
  for (let n = 1; n <= works; n++) nodes.push(work(n));
  return nodes;
}

const boxOf = (node) => ({ left: node.x - node.hw, right: node.x + node.hw, top: node.y - node.up, bottom: node.y + node.down });
const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

test("the corpus is set out about its essay: the works to its left, what is written here to its right, and no lines", () => {
  for (const [written, works] of [
    [1, 0],
    [1, 1],
    [2, 0],
    [9, 12],
    [40, 42],
    [3, 60],
  ]) {
    const nodes = corpus(written, works);
    const drawn = scatter(nodes);
    const at = Object.fromEntries(drawn.nodes.map((node) => [node.id, node]));
    const say = `${written} written, ${works} works`;
    assert.equal(drawn.nodes.length, nodes.length, say);
    assert.deepEqual(drawn.edges, [], "nothing joins them");

    // the essay is in the middle of the sheet, and is where the places of the others are counted from
    assert.ok(Math.abs(at.p1.x - drawn.width / 2) < 1 && Math.abs(at.p1.y - drawn.height / 2) < 1, say);
    assert.deepEqual([drawn.origin.x, drawn.origin.y], [at.p1.x, at.p1.y], say);

    for (const node of drawn.nodes) {
      assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y), `${node.id} has a place (${say})`);
      const box = boxOf(node);
      assert.ok(box.left >= 0 && box.right <= drawn.width, `${node.id} with its words is within the width (${say})`);
      assert.ok(box.top >= 0 && box.bottom <= drawn.height, `${node.id} is within the height (${say})`);
      if (node.main) continue;
      // a title is wholly on its own side of the essay's middle
      if (node.kind === "work") assert.ok(box.right < at.p1.x, `${node.id} stands to the left (${say})`);
      else assert.ok(box.left > at.p1.x, `${node.id} stands to the right (${say})`);
    }

    // nothing is written over anything else
    for (let i = 0; i < drawn.nodes.length; i++)
      for (let j = i + 1; j < drawn.nodes.length; j++)
        assert.ok(!overlap(boxOf(drawn.nodes[i]), boxOf(drawn.nodes[j])), `${drawn.nodes[i].id} and ${drawn.nodes[j].id} are apart (${say})`);
  }
});

test("a title that has been put somewhere stays there, and the others make way for it", () => {
  const nodes = corpus(6, 6);
  const free = scatter(structuredClone(nodes));
  const from = (drawn, id) => {
    const node = drawn.nodes.find((each) => each.id === id);
    return [Math.round((node.x - drawn.origin.x) * 10) / 10, Math.round((node.y - drawn.origin.y) * 10) / 10];
  };

  // put where another already stands, on the far side of the essay from where the works are set
  const taken = from(free, "p3");
  const placed = structuredClone(nodes);
  placed.find((node) => node.id === "p102").place = { x: taken[0], y: taken[1] };
  placed.find((node) => node.id === "p4").place = { x: -520, y: 310.5 };
  const drawn = scatter(placed);
  assert.deepEqual(from(drawn, "p102"), taken, "a work can be put among what is written here");
  assert.deepEqual(from(drawn, "p4"), [-520, 310.5]);
  assert.deepEqual(from(drawn, "p1"), [0, 0], "the essay stays in the middle");
  for (let i = 0; i < drawn.nodes.length; i++)
    for (let j = i + 1; j < drawn.nodes.length; j++)
      assert.ok(!overlap(boxOf(drawn.nodes[i]), boxOf(drawn.nodes[j])), `${drawn.nodes[i].id} and ${drawn.nodes[j].id} are apart`);
  // the others keep the places they had (to the tenth the sheet is drawn to), but for the one that made way
  const moved = (id) => Math.hypot(from(drawn, id)[0] - from(free, id)[0], from(drawn, id)[1] - from(free, id)[1]);
  for (const id of ["p2", "p5", "p6", "p101", "p103"]) assert.ok(moved(id) < 0.3, id);
  assert.ok(moved("p3") > 5, "what stood there has moved aside");

  // however far off a title was put, it is kept to where the sheet can still be read
  const far = structuredClone(nodes);
  far.find((node) => node.id === "p101").place = { x: -1e7, y: 1e7 };
  const wide = scatter(far);
  assert.deepEqual(from(wide, "p101"), [-FURTHEST, FURTHEST]);
  assert.ok(wide.width <= 2 * (FURTHEST + 600) && wide.height <= 2 * (FURTHEST + 200));
});

test("the corpus is always set out the same way, in the order it is given, and without an essay chosen it still is", () => {
  const nodes = corpus(12, 9);
  assert.deepEqual(scatter(structuredClone(nodes)), scatter(structuredClone(nodes)));
  // the order is the pieces' own, not the one they happen to be handed over in
  const byId = (drawn) => Object.fromEntries(drawn.nodes.map((node) => [node.id, [node.x, node.y]]));
  assert.deepEqual(byId(scatter(structuredClone(nodes).reverse())), byId(scatter(structuredClone(nodes))));
  // the first of a side stands highest
  const drawn = scatter(structuredClone(nodes));
  const y = (id) => drawn.nodes.find((node) => node.id === id).y;
  assert.ok(y("p101") < y("p102") && y("p2") < y("p3"));

  const none = nodes.map((node) => ({ ...node, main: false }));
  const loose = scatter(none);
  assert.equal(loose.nodes.length, nodes.length);
  for (const node of loose.nodes) assert.ok(node.x >= 0 && node.x <= loose.width && node.y >= 0 && node.y <= loose.height, node.id);

  // the members have no place on it
  assert.equal(scatter([...structuredClone(nodes), person(1)]).nodes.some((node) => node.kind === "person"), false);

  const empty = scatter([]);
  assert.deepEqual([empty.nodes, empty.edges], [[], []]);
  assert.ok(empty.width > 0 && empty.height > 0);
});

test("a title too long for a line is set on as many as three, and under a work's is what kind of thing it is", () => {
  const drawn = scatter([
    post(1, { main: true, label: "The essay at the centre of it all" }),
    post(2, { order: 1, label: "Short" }),
    post(3, { order: 2, label: "A title that runs on for a good deal longer than one line of the sheet could hold of it, and then some, and then more still" }),
    work(1, { label: "A work with a name of some length to it" }),
  ]);
  const at = Object.fromEntries(drawn.nodes.map((node) => [node.id, node]));
  assert.deepEqual(at.p2.lines, ["Short"]);
  assert.ok(at.p3.lines.length === 3 && at.p3.lines.at(-1).endsWith("…"), "what will not go on three lines is cut");
  assert.ok(at.p101.lines.length >= 2);
  assert.equal(at.p101.extent, "Book (whole)");
  // a taller title takes more room, above and below where it stands
  assert.ok(at.p3.up + at.p3.down > at.p2.up + at.p2.down);
});

test("a title that has been shaped is set with as many letters to the line as it was given, and loses none of its words", () => {
  const label = "A title of a good many words that its keeper has shaped by hand";
  const lines = (wrap) => scatter([post(1, { main: true }), post(2, { order: 1, label, wrap })]).nodes.find((node) => node.id === "p2");
  const byItself = lines(null);
  for (const wrap of [12, 14, 22, 40, 60]) {
    const shaped = lines(wrap);
    assert.equal(shaped.lines.join(" "), label, `no word is lost at ${wrap}`);
    // a line holds what it was given, unless one word alone is longer than that
    for (const line of shaped.lines) assert.ok(line.length <= wrap || !line.includes(" "), `"${line}" at ${wrap}`);
  }
  // narrower is taller and wider is broader, and at its widest it is one line
  assert.ok(lines(12).lines.length > lines(22).lines.length);
  assert.ok(lines(12).up + lines(12).down > lines(22).up + lines(22).down);
  assert.ok(lines(40).hw > lines(14).hw);
  assert.ok(lines(12).lines.length > 3, "a shaped title is not cut at three lines");
  assert.ok(lines(60).lines.length < byItself.lines.length, "and can be given fewer than it would take by itself");
  // so narrow that it would run to more than eight lines, it is cut there as any title is cut at its last line
  assert.ok(lines(4).lines.length === 8 && lines(4).lines.at(-1).endsWith("…"));
  // a shape out of all measure is brought within it, and none at all is the title as it would be by itself
  assert.deepEqual(lines(1).lines, lines(4).lines);
  assert.deepEqual(lines(500).lines, lines(60).lines);
  assert.deepEqual(lines(0).lines, byItself.lines);
});

test("a piece written here that has joined the foundations stands with the works, to the left", () => {
  const drawn = scatter([
    post(1, { main: true, label: "The essay" }),
    post(2, { order: 1, label: "Of the apocrypha", layer: "apocrypha" }),
    post(3, { order: 2, label: "Joined the foundations", layer: "foundations" }),
    work(1, { label: "A work", layer: "foundations" }),
  ]);
  const at = Object.fromEntries(drawn.nodes.map((node) => [node.id, node]));
  assert.ok(at.p2.x > at.p1.x, "what is of the apocrypha is to the right");
  assert.ok(at.p3.x < at.p1.x && at.p101.x < at.p1.x, "what is of the foundations is to the left, whether it was written here or not");
});

test("on a layer's own sheet the founding texts stand about the middle in the order they are read in, and the rest beyond them", () => {
  const founding = (n, reading, extra = {}) => work(n, { foundational: true, reading, numeral: numeral(reading), ...extra });
  const main = post(1, { main: true, label: "The essay at the centre of it all" });
  // the room a founding text takes with its frame and its star
  const framed = (node) => ({ left: node.x - node.hw - LIGHTBOX.beside, right: node.x + node.hw + LIGHTBOX.beside, top: node.y - node.up - LIGHTBOX.above - LIGHTBOX.star, bottom: node.y + node.down + LIGHTBOX.above });
  const from = (drawn, node) => [node.x - drawn.origin.x, node.y - drawn.origin.y];
  const far = (drawn, node) => Math.hypot(...from(drawn, node));

  for (const [texts, others] of [[2, 6], [3, 0], [5, 21], [5, 23], [8, 40], [12, 3]]) {
    const say = `${texts} founding texts, ${others} other works`;
    // (they are listed among the others, and in another order than they are read in)
    const nodes = [main];
    for (let n = 1; n <= others; n++) nodes.push(work(n));
    for (let n = 1; n <= texts; n++) nodes.push(founding(50 + n, texts + 1 - n, { order: n * 3 }));
    const drawn = scatter(nodes, [], { ring: true });
    assert.equal(drawn.nodes.length, nodes.length, say);
    const core = drawn.nodes.filter((node) => node.foundational).sort((a, b) => a.reading - b.reading);
    const rest = drawn.nodes.filter((node) => !node.foundational && !node.main);
    assert.equal(core.length, texts, say);

    // every one of them is nearer the middle than any other title, and the whole of them is about the middle
    if (rest.length > 0) assert.ok(Math.max(...core.map((node) => far(drawn, node))) < Math.min(...rest.map((node) => far(drawn, node))), say);
    const boxes = core.map(framed);
    assert.ok(Math.abs(Math.min(...boxes.map((box) => box.top)) + Math.max(...boxes.map((box) => box.bottom)) - 2 * drawn.origin.y) < 1, `as far above the middle as below it (${say})`);
    assert.ok(Math.abs(core.reduce((sum, node) => sum + from(drawn, node)[0], 0)) < 1, `and as far to its left as to its right (${say})`);

    // they go round the way a clock does, from the first, which stands just past the top: the top is left open
    const turns = core.map((node) => {
      const [x, y] = from(drawn, node);
      return (Math.atan2(x, -y) + 2 * Math.PI) % (2 * Math.PI);
    });
    for (let k = 1; k < turns.length; k++) assert.ok(turns[k] > turns[k - 1], `${core[k].id} is further round than ${core[k - 1].id} (${say})`);
    assert.ok(turns[0] > 0.05 && turns.at(-1) < 2 * Math.PI - 0.05, `none stands at the top (${say})`);
    assert.ok(Math.abs(turns[0] + turns.at(-1) - 2 * Math.PI) < 0.02, `the first is as far past the top as the last is short of it (${say})`);

    // frames and stars and all, they are clear of each other; and no title is written over another, or over a frame
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `${core[i].id} and ${core[j].id} are apart (${say})`);
    for (const node of rest) {
      for (const box of boxes) assert.ok(!overlap(boxOf(node), box), `${node.id} is clear of a founding text (${say})`);
      for (const other of rest) assert.ok(node === other || !overlap(boxOf(node), boxOf(other)), `${node.id} and ${other.id} are apart (${say})`);
    }
    for (const node of drawn.nodes.filter((each) => !each.main)) {
      const box = node.foundational ? framed(node) : boxOf(node);
      assert.ok(box.left >= 0 && box.right <= drawn.width && box.top >= 0 && box.bottom <= drawn.height, `${node.id} is on the sheet (${say})`);
    }
    // and it is always set out so, in whatever order the pieces are handed over
    assert.deepEqual(scatter(structuredClone(nodes).reverse(), [], { ring: true }).nodes.map((node) => [node.id, node.x, node.y]).sort(), drawn.nodes.map((node) => [node.id, node.x, node.y]).sort(), say);
  }

  // a few more titles than the first arc holds do not send one out to an arc of its own: they stand in one round
  const round = scatter([main, ...[...Array(21).keys()].map((n) => work(n + 1)), ...[1, 2, 3, 4, 5].map((n) => founding(50 + n, n))], [], { ring: true });
  // (a round is wider than it is tall, as a page is: how far out a title stands is reckoned on a round that is neither)
  const out = round.nodes.filter((node) => !node.foundational && !node.main).map((node) => Math.hypot(from(round, node)[0] / 1.2, from(round, node)[1] / 0.82));
  assert.ok(Math.max(...out) < 1.3 * Math.min(...out), "the others are all about as far out");

  // one alone stands at the middle itself, where the essay is not drawn
  const alone = scatter([main, work(1), work(2), founding(51, 1)], [], { ring: true });
  const only = alone.nodes.find((node) => node.foundational);
  assert.ok(Math.abs(only.x - alone.origin.x) < 1 && Math.abs(only.y - alone.origin.y) < 30);

  // those with no place in the order come after those that have one, as their keeper lists them
  const mixed = scatter([main, founding(51, null, { order: 2 }), founding(52, 2, { order: 9 }), founding(53, null, { order: 1 }), founding(54, 1, { order: 8 })], [], { ring: true });
  const round2 = mixed.nodes.filter((node) => node.foundational).sort((a, b) => Math.atan2(a.x - mixed.origin.x, mixed.origin.y - a.y) - Math.atan2(b.x - mixed.origin.x, mixed.origin.y - b.y));
  // (from just past the top, the way a clock goes: those to the right of the middle first, then those to its left)
  assert.deepEqual([...round2.filter((node) => node.x > mixed.origin.x), ...round2.filter((node) => node.x < mixed.origin.x)].map((node) => node.id), ["p154", "p152", "p153", "p151"]);

  // one that was put somewhere stands there, and the others keep the places they had on the ring
  const five = () => [main, work(1), work(2), ...[1, 2, 3, 4, 5].map((n) => founding(50 + n, n))];
  const free = scatter(five(), [], { ring: true });
  const moved = five();
  moved.find((node) => node.id === "p153").place = { x: -600, y: 320 };
  const put = scatter(moved, [], { ring: true });
  const at = (drawn, id) => from(drawn, drawn.nodes.find((node) => node.id === id)).map((n) => Math.round(n * 10) / 10);
  assert.deepEqual(at(put, "p153"), [-600, 320]);
  for (const id of ["p151", "p152", "p154", "p155", "p101", "p102"]) assert.deepEqual(at(put, id), at(free, id), id);

  // the numeral before a title takes room of its own, and more the longer it is
  const wide = (reading) => scatter([main, founding(51, reading, { label: "A founding text" })], [], { ring: true }).nodes.find((node) => node.foundational).hw;
  assert.ok(wide(null) < wide(1) && wide(1) < wide(3) && wide(3) < wide(38));

  // where the whole corpus is set out on one sheet, a founding text stands with the works as any work does
  const whole = scatter([main, post(2, { order: 1 }), work(1), founding(51, 1)]);
  assert.ok(whole.nodes.filter((node) => node.kind === "work").every((node) => node.x + node.hw < whole.origin.x));
});

test("a place in the reading order is written as a Roman numeral", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 10, 14, 19, 40, 49, 90, 99].map(numeral), ["I", "II", "III", "IV", "V", "VI", "IX", "X", "XIV", "XIX", "XL", "XLIX", "XC", "XCIX"]);
  // and what is no place in it is written as nothing
  assert.deepEqual([0, 100, -1, 1.5, null, undefined, "", "three"].map(numeral), ["", "", "", "", "", "", "", ""]);
});

test("around one piece, a line to a title ends at the title, not under it", () => {
  const drawn = layout([post(1, { main: true }), post(2)], [{ kind: "link", from: "p2", to: "p1" }]);
  const at = Object.fromEntries(drawn.nodes.map((node) => [node.id, node]));
  const [edge] = drawn.edges;
  const inside = (node, x, y) => x > node.x - node.hw && x < node.x + node.hw && y > node.y - node.up && y < node.y + node.down;
  assert.ok(!inside(at.p2, edge.x1, edge.y1) && !inside(at.p1, edge.x2, edge.y2));
});
