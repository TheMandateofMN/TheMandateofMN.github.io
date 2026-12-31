/*
 * The draft of the outer site: the landing page's words kept in the forum
 * as blocks in order, what members say and suggest of them, and every
 * change as a version (src/outer-draft.mjs, outer-page.mjs, outer-keep.mjs,
 * routes-outer.mjs, bin/outer-site.mjs).
 *
 * First the draft on its own; then a page read into it and written back;
 * then what is kept, on a scratch database; then the pages, end to end, on
 * a real server; then the command. The landing page itself is only read:
 * what is written is written to copies. Every name here is made up.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LANDING = resolve(SERVER_ROOT, "..", "index.html");

// the database is opened on import, so point it at a scratch directory first
const scratch = mkdtempSync(join(tmpdir(), "gesserit-outer-site-test-"));
process.env.DATA_DIR = scratch;
// the landing page the forum brings in is a copy, which the tests may change
const page = join(scratch, "landing.html");
copyFileSync(LANDING, page);
process.env.OUTER_PAGE = page;
delete process.env.OUTER_DESIGN;

const draft = await import("../src/outer-draft.mjs");
const onPage = await import("../src/outer-page.mjs");
const auth = await import("../src/auth.mjs");
const { db, outerDraft, users } = await import("../src/db.mjs");
const keep = await import("../src/outer-keep.mjs");

const landing = readFileSync(LANDING, "utf8");
// What the forum brings in here is the landing page with a line that answers its quotation, which these tests reword,
// move and comment on: where the page itself has no such line, the copy they work on is given one, written as the
// forum would write it. (`given` is that page as it was handed to them; `page`, above, is the one they change.)
const given = join(scratch, "given.html");
{
  const { doc } = onPage.read(landing);
  if (!doc.opening.blocks.some((block) => block.kind === "lines")) doc.opening.blocks.push({ kind: "lines", text: "But we are not men." });
  writeFileSync(given, onPage.applied(landing, draft.sound(doc)));
  copyFileSync(given, page);
}
const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

/* a small draft with one of everything, as it would be handed in */
const small = () => ({
  opening: { blocks: [{ kind: "quote", text: "“A star is born of chaos.”\n\n— Someone Old" }, { kind: "lines", text: "But we are not men." }] },
  sections: [
    {
      name: "",
      blocks: [
        { kind: "lines", text: "ALL life springs from us.\nALL great men have mothers.\n\na school." },
        { kind: "passage", text: "A paragraph that says a thing about _Machinic Desire_ and goes on.\n\n> Would we rather not look?" },
      ],
    },
    {
      name: "Hestia",
      blocks: [
        { kind: "tenet", text: "I. HESTIA!\nFind the origins of our vitality." },
        { kind: "lexicon", text: "Biopolitics (population-level regulation):\nManages what is born & what dies." },
        { kind: "refrain", text: "Beautiful ideas always win.\nBeautiful ideas always win." },
      ],
    },
  ],
});

const keysOf = (doc) => draft.shelves(doc).map((shelf) => `${shelf.key}:${shelf.blocks.map((block) => block.key).join(",")}`);

/* ------------------------------------------------------------ on its own */

test("a draft handed in is given keys, in order, that nothing else in it has; what is not a draft is refused", () => {
  const doc = draft.sound(small());
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b4,b5", "s6:b7,b8,b9"]);
  assert.equal(doc.next, 10);
  assert.equal(doc.format, draft.FORMAT);
  // handed in again it is what it was
  assert.deepEqual(draft.sound(doc), doc);
  // its words are tidied: the ends of lines, the lines about it
  assert.equal(draft.sound({ sections: [{ name: "  A   name ", blocks: [{ kind: "lines", text: "  One line.  \r\n\r\n\r\n  Another.  \n\n" }] }] }).sections[0].blocks[0].text, "One line.\n\nAnother.");
  assert.equal(draft.sound({ sections: [{ name: "  A   name ", blocks: [] }] }).sections[0].name, "A name");

  for (const not of [null, "a draft", {}, { sections: "none" }]) assert.throws(() => draft.sound(not), draft.DraftError);
  // two things with one key, a kind there is not, a block with nothing in it
  assert.throws(() => draft.sound({ sections: [{ key: "s1", name: "", blocks: [{ key: "b2", kind: "lines", text: "One." }, { key: "b2", kind: "lines", text: "Two." }] }] }), draft.DraftError);
  assert.throws(() => draft.sound({ sections: [{ name: "", blocks: [{ kind: "poem", text: "One." }] }] }), draft.DraftError);
  assert.throws(() => draft.sound({ sections: [{ name: "", blocks: [{ kind: "lines", text: "   " }] }] }), draft.DraftError);
  // the opening holds a quotation or a line, and nothing else
  assert.throws(() => draft.sound({ opening: { blocks: [{ kind: "passage", text: "A paragraph." }] }, sections: [] }), draft.DraftError);
});

test("each kind says what is wrong with words that are not of it", () => {
  // a quotation may be nobody's, and a tenet may stand without a numeral
  for (const [kind, text] of [["quote", "“Said.”\n\n— Someone"], ["quote", "Said, and by nobody."], ["tenet", "II. THE SLEEPER MUST\nAwaken."], ["tenet", "The sleeper must\nAwaken."]])
    assert.ok(!draft.problem(kind, text), `${kind}: ${text}`);
  assert.deepEqual(draft.parts("quote", "“Said.”\n\n— Someone"), { paragraphs: ["“Said.”"], whose: "Someone" });
  assert.deepEqual(draft.parts("tenet", "II. THE SLEEPER MUST\nAwaken."), { numeral: "II.", name: "THE SLEEPER MUST", charge: ["Awaken."] });
  assert.ok(draft.problem("poem", "A poem."));
  assert.ok(draft.problem("quote", "   \n  "));
  assert.ok(!draft.problem("lexicon", "Term (gloss):\nWhat it means."));
  assert.ok(draft.problem("lexicon", "only a term"));
  assert.ok(draft.problem("lines", ""));
  assert.ok(draft.problem("passage", "x".repeat(draft.MOST.text + 1)));
  assert.ok(draft.problem("passage", "A paragraph.", draft.OPENING));
  assert.ok(!draft.problem("lines", "A line.", draft.OPENING));
});

test("a block is added, reworded, moved and taken out, each as a change that says what it did", () => {
  let doc = draft.sound(small());
  const first = doc;

  let made = draft.addBlock(doc, { kind: "lines", text: "Keep the fire.", section: "s6", after: "b7", why: "It wants a   breath here." });
  assert.equal(made.key, "b10");
  assert.match(made.summary, /^Added lines “Keep the fire\.” in section 2 \(Hestia\), after “I\. HESTIA! Find the origins of our vitality\.” Why: It wants a breath here\.$/);
  doc = made.doc;
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b4,b5", "s6:b7,b10,b8,b9"]);

  made = draft.editBlock(doc, "b10", { text: "Keep the fire lit.", was: "Keep the fire." });
  assert.equal(made.summary, "Reworded “Keep the fire.”");
  doc = made.doc;
  // what says what it said already is no change, and someone else's change in between is not written over
  assert.equal(draft.editBlock(doc, "b10", { text: "Keep the fire lit.  " }).summary, "");
  assert.throws(() => draft.editBlock(doc, "b10", { text: "Keep it.", was: "Keep the fire." }), /Someone changed this block/);
  assert.throws(() => draft.editBlock(doc, "b99", { text: "Keep it." }), draft.DraftError);
  // as another kind of thing, where its words will do as that
  assert.match(draft.editBlock(doc, "b10", { kind: "refrain", text: "Keep the fire lit." }).summary, /^Made “Keep the fire lit\.” a refrain \(it was lines\)\.$/);
  assert.throws(() => draft.editBlock(doc, "b10", { kind: "lexicon", text: "Keep the fire lit." }), draft.DraftError);

  made = draft.moveBlock(doc, "b10", { section: "s3", after: "" });
  assert.equal(made.summary, "Moved “Keep the fire lit.” to section 1, first.");
  doc = made.doc;
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b10,b4,b5", "s6:b7,b8,b9"]);
  assert.equal(draft.moveBlock(doc, "b10", { section: "s3", after: "" }).summary, "", "moved to where it is, nothing changes");
  // a paragraph does not go to the opening; a line does
  assert.throws(() => draft.moveBlock(doc, "b5", { section: draft.OPENING, after: "b2" }), draft.DraftError);
  assert.deepEqual(keysOf(draft.moveBlock(doc, "b10", { section: draft.OPENING, after: "b2" }).doc)[0], "opening:b1,b2,b10");

  // a place at a time, and from the end of one section into the next
  doc = draft.nudgeBlock(doc, "b5", 1).doc;
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b10,b4", "s6:b5,b7,b8,b9"]);
  doc = draft.nudgeBlock(doc, "b5", -1).doc;
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b10,b4,b5", "s6:b7,b8,b9"]);
  assert.equal(draft.nudgeBlock(doc, "b9", 1).summary, "", "the last block has nowhere further to go");

  made = draft.removeBlock(doc, "b10", { why: "Said twice." });
  assert.equal(made.summary, "Took out “Keep the fire lit.” from section 1. Why: Said twice.");
  doc = made.doc;
  // a key is not used again: the next block is b11, and what was said of b10 is never about another
  assert.equal(draft.addBlock(doc, { kind: "lines", text: "Another.", section: "s3" }).key, "b11");
  // and none of it touched the document it began from
  assert.deepEqual(first, draft.sound(small()));
});

test("a separation says nothing: it is put after a block, moved and taken out, and is never reworded", () => {
  let doc = draft.sound(small());
  assert.equal(draft.problem("break", ""), null);
  assert.ok(draft.problem("break", "", draft.OPENING), "the opening is one scroll, and has none");

  let made = draft.addBlock(doc, { kind: "break", text: "whatever is typed is not kept", section: "s6", after: "b7" });
  assert.match(made.summary, /^Added a separation in section 2 \(Hestia\), after “I\. HESTIA! Find the origins of our vitality\.”$/);
  doc = made.doc;
  const key = made.key;
  assert.deepEqual(draft.place(doc, key).block, { key, kind: "break", text: "" });
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b4,b5", `s6:b7,${key},b8,b9`]);
  assert.equal(draft.kindName("break"), "Separation");
  assert.equal(draft.called(draft.place(doc, key).block), "a separation");

  // it stands between two things that are said: not first in a section, not beside another, and not in the opening
  assert.throws(() => draft.addBlock(doc, { kind: "break", section: "s6", after: "" }), /nothing before/);
  assert.throws(() => draft.addBlock(doc, { kind: "break", section: "s6", after: "b7" }), /already/);
  assert.throws(() => draft.addBlock(doc, { kind: "break", section: "s6", after: key }), /already/);
  assert.throws(() => draft.addBlock(doc, { kind: "break", section: draft.OPENING, after: "b1" }), /opening holds/);
  assert.throws(() => draft.moveBlock(doc, key, { section: draft.OPENING, after: "b1" }), /opening holds/);
  // it has no words to change, and nothing that says something is made one
  assert.throws(() => draft.editBlock(doc, key, { text: "Words." }), /says nothing/);
  assert.throws(() => draft.editBlock(doc, "b8", { kind: "break", text: "" }), draft.DraftError);

  made = draft.moveBlock(doc, key, { section: "s3", after: "b4" });
  assert.match(made.summary, /^Moved a separation to section 1, after “ALL life springs from us\./);
  doc = made.doc;
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", `s3:b4,${key},b5`, "s6:b7,b8,b9"]);
  assert.match(draft.addBlock(doc, { kind: "lines", text: "After it.", section: "s3", after: key }).summary, /^Added lines “After it\.” in section 1, after a separation\.$/);
  assert.equal(draft.changes(draft.sound(small()), doc).find((each) => each.key === key).says, "Added a separation in section 1, after “ALL life springs from us. ALL great men have…”.");

  made = draft.removeBlock(doc, key);
  assert.equal(made.summary, "Took out a separation from section 1.");

  // one that an earlier forum kept as the page writes it is a separation, and is the same block it was
  const asWritten = { key, kind: "raw", text: '<hr class="step step--break" />' };
  const kept = draft.sound({ ...doc, sections: doc.sections.map((each) => ({ ...each, blocks: each.blocks.map((block) => (block.key === key ? asWritten : block)) })) });
  assert.deepEqual(draft.place(kept, key).block, { key, kind: "break", text: "" });
  const earlier = { ...doc, sections: doc.sections.map((each) => ({ ...each, blocks: each.blocks.map((block) => (block.key === key ? asWritten : block)) })) };
  const read = onPage.read(onPage.applied(landing, doc)).doc;
  assert.deepEqual(keysOf(draft.rekey(read, earlier)), keysOf(doc), "read off the page again, it keeps its key");
  // handed out to whoever revises the draft, it is told what it is
  const brief = draft.brief(draft.exported({ latest: { n: 1, doc, created_at: "2026-01-01T00:00:00.000Z", made_by: "a test", summary: "Drafted." } }));
  assert.ok(brief.includes(`- [${key}] break`) && brief.includes("- break: a separation."));
});

test("a fold says nothing either: it holds back what follows it on its scroll, and stands between two things that are said", () => {
  let doc = draft.sound(small());
  assert.equal(draft.problem("fold", ""), null);
  assert.ok(draft.problem("fold", "", draft.OPENING), "the opening shows all it says");

  let made = draft.addBlock(doc, { kind: "fold", text: "whatever is typed is not kept", section: "s6", after: "b7" });
  assert.match(made.summary, /^Added a fold in section 2 \(Hestia\), after “I\. HESTIA! Find the origins of our vitality\.”$/);
  doc = made.doc;
  const key = made.key;
  assert.deepEqual(draft.place(doc, key).block, { key, kind: "fold", text: "" });
  assert.equal(draft.kindName("fold"), "Fold");
  assert.equal(draft.called(draft.place(doc, key).block), "a fold");
  assert.equal(draft.silent(draft.place(doc, key).block), "fold");
  assert.equal(draft.silent(doc.sections[1].blocks[0]), "", "a block that says something is neither");

  // with nothing above it there is nothing to point at, and with nothing after it nothing to hold back; nor is it beside another, or a separation
  assert.throws(() => draft.addBlock(doc, { kind: "fold", section: "s6", after: "" }), /nothing before/);
  assert.throws(() => draft.addBlock(doc, { kind: "fold", section: "s6", after: "b9" }), /nothing after/);
  assert.throws(() => draft.addBlock(doc, { kind: "fold", section: "s6", after: "b7" }), /a fold there already/);
  assert.throws(() => draft.addBlock(doc, { kind: "break", section: "s6", after: "b7" }), /A separation does not stand beside a fold/);
  assert.throws(() => draft.addBlock(doc, { kind: "fold", section: draft.OPENING, after: "b1" }), /opening holds/);
  assert.throws(() => draft.editBlock(doc, key, { text: "Words." }), /A fold says nothing/);
  assert.throws(() => draft.editBlock(doc, "b8", { kind: "fold", text: "" }), draft.DraftError);
  // a separation further on is no neighbour of it: the scroll ends there, and what is held back with it
  assert.match(draft.addBlock(doc, { kind: "break", section: "s6", after: "b8" }).summary, /^Added a separation in section 2 \(Hestia\), after “Biopolitics/);

  // written to the page it is the page's own mark, and read back it is the block it was
  const out = onPage.applied(landing, doc, { version: 4 });
  assert.equal(out.split('<hr class="step step--fold" />').length, 2);
  assert.deepEqual(draft.rekey(onPage.read(out).doc, doc), doc);
  // one that an earlier forum kept as the page writes it is a fold, with the key it had
  const asWritten = { ...doc, sections: doc.sections.map((each) => ({ ...each, blocks: each.blocks.map((block) => (block.key === key ? { key, kind: "raw", text: '<hr class="step step--fold" />' } : block)) })) };
  assert.deepEqual(draft.sound(asWritten), doc);
  assert.deepEqual(keysOf(draft.rekey(onPage.read(out).doc, asWritten)), keysOf(doc));

  assert.equal(draft.moveBlock(doc, key, { section: "s3", after: "b4" }).summary, "Moved a fold to section 1, after “ALL life springs from us. ALL great men have…”.");
  assert.equal(draft.removeBlock(doc, key).summary, "Took out a fold from section 2 (Hestia).");
  const brief = draft.brief(draft.exported({ latest: { n: 1, doc, created_at: "2026-01-01T00:00:00.000Z", made_by: "a test", summary: "Drafted." } }));
  assert.ok(brief.includes(`- [${key}] fold`) && brief.includes("- fold: no words either."));
});

test("sections are added, named, moved, and taken out only when empty", () => {
  let doc = draft.sound(small());
  let made = draft.addSection(doc, { name: "Coda" });
  assert.equal(made.summary, "Added section 3 (Coda).");
  doc = made.doc;
  assert.equal(draft.renameSection(doc, made.key, "Coda").summary, "");
  assert.equal(draft.renameSection(doc, "s6", "The Hearth").summary, "Named section 2 “The Hearth” (it was “Hestia”).");
  assert.equal(draft.nudgeSection(doc, "s6", -1).summary, "Moved section 2 (Hestia) up: it is now section 1.");
  assert.equal(draft.nudgeSection(doc, "s3", -1).summary, "");
  assert.throws(() => draft.removeSection(doc, "s6"), draft.DraftError, "a section that holds something is not taken out");
  assert.equal(draft.removeSection(doc, made.key).summary, "Took out section 3 (Coda), which was empty.");
});

/* a draft whose sections are read in each of the three ways, with margin notes in it */
const mannered = () => ({
  opening: { blocks: [{ kind: "lines", text: "But we are not men." }] },
  sections: [
    { name: "One", blocks: [{ kind: "passage", text: "A thing said." }, { kind: "note", text: "Small, in the margin.\nOn two lines." }, { kind: "note", text: "> Hence a sisterhood:\n\na school." }] },
    { name: "", manner: "interlude", blocks: [{ kind: "quote", text: "“A star.”\n\n— Someone Old" }] },
    { name: "Two", blocks: [{ kind: "lines", text: "A line." }] },
    { name: "Aside", manner: "interlude", blocks: [{ kind: "passage", text: "Soft power, not hard." }] },
    { name: "Three", manner: "essay", blocks: [{ kind: "passage", text: "An essay begins." }] },
  ],
});

test("a margin note is lines set aside, small or at the size of the text; it says something, and is not of the opening", () => {
  const doc = draft.sound(mannered());
  const [, small, full] = doc.sections[0].blocks;
  assert.deepEqual(draft.parts("note", small.text), { full: false, groups: [["Small, in the margin.", "On two lines."]] });
  assert.deepEqual(draft.parts("note", full.text), { full: true, groups: [["Hence a sisterhood:"], ["a school."]] });
  assert.ok(draft.problem("note", ""), "a note with nothing in it is refused");
  assert.ok(draft.problem("note", ">"), "and one that only asks to be large");
  assert.ok(!draft.problem("note", "Beautiful ideas always win."));
  assert.ok(draft.KINDS.some(([key]) => key === "note") && !draft.OPENING_KINDS.includes("note"));
  assert.throws(() => draft.addBlock(doc, { kind: "note", text: "Beside the first page.", section: "opening" }), draft.DraftError);
  const added = draft.addBlock(doc, { kind: "note", text: "Life creates value, markets capture it.", section: doc.sections[2].key });
  assert.match(added.summary, /^Added margin note “Life creates value, markets capture it\.” in section 2 \(Two\)/);
});

test("a section is read as a numbered section, an interlude or an essay: an interlude has no number, and the others are numbered past it", () => {
  const doc = draft.sound(mannered());
  const [one, first, two, second, three] = doc.sections.map((each) => each.key);
  assert.deepEqual(
    draft.shelves(doc).slice(1).map((shelf) => [shelf.number, shelf.manner, draft.shelfName(shelf)]),
    [
      [1, "", "section 1 (One)"],
      [0, "interlude", "the interlude after section 1"],
      [2, "", "section 2 (Two)"],
      [0, "interlude", "the interlude after section 2 (Aside)"],
      [3, "essay", "section 3 (Three)"],
    ]
  );
  // handed in again it is what it was, and a section read the common way says nothing of how
  assert.deepEqual(draft.sound(doc), doc);
  assert.ok(!("manner" in doc.sections[0]) && doc.sections[1].manner === "interlude" && doc.sections[4].manner === "essay");
  assert.throws(() => draft.sound({ sections: [{ name: "A", manner: "poem", blocks: [] }] }), draft.DraftError);

  // how one is read is changed as a change of its own, which keeps everything in it
  const essay = draft.mannerSection(doc, two, "essay");
  assert.equal(essay.summary, "Section 2 (Two) is now an essay: it is read as one page, and is not in the page's contents.");
  assert.deepEqual(essay.doc.sections[2].blocks, doc.sections[2].blocks);
  assert.equal(draft.mannerSection(doc, two, "").summary, "", "what it already is changes nothing");
  assert.equal(draft.mannerSection(doc, first, "").summary, "The interlude after section 1 is now a numbered section, read a scroll at a time.");
  assert.equal(draft.mannerSection(doc, three, "interlude").summary, "Section 3 (Three) is now an interlude: it has no number and no heading.");
  assert.throws(() => draft.mannerSection(doc, one, "poem"), draft.DraftError);
  assert.throws(() => draft.mannerSection(doc, "s999", "essay"), draft.DraftError);
  assert.deepEqual(draft.changes(doc, essay.doc).map((each) => `${each.type} ${each.key} ${each.was}>${each.now}`), [`section-manner ${two} >essay`]);

  // an interlude is spoken of by where it stands
  assert.equal(draft.addSection(doc, { name: "Coda", manner: "interlude" }).summary, "Added the interlude after section 3 (Coda).");
  assert.equal(draft.renameSection(doc, second, "").summary, "Took the name “Aside” off the interlude after section 2.");
  assert.equal(draft.nudgeSection(doc, second, -1).summary, "Moved the interlude after section 2 (Aside) up: it is now the interlude after section 1.");

  // and the brief says of each what it is
  const brief = draft.brief(draft.exported({ latest: { n: 1, doc, created_at: "2026-01-01T00:00:00.000Z", made_by: "a test", summary: "Drafted." } }));
  assert.ok(brief.includes(`### 1. One (key: ${one})`) && brief.includes(`(key: ${first})`) && brief.includes(`### 3. Three, an essay (key: ${three})`), brief);
  assert.ok(/^### Interlude.*\(key: /m.test(brief) && brief.includes("- note: a margin note"));
});

test("what changed between two versions is told block by block", () => {
  const before = draft.sound(small());
  let doc = draft.editBlock(before, "b2", { text: "But we are not *men*." }).doc;
  doc = draft.moveBlock(doc, "b9", { section: "s3", after: "" }).doc;
  doc = draft.removeBlock(doc, "b8").doc;
  doc = draft.addBlock(doc, { kind: "lines", text: "A new line.", section: "s6" }).doc;
  doc = draft.renameSection(doc, "s6", "Hearth").doc;
  const told = draft.changes(before, doc);
  assert.deepEqual(told.map((each) => `${each.type} ${each.key}`).sort(), ["added b10", "moved b9", "removed b8", "reworded b2", "section-renamed s6"]);
  const reworded = told.find((each) => each.type === "reworded");
  assert.deepEqual([reworded.was, reworded.now], ["But we are not men.", "But we are not *men*."]);
  assert.deepEqual(draft.changes(before, before), []);
});

test("a document read again is the same blocks as before: by their words, and where those were changed, by where they stand", () => {
  const earlier = draft.sound(small());
  // just as it was, without its keys
  assert.deepEqual(keysOf(draft.rekey(small(), earlier)), keysOf(earlier));

  const given = small();
  given.opening.blocks[1].text = "But we are not yet men."; // reworded where it stood
  given.sections[1].name = "Hearth"; // renamed between the same sections
  given.sections[1].blocks.reverse(); // put in another order
  given.sections[0].blocks.push({ kind: "lines", text: "Something wholly new is said in this place." }); // new
  const doc = draft.rekey(given, earlier);
  assert.deepEqual(keysOf(doc), ["opening:b1,b2", "s3:b4,b5,b10", "s6:b9,b8,b7"]);
  assert.deepEqual(draft.changes(earlier, doc).map((each) => each.type).sort(), ["added", "moved", "moved", "reworded", "section-renamed"].sort().slice(0).sort());

  // what stands where a block stood and says nothing it said is another block, not that one reworded
  const other = small();
  other.opening.blocks[1].text = "Wholly different words stand here now.";
  assert.deepEqual(keysOf(draft.rekey(other, earlier))[0], "opening:b1,b10");
});

/* --------------------------------------------------- read off the page */

test("the landing page is read as an opening and its sections, with nothing in it the draft has no kind for", () => {
  const { doc, version } = onPage.read(landing);
  const sounded = draft.sound(doc);
  assert.ok(sounded.opening.blocks.length >= 1, "the opening says something");
  assert.ok(sounded.sections.length >= 1, "there are sections");
  const kinds = new Set(draft.blocksOf(sounded).map((block) => block.kind));
  assert.ok(!kinds.has("raw"), "every block of the landing page is of a kind the draft knows");
  assert.ok(sounded.opening.blocks.every((block) => draft.OPENING_KINDS.includes(block.kind)));
  assert.ok(version === null || Number.isInteger(version));
  // a section is read a scroll at a time: each separation stands between two things that are said, and so does each fold
  for (const section of sounded.sections)
    section.blocks.forEach((block, i) => {
      if (!draft.silent(block)) return;
      assert.ok(i > 0 && i < section.blocks.length - 1, `a ${block.kind} is not first or last in its section`);
      assert.equal(draft.silent(section.blocks[i - 1]), "", "nor beside another");
      assert.equal(draft.silent(section.blocks[i + 1]), "", "on either side");
    });
  // the opening is apart from the first page: the word stands alone there, and the page as it is kept writes back as it is
  assert.ok(!/class="opening"[\s\S]*class="wordmark"/.test(landing) && /class="wordmark"[\s\S]*class="opening"/.test(landing));
  assert.equal(onPage.applied(landing, sounded, { version }), landing, "the page is written as the draft would write it");
});

test("a page with the opening under the word on its first page, as the landing page once was, is still read and written", () => {
  const old = [
    "<html><body>",
    '  <header class="folio">',
    '    <div class="opening">',
    '      <h1 class="wordmark">Gesserit</h1>',
    "",
    "      <!-- draft:opening -->",
    '      <blockquote class="epigraph">',
    "        <p>“A star.”</p>",
    "        <footer>— Someone Old</footer>",
    "      </blockquote>",
    "",
    '      <p class="retort">But we are not men.</p>',
    "      <!-- /draft:opening -->",
    "    </div>",
    "  </header>",
    '  <main class="manifesto">',
    '    <div class="step--cover" aria-hidden="true"></div>',
    "",
    "    <!-- draft:sections -->",
    '    <section class="chapter" id="section-1">',
    '      <h2 class="chapter__head"><span class="chapter__number">I.</span></h2>',
    "",
    '      <p class="step">One thing said.</p>',
    "",
    '      <hr class="step step--break" />',
    "",
    '      <p class="step">And another.</p>',
    "    </section>",
    "    <!-- /draft:sections -->",
    "  </main>",
    "</body></html>",
    "",
  ].join("\n");
  const doc = draft.sound(onPage.read(old).doc);
  assert.deepEqual(doc.opening.blocks.map((block) => block.kind), ["quote", "lines"]);
  assert.deepEqual(doc.sections.map((section) => section.blocks.map((block) => block.kind)), [["passage", "break", "passage"]]);
  assert.equal(onPage.applied(old, doc), old, "and written back it is the same page, its word and its first page's stop where they were");
});

test("written into the page, the draft changes its own two parts and not a character besides, and reads back the same", () => {
  const { doc } = onPage.read(landing);
  const out = onPage.applied(landing, doc, { version: 7 });
  // what the page says is what it said
  assert.deepEqual(onPage.read(out).doc, doc);
  assert.equal(onPage.read(out).version, 7);
  // written a second time it is the same to the byte
  assert.equal(onPage.applied(out, onPage.read(out).doc, { version: 7 }), out);
  // everything before the first mark, between the parts, and after the last is the page's own, untouched
  const marks = ["<!-- draft:opening -->", "<!-- /draft:opening -->", "<!-- draft:sections version 7 -->", "<!-- /draft:sections -->"];
  for (const mark of marks) assert.equal(out.split(mark).length, 2, `${mark} is there once`);
  const outside = (source, open, close) => [source.slice(0, source.indexOf(open)), source.slice(source.indexOf(close) + close.length)];
  const now = onPage.read(landing).version;
  const was = now === null ? null : `<!-- draft:sections version ${now} -->`;
  const plain = landing.includes("<!-- draft:sections -->") ? "<!-- draft:sections -->" : was;
  if (landing.includes(marks[0]) && plain) {
    const [head] = outside(landing, marks[0], marks[1]);
    assert.equal(out.slice(0, out.indexOf(marks[0])), head);
    assert.equal(out.slice(out.indexOf(marks[3])), landing.slice(landing.indexOf(marks[3])));
    assert.equal(out.slice(out.indexOf(marks[1]), out.indexOf(marks[2])), landing.slice(landing.indexOf(marks[1]), landing.indexOf(plain)));
  }
});

test("a draft of every kind is written as the page's own elements and read back as it was; what is typed cannot write HTML", () => {
  const doc = draft.sound(small());
  doc.sections[0].blocks.push({ key: "b20", kind: "passage", text: "Here <script>alert(1)</script> & \"that\" is *stressed*, **strong**, and 2 \\* 3 is not." });
  doc.sections[1].blocks.push({ key: "b21", kind: "raw", text: '<figure class="step step--plate"><img src="assets/plate.png" alt="" /></figure>' });
  doc.sections[0].blocks.splice(1, 0, { key: "b22", kind: "break", text: "" });
  doc.next = 23;
  const out = onPage.applied(landing, doc, { version: 3 });

  // (in what the draft writes: the page may have rules of its own outside the draft's two parts)
  const drafted = out.slice(out.indexOf("<!-- draft:sections"), out.indexOf("<!-- /draft:sections -->"));
  assert.equal(drafted.split('<hr class="step step--break" />').length, 2, "a separation is the page's own rule between two steps");
  assert.ok(out.includes('<p class="retort">But we are not men.</p>'));
  assert.ok(out.includes("<footer>— Someone Old</footer>"));
  assert.ok(out.includes('<span class="chapter__number">II.</span>') && out.includes('<span class="chapter__name">Hestia</span>'));
  assert.ok(out.includes('<section class="chapter" id="section-2">') && !out.includes('id="section-3"'), "the sections are numbered as they stand");
  assert.ok(out.includes("<dfn>Machinic Desire</dfn>") && out.includes('<p class="turn">Would we rather not look?</p>'));
  assert.ok(out.includes("Manages what is born &amp; what dies."));
  assert.ok(out.includes('<figure class="step step--plate"><img src="assets/plate.png" alt="" /></figure>'), "what is kept as written is written as it is");
  // what was typed is text: its marks are made elements, and nothing else in it is
  assert.ok(!out.includes("<script>alert(1)</script>"));
  const flat = out.replace(/\s+/g, " ");
  assert.ok(flat.includes("&lt;script&gt;alert(1)&lt;/script&gt;") && flat.includes("<em>stressed</em>") && flat.includes("<strong>strong</strong>") && flat.includes("2 * 3 is not."));

  const back = draft.rekey(onPage.read(out).doc, doc);
  assert.deepEqual(back, doc);
  // a page with no opening or no manifesto is not one this writes into
  assert.throws(() => onPage.read("<html><body><p>Not the landing page.</p></body></html>"), draft.DraftError);
});

test("interludes, an essay and margin notes are written as the page's own elements, numbered past the interludes, and read back as they were", () => {
  const doc = draft.sound(mannered());
  const out = onPage.applied(landing, doc, { version: 4 });
  const sections = out.slice(out.indexOf("<!-- draft:sections"), out.indexOf("<!-- /draft:sections"));
  // an interlude has no number, no heading and no place to be linked to; its name, if it has one, is only said to what reads the page aloud
  assert.equal(sections.split('<section class="chapter chapter--interlude">').length, 2);
  assert.equal(sections.split('<section class="chapter chapter--interlude" aria-label="Aside">').length, 2);
  assert.equal(sections.split('<hr class="chapter__head" />').length, 3);
  assert.ok(sections.includes('<section class="chapter" id="section-2">') && sections.includes('<span class="chapter__number">II.</span> <span class="chapter__name">Two</span>'));
  assert.ok(sections.includes('<section class="chapter chapter--essay" id="section-3">') && sections.includes('<span class="chapter__number">III.</span> <span class="chapter__name">Three</span>'));
  assert.ok(!sections.includes('id="section-4"') && sections.split("<h2 ").length === 4, "three sections have a heading, and two have none");
  // a margin note is an aside, its lines as lines are written
  assert.ok(sections.includes('<aside class="step step--note">') && sections.includes("<span>Small, in the margin.</span>"));
  assert.ok(/<aside class="step step--note step--full">\s*<p>Hence a sisterhood:<\/p>\s*<p>a school\.<\/p>\s*<\/aside>/.test(sections));

  const read = onPage.read(out).doc;
  assert.ok(!draft.blocksOf(draft.sound(read)).some((block) => block.kind === "raw"), "all of it is of a kind the draft knows");
  assert.deepEqual(draft.rekey(read, doc), doc);
  assert.equal(onPage.applied(out, read, { version: 4 }), out, "and written again it is the same to the byte");
});

/* ---------------------------------------------------------- what is kept */

const people = {};

test("nothing is drafted until someone brings the landing page in: the forum starts with no draft and makes none", async () => {
  assert.equal(outerDraft.latest(), null);
  assert.equal(count("outer_versions"), 0);
  assert.equal(count("outer_notes"), 0);
  assert.throws(() => keep.change((doc) => draft.addSection(doc, { name: "Coda" })), /bring in the landing page first/);
  assert.equal(draft.exported({ latest: null }).doc, null);

  for (const [username, name, role] of [
    ["ada", "Ada Quill", "admin"],
    ["edith", "Edith Marrow", "member"],
    ["mira", "Mira Okafor", "member"],
  ]) {
    const id = users.create({ username, name, role, shell: "core", passwordHash: await auth.hashPassword(`${username}-password`) });
    const token = auth.createSession(id);
    people[username] = { id, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  }
  users.setMain(people.ada.id);
  users.setPermissions(people.edith.id, ["edit"]);
});

test("every change is kept as the next version, whole, and no version is ever written over", async () => {
  const { source } = await keep.landingPage();
  const first = keep.take(source, { userId: people.edith.id });
  assert.deepEqual([first.n, first.changed], [1, true]);
  // brought in again as it stands, it is no new version
  assert.deepEqual(keep.take(source, { userId: people.edith.id }), { n: 1, changed: false, summary: "" });
  const one = JSON.stringify(outerDraft.get(1).doc);
  const line = outerDraft.get(1).doc.opening.blocks.find((block) => block.kind === "lines");

  const second = keep.change((doc) => draft.editBlock(doc, line.key, { text: "But we are not *men*." }), { userId: people.edith.id });
  assert.deepEqual([second.n, second.changed], [2, true]);
  // what changes nothing is not a version
  assert.equal(keep.change((doc) => draft.editBlock(doc, line.key, { text: "But we are not *men*." }), { userId: people.edith.id }).changed, false);
  assert.equal(count("outer_versions"), 2);

  // going back is a version too, and the ones between are still there
  const third = keep.restore(1, { userId: people.ada.id });
  assert.equal(third.n, 3);
  assert.equal(outerDraft.get(3).summary, "Went back to version 1.");
  assert.ok(draft.same(outerDraft.get(3).doc, outerDraft.get(1).doc));
  assert.equal(keep.restore(1, { userId: people.ada.id }).changed, false);
  assert.equal(JSON.stringify(outerDraft.get(1).doc), one);
  assert.equal(outerDraft.get(2).doc.opening.blocks.find((block) => block.key === line.key).text, "But we are not *men*.");
  // keys made since are not handed out again after going back
  assert.ok(outerDraft.latest().doc.next >= outerDraft.get(2).doc.next);
  assert.deepEqual(outerDraft.list().map((each) => each.n), [3, 2, 1]);
  assert.equal(outerDraft.list()[0].author_name, "Ada Quill");
});

test("a whole document revised elsewhere is kept as the next version, its blocks the same blocks; a stale one is refused", () => {
  const out = keep.gathered();
  assert.equal(out.version.n, 3);
  assert.equal(out.version.digest, draft.digest(out.doc));
  const given = structuredClone(out);
  const section = given.doc.sections[0];
  const kept = section.blocks[0].key;
  section.blocks[0].text += "\nALL of them.";
  section.blocks.push({ kind: "lines", text: "Keep the fire." });

  const made = keep.revise(given, { summary: "  A third ALL;   a line to close the section. ", madeBy: "a program" });
  assert.deepEqual([made.n, made.changed, made.summary], [4, true, "A third ALL; a line to close the section."]);
  const now = outerDraft.latest();
  assert.equal(now.made_by, "a program");
  assert.equal(now.doc.sections[0].blocks[0].key, kept);
  assert.match(now.doc.sections[0].blocks.at(-1).key, /^b\d+$/);
  assert.deepEqual(draft.changes(outerDraft.get(3).doc, now.doc).map((each) => each.type).sort(), ["added", "reworded"]);

  // the same handed in again says what the draft says: nothing is kept, and that is not an error
  assert.equal(keep.revise(given).changed, false);
  // revised from version 3 when the draft is at 4: it would undo what came since
  given.doc.sections[0].blocks.pop();
  assert.throws(() => keep.revise(given), /revised from version 3, and the draft is now at version 4/);
  assert.equal(count("outer_versions"), 4);
  const forced = keep.revise(given, { over: true });
  assert.deepEqual([forced.n, forced.summary], [5, "Revised: 1 changes."]);
  for (const not of [null, "a draft", { doc: { sections: "none" } }]) assert.throws(() => keep.revise(not), draft.DraftError);
  assert.equal(count("outer_versions"), 5);
});

test("what is handed out to be revised names no member unless it is told how to", () => {
  const first = outerDraft.latest().doc.opening.blocks[0];
  const id = outerDraft.notes.add({ blockKey: first.key, kind: "comment", body: "Is this the right star?", quoted: first.text, version: 5, userId: people.mira.id });
  const out = keep.gathered();
  const said = `${JSON.stringify(out)}\n${draft.brief(out)}`;
  for (const name of ["Ada", "Quill", "Edith", "Marrow", "Mira", "Okafor", "ada", "edith", "mira"]) assert.ok(!new RegExp(`\\b${name}\\b`).test(said), `${name} is not named`);
  assert.equal(out.notes.find((note) => note.id === id).by, `member ${people.mira.id}`);
  assert.ok(out.history.some((each) => each.by === `member ${people.edith.id}`) && out.history.some((each) => each.by === "a program"));

  const brief = draft.brief(out);
  assert.match(brief, /^# The outer site, as drafted in the forum/);
  assert.ok(brief.includes(`- [${first.key}] ${first.kind}`) && brief.includes("Is this the right star?") && brief.includes("### Opening (key: opening)"));
  // the forum's own pages name people as the page does, by being told how
  assert.equal(keep.gathered({ who: (userId, name) => name.split(" ")[0] }).notes.find((note) => note.id === id).by, "Mira");
  outerDraft.notes.remove(id, people.mira.id);
});

/* ------------------------------------------------------------ the pages */

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

const running = [];

/** a forum on the scratch database, with whatever else is set */
async function serve(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: scratch, OUTER_PAGE: page, PUBLIC_URL: "", LATEX: "off", PACE: "off", ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  running.push(child);
  await new Promise((ready, fail) => {
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`the server stopped early (${code})`)));
    child.stdout.on("data", (chunk) => String(chunk).includes("listening") && ready());
  });
  return `http://127.0.0.1:${port}`;
}

let base;

before(async () => {
  base = await serve();
});

after(async () => {
  for (const child of running) {
    if (child.exitCode !== null) continue;
    child.removeAllListeners("exit");
    const gone = new Promise((done) => child.once("exit", done));
    child.kill();
    await gone;
  }
  rmSync(scratch, { recursive: true, force: true });
});

const get = (path, who, at = base) => fetch(at + path, { redirect: "manual", headers: who ? { Cookie: people[who].cookie } : {} });

function post(path, who, fields = {}, { json = false, at = base } = {}) {
  const body = new URLSearchParams(fields);
  if (who) body.set("_csrf", people[who].csrf);
  return fetch(at + path, { method: "POST", redirect: "manual", headers: { Origin: at, ...(json ? { Accept: "application/json" } : {}), ...(who ? { Cookie: people[who].cookie } : {}) }, body });
}

function sentTo(response) {
  assert.ok(response.status >= 300 && response.status < 400, `expected a redirect, got ${response.status}`);
  return response.headers.get("location");
}

const latest = () => outerDraft.latest();
const lineOf = (doc = latest().doc) => doc.opening.blocks.find((block) => block.kind === "lines");

test("every member reads the draft and what is said of it; only those who edit are given the means to change it", async () => {
  assert.match(sentTo(await get("/outer")), /^\/login/);
  for (const who of ["mira", "edith", "ada"]) {
    for (const path of ["/outer", "/outer/history", "/outer/v/1", "/outer/draft.json", "/outer/brief.md"]) assert.equal((await get(path, who)).status, 200, `${who} ${path}`);
    assert.equal((await get("/outer/v/999", who)).status, 404);
  }
  const asMember = await (await get("/outer", "mira")).text();
  const asEditor = await (await get("/outer", "edith")).text();
  assert.ok(asMember.includes(">Outer Site</a>") && asMember.includes("Suggest words") && asMember.includes("But we are not men."));
  assert.ok(asMember.includes("What follows is a scroll of its own"), "a separation is shown as what it is");
  for (const means of ["data-edits", 'action="/outer/take"', 'action="/outer/revise"', "/edit\"", "/remove\"", 'action="/outer/sections"', "Separate after this", "Fold after this"]) {
    assert.ok(!asMember.includes(means), `a member is not shown ${means}`);
    assert.ok(asEditor.includes(means), `one who edits is shown ${means}`);
  }

  const key = lineOf().key;
  const versions = count("outer_versions");
  const tries = [
    ["/outer/take", {}],
    ["/outer/revise", { doc: JSON.stringify(keep.gathered()) }],
    ["/outer/blocks", { section: "opening", kind: "lines", text: "No." }],
    [`/outer/blocks/${key}/edit`, { kind: "lines", text: "No." }],
    [`/outer/blocks/${key}/move`, { section: "opening", after: "" }],
    [`/outer/blocks/${key}/nudge`, { way: "up" }],
    [`/outer/blocks/${key}/remove`, {}],
    ["/outer/sections", { name: "No" }],
    [`/outer/sections/${latest().doc.sections[0].key}/edit`, { name: "No" }],
    [`/outer/sections/${latest().doc.sections[0].key}/nudge`, { way: "down" }],
    [`/outer/sections/${latest().doc.sections[0].key}/remove`, {}],
    ["/outer/v/1/restore", {}],
    ["/outer/v/1/publish", {}],
  ];
  for (const [path, fields] of tries) {
    assert.equal((await post(path, "mira", fields)).status, 403, `a member: ${path}`);
    assert.match(sentTo(await post(path, null, fields)), /^\/login/, `signed out: ${path}`);
  }
  // and without the form's token nothing is done, whoever asks
  assert.equal((await fetch(`${base}/outer/blocks/${key}/remove`, { method: "POST", redirect: "manual", headers: { Origin: base, Cookie: people.edith.cookie }, body: new URLSearchParams() })).status, 403);
  assert.equal(count("outer_versions"), versions);
  assert.equal(outerDraft.published(), null);
});

test("one who edits rewords, moves, adds and takes out through the page, each as a version under their name", async () => {
  const from = latest().n;
  const line = lineOf();

  assert.equal(sentTo(await post(`/outer/blocks/${line.key}/edit`, "edith", { kind: "lines", text: "But we are not men.\nWe are their mothers.", was: line.text, why: "The answer wants its second half." })), `/outer#block-${line.key}`);
  assert.equal(latest().n, from + 1);
  assert.equal(latest().summary, "Reworded “But we are not men.” Why: The answer wants its second half.");
  assert.equal(latest().author_name, "Edith Marrow");

  // written from what it said before someone else changed it: refused, with what was typed still in the form
  const stale = await post(`/outer/blocks/${line.key}/edit`, "ada", { kind: "lines", text: "But we are not men at all.", was: line.text });
  assert.equal(stale.status, 422);
  const told = await stale.text();
  assert.ok(told.includes("Someone changed this block while you were writing") && told.includes("But we are not men at all."));
  assert.equal(latest().n, from + 1);
  // words that are not of the kind are refused the same way
  assert.equal((await post(`/outer/blocks/${line.key}/edit`, "edith", { kind: "passage", text: "A paragraph, on the first page." })).status, 422);

  // a block added goes to the foot of its section
  const section = latest().doc.sections[1];
  const added = sentTo(await post("/outer/blocks", "edith", { section: section.key, kind: "refrain", text: "We keep the fire.\nWe keep the fire." }));
  const key = /^\/outer#block-(b\d+)$/.exec(added)[1];
  assert.equal(latest().doc.sections[1].blocks.at(-1).key, key);
  assert.equal((await post("/outer/blocks", "edith", { section: "s9999", kind: "lines", text: "Nowhere." })).status, 422);

  // dragged: the page's script is answered in JSON, and told in a word what could not be done
  const first = latest().doc.sections[0];
  const moved = await post(`/outer/blocks/${key}/move`, "edith", { section: first.key, after: first.blocks[0].key }, { json: true });
  assert.equal(moved.status, 200);
  assert.deepEqual(await moved.json(), { ok: true, n: latest().n });
  assert.equal(latest().doc.sections[0].blocks[1].key, key);
  const paragraph = draft.blocksOf(latest().doc).find((block) => block.kind === "passage");
  const refused = await post(`/outer/blocks/${paragraph.key}/move`, "edith", { section: "opening", after: "" }, { json: true });
  assert.equal(refused.status, 422);
  assert.ok((await refused.json()).error);

  sentTo(await post(`/outer/blocks/${key}/nudge`, "edith", { way: "up" }));
  assert.equal(latest().doc.sections[0].blocks[0].key, key);

  // a separation is put after a block, so that what follows is a scroll of its own; no words are suggested for one
  const parted = /^\/outer#block-(b\d+)$/.exec(sentTo(await post("/outer/blocks", "edith", { section: first.key, kind: "break", after: key })))[1];
  assert.deepEqual(latest().doc.sections[0].blocks.slice(0, 2).map((block) => block.kind), ["refrain", "break"]);
  // (the landing page's first section may be a numbered one, or an interlude before the first of them)
  assert.match(latest().summary, /^Added a separation in (?:section 1(?: \([^)]*\))?|the interlude before the first section), after “We keep the fire\./);
  assert.equal((await post("/outer/blocks", "edith", { section: first.key, kind: "break", after: key })).status, 422, "there is one there already");
  assert.equal((await post("/outer/notes", "mira", { on: parted, kind: "suggestion", action: "reword", proposed: "Words." })).status, 422);
  assert.equal((await post(`/outer/blocks/${parted}/edit`, "edith", { kind: "lines", text: "Words." })).status, 422);
  sentTo(await post(`/outer/blocks/${parted}/remove`, "edith"));
  assert.ok(!draft.place(latest().doc, parted));

  // and a fold the same way, so that what follows on the scroll waits to be asked for
  const under = /^\/outer#block-(b\d+)$/.exec(sentTo(await post("/outer/blocks", "edith", { section: first.key, kind: "fold", after: key })))[1];
  assert.deepEqual(latest().doc.sections[0].blocks.slice(0, 2).map((block) => block.kind), ["refrain", "fold"]);
  assert.match(latest().summary, /^Added a fold in (?:section 1(?: \([^)]*\))?|the interlude before the first section), after “We keep the fire\./);
  assert.ok((await (await get("/outer", "mira")).text()).includes("What follows on this scroll waits to be asked for"));
  assert.equal((await post("/outer/blocks", "edith", { section: first.key, kind: "break", after: key })).status, 422, "a separation does not stand beside it");
  const none = await post("/outer/notes", "mira", { on: under, kind: "suggestion", action: "reword", proposed: "Words." });
  assert.equal(none.status, 422);
  assert.ok((await none.text()).includes("A fold says nothing"));
  sentTo(await post(`/outer/blocks/${under}/remove`, "edith"));
  assert.ok(!draft.place(latest().doc, under));

  const before = latest().n;
  sentTo(await post(`/outer/blocks/${key}/remove`, "edith"));
  assert.equal(latest().n, before + 1);
  assert.ok(!draft.place(latest().doc, key));
  // taken out of the draft, it is still in the version before
  assert.ok(draft.place(outerDraft.get(before).doc, key));

  // sections
  const made = /^\/outer#shelf-(s\d+)$/.exec(sentTo(await post("/outer/sections", "edith", { name: "Coda" })))[1];
  sentTo(await post(`/outer/sections/${made}/edit`, "edith", { name: "Envoi" }));
  assert.equal(latest().doc.sections.at(-1).name, "Envoi");
  // how it is read is said in the same form: an interlude, which the page then says it is, and a margin note in it is set aside
  sentTo(await post(`/outer/sections/${made}/edit`, "edith", { name: "Envoi", manner: "interlude" }));
  assert.equal(latest().doc.sections.at(-1).manner, "interlude");
  assert.match(latest().summary, /is now an interlude: it has no number and no heading\.$/);
  const aside = /^\/outer#block-(b\d+)$/.exec(sentTo(await post("/outer/blocks", "edith", { section: made, kind: "note", text: "> Beautiful ideas always win." })))[1];
  const drafted = await (await get("/outer", "edith")).text();
  assert.ok(drafted.includes('<span class="outer-shelf__manner">Interlude</span> Envoi') && /<aside class="outer-said outer-said--note outer-said--full">\s*<p>Beautiful ideas always win\.<\/p>/.test(drafted));
  assert.ok(drafted.includes('<option value="interlude" selected>Interlude</option>'));
  // a form that says nothing of how it is read leaves that as it is; one that asks for what there is not is refused
  const was = latest().n;
  sentTo(await post(`/outer/sections/${made}/edit`, "edith", { name: "Envoi" }));
  assert.deepEqual([latest().n, latest().doc.sections.at(-1).manner], [was, "interlude"]);
  assert.equal((await post(`/outer/sections/${made}/edit`, "edith", { name: "Envoi", manner: "poem" })).status, 422);
  sentTo(await post(`/outer/sections/${made}/edit`, "edith", { name: "Coda", manner: "essay" }));
  assert.deepEqual([latest().n, latest().doc.sections.at(-1).name, latest().doc.sections.at(-1).manner], [was + 1, "Coda", "essay"]);
  assert.match(latest().summary, /^Named .* “Coda” \(it was “Envoi”\)\. .* is now an essay/);
  sentTo(await post(`/outer/sections/${made}/edit`, "edith", { name: "Envoi", manner: "" }));
  assert.ok(!("manner" in latest().doc.sections.at(-1)));
  sentTo(await post(`/outer/blocks/${aside}/remove`, "edith"));
  sentTo(await post(`/outer/sections/${made}/nudge`, "edith", { way: "up" }));
  assert.equal(latest().doc.sections.at(-2).key, made);
  assert.equal((await post(`/outer/sections/${latest().doc.sections[0].key}/remove`, "edith")).status, 422, "a section with blocks in it stays");
  sentTo(await post(`/outer/sections/${made}/remove`, "edith"));
  assert.ok(!latest().doc.sections.some((each) => each.key === made));

  // the versions page lists them all, and a version's page says what it changed
  const history = await (await get("/outer/history", "mira")).text();
  for (let n = 1; n <= latest().n; n++) assert.ok(history.includes(`href="/outer/v/${n}"`), `version ${n} is listed`);
  const shown = await (await get(`/outer/v/${from + 1}`, "mira")).text();
  assert.ok(shown.includes("Reworded “But we are not men.”") && shown.includes("We are their mothers."));
  assert.ok(!shown.includes("/restore"), "a member is not offered going back");
});

test("any member comments and suggests; those who edit take a suggestion up, which makes the change, or turn it down", async () => {
  const line = lineOf();
  const section = latest().doc.sections[0];
  const noteAt = (response) => Number(/^\/outer#note-(\d+)$/.exec(sentTo(response))[1]);
  const notesBefore = count("outer_notes");

  const comment = noteAt(await post("/outer/notes", "mira", { on: line.key, kind: "comment", body: "Should the second line be here at all?" }));
  const whole = noteAt(await post("/outer/notes", "mira", { on: "", kind: "comment", body: "It reads well aloud." }));
  const reword = noteAt(await post("/outer/notes", "mira", { on: line.key, kind: "suggestion", action: "reword", proposed: "But we are not *men*.", body: "One line is enough." }));
  const add = noteAt(await post("/outer/notes", "mira", { on: section.key, kind: "suggestion", action: "add", proposed_kind: "quote", proposed: "“There is a narrow way through.”\n— Paul Atreides", body: "" }));
  const declined = noteAt(await post("/outer/notes", "mira", { on: line.key, kind: "suggestion", action: "reword", proposed: "But we are not them.", body: "" }));
  const versions = count("outer_versions");

  // what cannot be a suggestion is said, and nothing is kept
  for (const fields of [
    { on: line.key, kind: "comment", body: "   " },
    { on: "b9999", kind: "comment", body: "Of nothing." },
    { on: line.key, kind: "suggestion", action: "reword", proposed: line.text },
    { on: line.key, kind: "suggestion", action: "reword", proposed: "" },
    { on: section.key, kind: "suggestion", action: "add", proposed_kind: "lexicon", proposed: "A term and nothing under it" },
    { on: section.key, kind: "suggestion", action: "add", proposed_kind: "poem", proposed: "A kind there is not." },
    { on: "opening", kind: "suggestion", action: "add", proposed_kind: "passage", proposed: "A paragraph on the first page." },
  ])
    assert.equal((await post("/outer/notes", "mira", fields)).status, 422, JSON.stringify(fields));
  assert.equal(count("outer_notes"), notesBefore + 5);

  const seen = await (await get("/outer", "edith")).text();
  for (const said of ["Should the second line be here at all?", "It reads well aloud.", "One line is enough.", "Paul Atreides"]) assert.ok(seen.includes(said), said);
  assert.ok(seen.includes(">Mira</") || seen.includes("Mira"), "whoever said it is named by their first name");
  assert.ok(!seen.includes("Okafor"), "and not by their whole name");

  // a member cannot take a suggestion up or turn it down, their own included
  assert.equal((await post(`/outer/notes/${reword}/settle`, "mira", { to: "accepted" })).status, 403);
  assert.equal((await post(`/outer/notes/${reword}/settle`, "mira", { to: "declined" })).status, 403);
  assert.equal(count("outer_versions"), versions);

  // taken up: the block says what was suggested, as a version that says whose suggestion it was
  assert.equal(sentTo(await post(`/outer/notes/${reword}/settle`, "edith", { to: "accepted" })), `/outer#block-${line.key}`);
  assert.equal(lineOf().text, "But we are not *men*.");
  // (whose it was is said on the pages, and is not written into the version, which goes out to whoever revises the draft)
  assert.equal(latest().summary, "Took up a suggestion. Reworded “But we are not men. We are their mothers.”");
  assert.ok((await (await get(`/outer/v/${latest().n}`, "mira")).text()).includes("It was Mira’s suggestion."));
  assert.ok((await (await get("/outer/history", "mira")).text()).includes("as Mira suggested"));
  assert.deepEqual([outerDraft.notes.byId(reword).outcome, outerDraft.notes.byId(reword).settled_version], ["accepted", latest().n]);

  // something to add goes at the foot of the section it was suggested for
  const to = sentTo(await post(`/outer/notes/${add}/settle`, "edith", { to: "accepted" }));
  const key = /^\/outer#block-(b\d+)$/.exec(to)[1];
  assert.deepEqual([latest().doc.sections[0].blocks.at(-1).key, latest().doc.sections[0].blocks.at(-1).kind], [key, "quote"]);
  assert.equal(count("outer_versions"), versions + 2);

  // turned down, nothing changes; it can be opened again, and what was taken up cannot be undone that way
  sentTo(await post(`/outer/notes/${declined}/settle`, "edith", { to: "declined" }));
  assert.equal(outerDraft.notes.byId(declined).outcome, "declined");
  sentTo(await post(`/outer/notes/${declined}/settle`, "mira", { to: "open" }));
  assert.equal(outerDraft.notes.byId(declined).settled_at, null);
  sentTo(await post(`/outer/notes/${reword}/settle`, "edith", { to: "open" }));
  assert.equal(outerDraft.notes.byId(reword).outcome, "accepted");
  assert.equal(count("outer_versions"), versions + 2);

  // a comment is resolved by whoever made it or one who edits, and not by another member
  const other = users.create({ username: "petra", name: "Petra Vance", role: "member", shell: "core", passwordHash: "x" });
  const token = auth.createSession(other);
  people.petra = { id: other, cookie: `session=${token}`, csrf: auth.findSession(token).csrf };
  assert.equal((await post(`/outer/notes/${comment}/settle`, "petra", { to: "resolved" })).status, 403);
  sentTo(await post(`/outer/notes/${comment}/settle`, "mira", { to: "resolved" }));
  assert.equal(outerDraft.notes.byId(comment).outcome, "resolved");
  assert.equal((await post(`/outer/notes/${comment}/settle`, "edith", { to: "accepted" })).status, 303, "what is dealt with is left as it is");
  assert.equal(outerDraft.notes.byId(comment).outcome, "resolved");

  // deleting is whoever said it, or an admin; what is deleted is hidden, and its row is kept
  assert.equal((await post(`/outer/notes/${whole}/remove`, "petra")).status, 403);
  assert.equal((await post(`/outer/notes/${whole}/remove`, "edith")).status, 403);
  sentTo(await post(`/outer/notes/${whole}/remove`, "mira"));
  sentTo(await post(`/outer/notes/${declined}/remove`, "ada"));
  assert.equal((await post(`/outer/notes/${whole}/remove`, "mira")).status, 404);
  assert.ok(!(await (await get("/outer", "mira")).text()).includes("It reads well aloud."));
  assert.equal(count("outer_notes"), notesBefore + 5);

  // a comment on a block that is later taken out is not lost: it is kept with what is said of the whole
  const orphan = noteAt(await post("/outer/notes", "mira", { on: key, kind: "comment", body: "Whose translation is this?" }));
  sentTo(await post(`/outer/blocks/${key}/remove`, "edith"));
  assert.ok((await (await get("/outer", "mira")).text()).includes("Whose translation is this?"));
  assert.ok(outerDraft.notes.byId(orphan));
});

test("going back, the version the landing page shows, and a revision pasted in are all done from the pages", async () => {
  const from = latest().n;
  assert.equal(sentTo(await post("/outer/v/1/restore", "edith")), "/outer");
  assert.equal(latest().n, from + 1);
  assert.ok(draft.same({ ...latest().doc, next: 0 }, { ...outerDraft.get(1).doc, next: 0 }));
  for (let n = 1; n <= from; n++) assert.ok(outerDraft.get(n), `version ${n} is still there`);

  assert.equal(sentTo(await post(`/outer/v/${from}/publish`, "edith")), `/outer/v/${from}`);
  assert.equal(outerDraft.published().n, from);
  assert.ok((await (await get("/outer", "mira")).text()).includes(`href="/outer/v/${from}"`));

  // as data, for whoever revises it: the document, what is open, what changed since the landing page was written
  const out = await (await get("/outer/draft.json", "mira")).json();
  assert.deepEqual([out.format, out.version.n, out.published.n], [draft.FORMAT, latest().n, from]);
  assert.ok(Array.isArray(out.changes) && Array.isArray(out.notes) && Array.isArray(out.history));
  assert.deepEqual(out.doc, latest().doc);
  const brief = await (await get("/outer/brief.md", "mira")).text();
  assert.ok(brief.includes(`This is version ${latest().n} of the draft`) && brief.includes("## How to read it"));

  // revised and pasted back
  out.doc.sections[0].blocks[0].text += "\nALL of them.";
  const kept = await post("/outer/revise", "edith", { doc: JSON.stringify(out), summary: "A third ALL." });
  assert.equal(sentTo(kept), `/outer/v/${from + 2}`);
  assert.deepEqual([latest().summary, latest().author_name], ["A third ALL.", "Edith Marrow"]);
  // the same again is nothing new; from an older version it is refused unless it is said to keep it; what is not data is said not to be
  assert.equal((await post("/outer/revise", "edith", { doc: JSON.stringify(out) })).status, 200);
  out.doc.sections[0].blocks[0].text += "\nEvery one.";
  const stale = await post("/outer/revise", "edith", { doc: JSON.stringify(out), summary: "" });
  assert.equal(stale.status, 422);
  assert.ok((await stale.text()).includes("keeping it would undo what was changed since"));
  assert.equal((await post("/outer/revise", "edith", { doc: "not data" })).status, 422);
  assert.equal(latest().n, from + 2);
  sentTo(await post("/outer/revise", "edith", { doc: JSON.stringify(out), summary: "", over: "1" }));
  assert.equal(latest().n, from + 3);
});

test("the landing page changed by hand is brought in as the next version, and its blocks keep what was said of them", async () => {
  // the draft as the landing page has it, to begin from
  sentTo(await post("/outer/v/1/restore", "edith"));
  const line = lineOf();
  const note = Number(/note-(\d+)$/.exec(sentTo(await post("/outer/notes", "mira", { on: line.key, kind: "comment", body: "Keep this line as it is." })))[1]);
  const from = latest().n;

  // as it stands it says what the draft says
  const same = await post("/outer/take", "edith");
  assert.equal(same.status, 200);
  assert.ok((await same.text()).includes("Nothing was changed."));
  assert.equal(latest().n, from);

  const source = readFileSync(page, "utf8");
  assert.ok(source.includes("But we are not men."));
  writeFileSync(page, source.replace("But we are not men.", "But we are not yet men."));
  assert.equal(sentTo(await post("/outer/take", "edith")), "/outer");
  assert.equal(latest().n, from + 1);
  assert.match(latest().summary, /^Brought in the landing page as it stands, which differs from version \d+ in 1 place\.$/);
  // the line reworded on the page is the same block, and the comment is still about it
  assert.deepEqual([lineOf().key, lineOf().text], [line.key, "But we are not yet men."]);
  assert.equal(outerDraft.notes.byId(note).block_key, line.key);
  writeFileSync(page, source);
});

test("set to keepers it is there only to those who edit; set to off it is not there, and what it holds is kept", async () => {
  const versions = count("outer_versions");
  const notes = count("outer_notes");

  const keepers = await serve({ OUTER_DESIGN: "keepers" });
  assert.equal((await get("/outer", "mira", keepers)).status, 404);
  assert.equal((await post("/outer/notes", "mira", { on: "", kind: "comment", body: "Not for me." }, { at: keepers })).status, 404);
  for (const who of ["edith", "ada"]) assert.equal((await get("/outer", who, keepers)).status, 200, who);
  assert.ok(!(await (await get("/", "mira", keepers)).text()).includes('href="/outer"'));
  assert.ok((await (await get("/", "edith", keepers)).text()).includes('href="/outer"'));

  const off = await serve({ OUTER_DESIGN: "off" });
  for (const who of ["mira", "edith", "ada"]) {
    assert.equal((await get("/outer", who, off)).status, 404, who);
    assert.equal((await get("/outer/draft.json", who, off)).status, 404, who);
    assert.ok(!(await (await get("/", who, off)).text()).includes('href="/outer"'));
  }
  assert.equal((await post("/outer/take", "ada", {}, { at: off })).status, 404);

  assert.deepEqual([count("outer_versions"), count("outer_notes")], [versions, notes]);
});

/* ---------------------------------------------------------- the command */

const command = (args, { env = {}, input } = {}) =>
  spawnSync(process.execPath, ["bin/outer-site.mjs", ...args], { cwd: SERVER_ROOT, env: { ...process.env, DATA_DIR: scratch, OUTER_PAGE: page, PUBLIC_URL: "", ...env }, input, encoding: "utf8" });

test("the command reads the draft out as a brief and as data, naming no one", () => {
  const brief = command([]);
  assert.equal(brief.status, 0, brief.stderr);
  assert.ok(brief.stdout.startsWith("# The outer site, as drafted in the forum"));
  const data = command(["--json"]);
  assert.equal(data.status, 0, data.stderr);
  const out = JSON.parse(data.stdout);
  assert.equal(out.version.n, latest().n);
  assert.deepEqual(out.doc, latest().doc);
  for (const said of [brief.stdout, data.stdout]) for (const name of ["Ada", "Edith", "Marrow", "Mira", "Okafor", "Petra"]) assert.ok(!said.includes(name), `${name} is not named`);
  assert.ok(brief.stdout.includes(`member ${people.edith.id}`));

  const wrong = command(["frob"]);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /There is no command frob/);
  assert.equal(command(["apply", "--nonsense"]).status, 1);
});

test("the command writes a version into a page, says first what that would change, and will not write over what was changed by hand", () => {
  const copy = join(scratch, "copy.html");
  copyFileSync(given, copy);
  const original = readFileSync(copy, "utf8");
  const n = latest().n;

  // looking changes nothing
  const looked = command(["check", "--page", copy]);
  assert.equal(looked.status, 0, looked.stderr);
  assert.match(looked.stdout, /differs from it in \d+ places?/);
  assert.ok(looked.stdout.includes("Nothing was written."));
  assert.equal(readFileSync(copy, "utf8"), original);

  const wrote = command(["apply", "--page", copy]);
  assert.equal(wrote.status, 0, wrote.stderr);
  const written = readFileSync(copy, "utf8");
  assert.ok(written.includes(`<!-- draft:sections version ${n} -->`) && written.includes("But we are not yet men."));
  assert.deepEqual(draft.rekey(onPage.read(written).doc, latest().doc), latest().doc);
  // nothing of the page outside the draft's two parts was touched
  assert.equal(written.slice(0, written.indexOf("<!-- draft:opening -->")), original.slice(0, original.indexOf("<!-- draft:opening -->")));
  assert.equal(written.slice(written.indexOf("<!-- /draft:sections -->")), original.slice(original.indexOf("<!-- /draft:sections -->")));
  // written again there is nothing to write
  const again = command(["apply", "--page", copy]);
  assert.ok(again.stdout.includes("Nothing was written."));
  assert.equal(readFileSync(copy, "utf8"), written);

  // an earlier version, by its number
  assert.equal(command(["apply", "--page", copy, "--version", "1"]).status, 0);
  assert.ok(readFileSync(copy, "utf8").includes("<!-- draft:sections version 1 -->") && readFileSync(copy, "utf8").includes("But we are not men."));
  assert.equal(command(["apply", "--page", copy, "--version", "999"]).status, 1);

  // changed by hand to say what no version says: refused, and the hand's words are still there
  const byHand = readFileSync(copy, "utf8").replace("But we are not men.", "But we are not men, nor were we ever.");
  writeFileSync(copy, byHand);
  const refused = command(["apply", "--page", copy]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /changed by hand since it was brought in/);
  assert.equal(readFileSync(copy, "utf8"), byHand);
  // brought in, it is a version, and then the page can be written
  const versions = count("outer_versions");
  const taken = command(["take", "--page", copy, "--as", "a test"]);
  assert.equal(taken.status, 0, taken.stderr);
  assert.equal(count("outer_versions"), versions + 1);
  assert.equal(latest().made_by, "a test");
  assert.equal(lineOf().text, "But we are not men, nor were we ever.");
  assert.equal(command(["apply", "--page", copy]).status, 0);
  assert.ok(readFileSync(copy, "utf8").includes(`<!-- draft:sections version ${latest().n} -->`));
});

test("the command takes a revision back and notes what the landing page shows; with a file it needs no database", () => {
  const out = JSON.parse(command(["--json"]).stdout);
  const file = join(scratch, "revised.json");
  out.doc.sections[0].blocks.push({ kind: "lines", text: "Keep the fire." });
  writeFileSync(file, JSON.stringify(out));
  const n = latest().n;

  const kept = command(["revise", file, "--summary", "A line to close the first section.", "--by", "edith"]);
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(kept.stdout.trim(), `Version ${n + 1}. A line to close the first section.`);
  assert.deepEqual([latest().n, latest().author_name, latest().made_by], [n + 1, "Edith Marrow", null]);
  // the same again, from standard input, is nothing new; a member there is not is said not to be
  const again = command(["revise", "-"], { input: JSON.stringify(out) });
  assert.equal(again.status, 0, again.stderr);
  assert.ok(again.stdout.includes("Nothing was kept."));
  assert.equal(command(["revise", file, "--by", "nobody"]).status, 1);
  assert.equal(command(["revise", join(scratch, "none.json")]).status, 1);
  // revised from a version that is no longer the latest
  out.doc.sections[0].blocks.pop();
  out.doc.sections[0].blocks.pop();
  writeFileSync(file, JSON.stringify(out));
  const stale = command(["revise", file]);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /keeping it would undo what was changed since/);
  assert.equal(latest().n, n + 1);

  const noted = command(["published", String(n + 1), "--by", "ada"]);
  assert.equal(noted.status, 0, noted.stderr);
  assert.equal(outerDraft.published().n, n + 1);
  assert.equal(command(["published", "9999"]).status, 1);
  assert.equal(command(["published", "soon"]).status, 1);

  // from a file alone: on a machine with the repository and no forum, where no database is made
  const nowhere = join(scratch, "no-forum-here");
  const copy = join(scratch, "copy2.html");
  copyFileSync(given, copy);
  const whole = join(scratch, "whole.json");
  writeFileSync(whole, command(["--json"]).stdout);
  const wrote = command(["apply", whole, "--page", copy], { env: { DATA_DIR: nowhere } });
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.ok(readFileSync(copy, "utf8").includes(`<!-- draft:sections version ${n + 1} -->`) && readFileSync(copy, "utf8").includes("Keep the fire."));
  // a document that was revised after it was handed out is no version, and the page does not say it is one
  writeFileSync(file, JSON.stringify({ ...out, version: { ...out.version } }));
  copyFileSync(given, copy);
  const revised = command(["apply", file, "--page", copy], { env: { DATA_DIR: nowhere } });
  assert.equal(revised.status, 0, revised.stderr);
  assert.ok(revised.stdout.includes("so the page will not say a version"));
  assert.ok(readFileSync(copy, "utf8").includes("<!-- draft:sections -->"));
  assert.ok(!existsSync(join(nowhere, "gesserit.db")), "no database was opened");
});
