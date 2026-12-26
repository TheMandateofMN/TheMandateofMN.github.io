/*
 * Bringing a forum's database up to date takes nothing away from it. This
 * makes a database as it stood before each of the latest steps, with pieces
 * and members in it, lets the forum bring it up to date, and holds every row
 * to what it was but for what that step says it changes.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = mkdtempSync(join(tmpdir(), "gesserit-migrate-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** runs a little of the forum's own code against the scratch database, as a program of its own, and gives back what it printed */
const forum = (code) =>
  execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: SERVER_ROOT,
    env: { ...process.env, DATA_DIR: scratch },
    encoding: "utf8",
  });

/** every row of every table, by table: the rows of each in one order, whatever order they are kept in */
function everything(db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const inOrder = (rows) => rows.map((row) => JSON.stringify(row, (_, value) => (typeof value === "bigint" ? String(value) : ArrayBuffer.isView(value) ? Buffer.from(value).toString("hex") : value))).sort();
  return Object.fromEntries(tables.map(({ name }) => [name, inOrder(db.prepare(`SELECT * FROM "${name}"`).all())]));
}

/**
 * Puts a database made today back to how one stood before the nineteenth step, which added to
 * pieces their layer and their shape on the corpus and to members their place in the list.
 * (Only ever done here, to a scratch database: the forum itself never takes a column away.)
 */
function beforeTheNineteenth(db) {
  db.exec("ALTER TABLE posts DROP COLUMN layer");
  db.exec("ALTER TABLE posts DROP COLUMN corpus_w");
  db.exec("ALTER TABLE users DROP COLUMN position");
}

/**
 * And back to how one stood before the twentieth, which added the table the stream of thought
 * is kept in. (Here only, as above.)
 */
function beforeTheTwentieth(db) {
  beforeTheTwentyFirst(db);
  db.exec("DROP TABLE thoughts");
}

/**
 * And back to how one stood before the twenty-first and the twenty-second, which made the roles a
 * list that is kept, added what is noted of a member and what members say under a thought, and
 * gave a thought where it came from. (Here only, as above.)
 */
function beforeTheTwentyFirst(db) {
  beforeTheTwentyThird(db);
  for (const table of LATER) db.exec(`DROP TABLE IF EXISTS ${table}`);
  const columns = db.prepare(`PRAGMA table_info("thoughts")`).all().map((column) => column.name);
  if (columns.includes("origin")) db.exec("ALTER TABLE thoughts DROP COLUMN origin");
}

/**
 * And back to how one stood before the twenty-third, the twenty-fourth and the twenty-fifth, which
 * let a piece be said to need review, added what those who edit say to one another about a piece,
 * and added what is kept of the house. (Here only, as above.)
 */
function beforeTheTwentyThird(db) {
  beforeTheTwentySixth(db);
  for (const table of NEWER) db.exec(`DROP TABLE IF EXISTS ${table}`);
  const columns = db.prepare(`PRAGMA table_info("posts")`).all().map((column) => column.name);
  if (columns.includes("review")) db.exec("ALTER TABLE posts DROP COLUMN review");
}

/**
 * And back to how one stood before the twenty-sixth, which added to a piece who is to review it and
 * the text of a work, to an entry of the calendar when it ends and how often a custom one comes
 * round, to a room whether whoever is in it is a guest, and the table of the papers sent up.
 * (Here only, as above.)
 */
function beforeTheTwentySixth(db) {
  beforeTheTwentyEighth(db);
  for (const table of NEWEST) db.exec(`DROP TABLE IF EXISTS ${table}`);
  for (const [table, added] of Object.entries(ADDED)) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
    for (const column of added) if (columns.includes(column)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

/**
 * And back to how one stood before the twenty-eighth, which added to a piece how its title is marked
 * in the list of every piece and what is noted of it there, and to a work where else it is to be
 * found. (Here only, as above.)
 */
function beforeTheTwentyEighth(db) {
  beforeTheTwentyNinth(db);
  const columns = db.prepare(`PRAGMA table_info("posts")`).all().map((column) => column.name);
  for (const column of MARKS) if (columns.includes(column)) db.exec(`ALTER TABLE posts DROP COLUMN ${column}`);
}

/* what the twenty-eighth step added to a piece */
const MARKS = ["struck", "highlit", "note", "more_links"];

/**
 * And back to how one stood before the twenty-ninth and the thirtieth, which added to a piece when
 * it was moved to the foundations and the text it had until then, and to a comment of those who
 * edit when it was last reworded and what it said before. (Here only, as above.)
 */
function beforeTheTwentyNinth(db) {
  beforeTheThirtyFirst(db);
  for (const [table, added] of Object.entries(MOVES)) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
    for (const column of added) if (columns.includes(column)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

/* what the twenty-ninth and the thirtieth steps added, by table */
const MOVES = { posts: ["moved_at", "text_before"], post_comments: ["edited_at", "said_before"] };

/**
 * And back to how one stood before the thirty-first, which added to a work whether it is one of the
 * founding texts. (Here only, as above.)
 */
function beforeTheThirtyFirst(db) {
  beforeTheThirtySecond(db);
  const columns = db.prepare(`PRAGMA table_info("posts")`).all().map((column) => column.name);
  for (const column of FOUNDING) if (columns.includes(column)) db.exec(`ALTER TABLE posts DROP COLUMN ${column}`);
}

/* what the thirty-first step added to a piece */
const FOUNDING = ["foundational"];

/**
 * And back to how one stood before the thirty-second, which added to a work where it stands in the
 * order the founding texts are read in. (Here only, as above.)
 */
function beforeTheThirtySecond(db) {
  beforeTheThirtyThird(db);
  const columns = db.prepare(`PRAGMA table_info("posts")`).all().map((column) => column.name);
  for (const column of READING) if (columns.includes(column)) db.exec(`ALTER TABLE posts DROP COLUMN ${column}`);
}

/* what the thirty-second step added to a piece */
const READING = ["reading"];

/**
 * And back to how one stood before the thirty-third, which added the draft of the outer site and
 * what is said of it. (Here only, as above: the forum itself never takes a table away.)
 */
function beforeTheThirtyThird(db) {
  beforeTheThirtyFourth(db);
  for (const table of DRAFT) db.exec(`DROP TABLE IF EXISTS ${table}`);
}

/* the tables the thirty-third step added */
const DRAFT = ["outer_notes", "outer_versions"];

/**
 * And back to how one stood before the thirty-fourth, which added the two layers of the inner
 * site: which of them a member is of and whether they are the Mentat, which of them someone
 * invited is to be of, what is released from one layer to the next, and what is said in the
 * middle shell. (Here only, as above: the forum itself never takes a table or a column away.)
 */
function beforeTheThirtyFourth(db) {
  for (const table of SHELLS) db.exec(`DROP TABLE IF EXISTS ${table}`);
  for (const [table, added] of Object.entries(SHELL_COLUMNS)) {
    const columns = db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
    for (const column of added) if (columns.includes(column)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }
}

/* the tables the thirty-fourth step added (those that hang from another first), and what it added to the tables there were */
const SHELLS = ["middle_comments", "release_answers", "releases"];
const SHELL_COLUMNS = { users: ["shell", "mentat"], contacts: ["shell"] };

/** what everything() gives, as it was before the thirty-fourth step: without its tables, and without what it added to a row */
const beforeShells = (all) => {
  const rest = Object.fromEntries(Object.entries(all).filter(([table]) => !SHELLS.includes(table)));
  for (const [table, added] of Object.entries(SHELL_COLUMNS)) {
    if (!(table in rest)) continue;
    rest[table] = rest[table].map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => !added.includes(column))))).sort();
  }
  return rest;
};

/** what everything() gives, without the tables the thirty-third step added, and as it was before the step after it */
const beforeDraft = (all) => Object.fromEntries(Object.entries(beforeShells(all)).filter(([table]) => !DRAFT.includes(table)));

/** what everything() gives, with every piece as it was before the thirty-second step */
const beforeReading = (all, kept = beforeDraft(all)) => ({
  ...kept,
  posts: kept.posts.map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => !READING.includes(column))))),
});

/** what everything() gives, with every piece as it was before the thirty-first step */
const beforeFounding = (all) => {
  const kept = beforeReading(all);
  return {
    ...kept,
    posts: kept.posts.map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => !FOUNDING.includes(column))))),
  };
};

/** what everything() gives, with every piece and every comment as it was before the twenty-ninth and the thirtieth steps */
const beforeMoves = (all) => {
  const rest = beforeFounding(all);
  for (const [table, added] of Object.entries(MOVES)) {
    if (!(table in rest)) continue;
    rest[table] = rest[table].map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => !added.includes(column)))));
  }
  return rest;
};

/** what everything() gives, with every piece as it was before the twenty-eighth step */
const beforeMarks = (all) => {
  const kept = beforeMoves(all);
  return {
    ...kept,
    posts: kept.posts.map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => !MARKS.includes(column))))),
  };
};

/* the tables the twenty-first and twenty-second steps added, those the twenty-fourth and twenty-fifth did, and the one the twenty-sixth did */
const LATER = ["thought_replies", "member_notes", "roles"];
const NEWER = ["post_comments", "house_events", "house_board", "house_rooms"];
const NEWEST = ["documents"];
/* and what the twenty-sixth added to the tables there were */
const ADDED = {
  posts: ["reviewer", "work_text"],
  house_events: ["end_time", "repeat_every", "repeat_unit"],
  house_rooms: ["guest"],
};

/** what everything() gives, as it was before the twenty-sixth step: without its table, and without what it added to a row */
const beforePapers = (kept) => {
  const rest = beforeMarks(kept);
  for (const table of NEWEST) delete rest[table];
  for (const [table, added] of Object.entries(ADDED)) {
    if (!(table in rest)) continue;
    rest[table] = rest[table].map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => !added.includes(column)))));
  }
  return rest;
};

/** what everything() gives, with every piece as it was before the twenty-third step said whether it waits to be reviewed */
const beforeReview = (all) => {
  const kept = beforePapers(all);
  return {
    ...kept,
    posts: kept.posts.map((row) => JSON.parse(row)).map(({ review: _review, ...rest }) => JSON.stringify(rest)),
  };
};

/** what everything() gives, without the tables the twentieth step and those after it added, and without what the twenty-third added to a piece */
const beforeThoughts = (kept) => {
  const { thoughts: _thoughts, thought_replies: _replies, member_notes: _notes, roles: _roles, ...rest } = beforeReview(kept);
  for (const table of NEWER) delete rest[table];
  return rest;
};

/** the rows of a table as kept by everything(), read back, by id; and the pieces and the members without what the nineteenth step added to each */
const rowsOf = (kept) => kept.map((row) => JSON.parse(row)).sort((a, b) => a.id - b.id);
const piecesBefore = (kept) => rowsOf(kept).map(({ layer: _layer, corpus_w: _w, ...rest }) => rest);
const membersBefore = (kept) => rowsOf(kept).map(({ position: _position, ...rest }) => rest);

test("the eighteenth step marks what is published as completed and pins the piece the corpus was drawn around, and changes nothing else", () => {
  // a forum with a keeper and a member, and pieces at every stage, made by the forum itself
  const ids = JSON.parse(
    forum(`
      const { posts, users } = await import("./src/db.mjs");
      const keeper = users.create({ username: "lillian", name: "Lillian Tern", role: "admin", passwordHash: "x" });
      const member = users.create({ username: "mira", name: "Mira Okafor", role: "admin", passwordHash: "x" });
      users.setMain(keeper);
      const write = (fields) => posts.create({ authorId: keeper, ...fields });
      const first = write({ title: "The first of the canon", body: "Where it began.", status: "published" });
      const second = write({ title: "The second", body: "What followed.", status: "published" });
      const begun = write({ title: "Begun", body: "Half of it.", status: "draft" });
      const bare = write({ title: "Only a title", body: "", status: "draft", stage: "not-started" });
      const hers = posts.create({ authorId: member, title: "Another's, and earlier in no way", body: "By someone else.", status: "published" });
      const work = write({ title: "A book", body: "An annotation.", status: "published", work: { creator: "Someone", medium: "Essay", link: null } });
      posts.curate(second, { annotation: "Said of the second.", showTell: true, missionaria: true });
      console.log(JSON.stringify({ first, second, begun, bare, hers, work }));
    `)
  );

  // put back to how it stood before the step: what was published was said to be in progress, and no centre was chosen
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 18);
  db.exec("UPDATE posts SET stage = 'in-progress' WHERE status = 'published'");
  db.exec("DELETE FROM settings WHERE key = 'corpus_centre'");
  db.exec("PRAGMA user_version = 17");
  beforeTheNineteenth(db);
  beforeTheTwentieth(db);
  const before = everything(db);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));

  const after = beforeThoughts(everything(new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true })));
  // no table is gone, and none has lost a row
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const table of Object.keys(before)) assert.ok(after[table].length >= before[table].length, `${table} has every row it had`);

  // of the pieces, only how far along the published ones are said to be has changed
  const rows = (kept) => kept.map((row) => JSON.parse(row)).sort((a, b) => a.id - b.id);
  const stage = Object.fromEntries(rows(after.posts).map((post) => [post.id, post.stage]));
  assert.deepEqual(
    [stage[ids.first], stage[ids.second], stage[ids.hers], stage[ids.work], stage[ids.begun], stage[ids.bare]],
    ["finished", "finished", "finished", "finished", "in-progress", "not-started"]
  );
  const but = (kept) => piecesBefore(kept).map(({ stage: _, ...rest }) => rest);
  assert.deepEqual(but(after.posts), but(before.posts), "every title, text, mark and date of every piece is as it was");

  // the earliest of the canon, which the corpus was drawn around unasked, is written down as pinned; no other setting changed
  const settings = (kept) => Object.fromEntries(kept.map((row) => JSON.parse(row)).map((row) => [row.key, row.value]));
  assert.deepEqual(settings(after.settings), { ...settings(before.settings), corpus_centre: String(ids.first) });

  // and everything else the forum holds is exactly as it was (the members but for their place in the list, which a later step gives them)
  for (const table of Object.keys(before)) {
    if (table === "posts" || table === "settings") continue;
    if (table === "users") assert.deepEqual(membersBefore(after.users), membersBefore(before.users), table);
    else assert.deepEqual(after[table], before[table], table);
  }
});

test("a centre that was already chosen is left as it is", () => {
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const second = db.prepare("SELECT id FROM posts WHERE title = 'The second'").get().id;
  db.prepare("INSERT INTO settings (key, value) VALUES ('corpus_centre', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(second));
  db.exec("PRAGMA user_version = 17");
  beforeTheNineteenth(db);
  beforeTheTwentieth(db);
  db.close();
  forum(`await import("./src/db.mjs");`);
  const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
  assert.equal(now.prepare("SELECT value FROM settings WHERE key = 'corpus_centre'").get().value, String(second));
  now.close();
});

test("the nineteenth step gives every piece its layer and every member a place in the list, and changes nothing else", () => {
  // more of what a forum holds: members who came in no order of the alphabet, one of them removed, and a piece set by hand on the corpus
  const ids = JSON.parse(
    forum(`
      const { posts, users } = await import("./src/db.mjs");
      const zed = users.create({ username: "zed", name: "Zed Arkwright", passwordHash: "x" });
      const abe = users.create({ username: "abe", name: "abe lowercase", passwordHash: "x" });
      const gone = users.create({ username: "gone", name: "Aaron Gone", passwordHash: "x" });
      users.setActive(gone, false);
      const placed = posts.create({ authorId: zed, title: "Set by hand", body: "Where its keeper put it.", status: "published" });
      posts.place([{ id: placed, x: -120.5, y: 64 }]);
      console.log(JSON.stringify({ zed, abe, gone, placed }));
    `)
  );

  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 19);
  db.exec("PRAGMA user_version = 18");
  beforeTheNineteenth(db);
  beforeTheTwentieth(db);
  const columns = (table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
  for (const gone of ["layer", "corpus_w"]) assert.ok(!columns("posts").includes(gone), gone);
  assert.ok(!columns("users").includes("position"));
  const before = everything(db);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return beforeThoughts(everything(now));
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table is gone, none has lost or gained a row, and every table but the two the step adds to is exactly as it was
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const table of Object.keys(before)) {
    assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
    if (table !== "posts" && table !== "users") assert.deepEqual(after[table], before[table], table);
  }
  // every piece is what it was, to the letter: its text, its marks, its place in Editorial and on the corpus
  assert.deepEqual(piecesBefore(after.posts), rowsOf(before.posts), "nothing of any piece has changed");
  assert.ok(rowsOf(before.posts).length >= 7);
  // what it gained: a work made elsewhere is of the foundations and what is written here of the apocrypha, as each was; and no shape yet
  for (const post of rowsOf(after.posts)) {
    assert.equal(post.layer, post.kind === "work" ? "foundations" : "apocrypha", post.title);
    assert.equal(post.corpus_w, null, post.title);
  }
  assert.ok(rowsOf(after.posts).some((post) => post.layer === "foundations") && rowsOf(after.posts).some((post) => post.layer === "apocrypha"));
  const placed = rowsOf(after.posts).find((post) => post.id === ids.placed);
  assert.deepEqual([placed.corpus_x, placed.corpus_y], [-120.5, 64], "a title set by hand is where it was set");

  // every member is who they were: their name, what they sign in with, their password, whether they can sign in
  assert.deepEqual(membersBefore(after.users), rowsOf(before.users), "nothing of any member has changed");
  // what they gained is a place, each their own, in the order they were listed in until now: those who can sign in, by name
  // however it is capitalised, and then those removed
  const members = rowsOf(after.users).sort((a, b) => a.position - b.position);
  assert.deepEqual(members.map((member) => member.position), members.map((_, i) => i + 1));
  assert.deepEqual(members.map((member) => member.name), ["abe lowercase", "Lillian Tern", "Mira Okafor", "Zed Arkwright", "Aaron Gone"]);

  // started again, the forum changes nothing: the step is taken once
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // and what its keepers do afterwards is not undone by another start: the order of the members, a piece's layer, a title's shape
  forum(`
    const { posts, users } = await import("./src/db.mjs");
    users.arrange([${ids.zed}, ${ids.abe}]);
    posts.curate(${ids.placed}, { layer: "foundations" });
    posts.shape([{ id: ${ids.placed}, w: 14 }]);
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  const now = rowsOf(kept.posts).find((post) => post.id === ids.placed);
  assert.deepEqual([now.layer, now.corpus_w, now.corpus_x, now.corpus_y], ["foundations", 14, -120.5, 64]);
  const order = Object.fromEntries(rowsOf(kept.users).map((member) => [member.id, member.position]));
  assert.deepEqual([order[ids.zed], order[ids.abe]], [1, 2]);
});

test("the twentieth step begins the stream of thought with what is remembered of what was sent, and changes nothing else", () => {
  // what a forum that has been sending holds: chats, things sent to them, how each went, and the files that went with them
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 20);
  const keeper = db.prepare("SELECT id FROM users WHERE username = 'lillian'").get().id;
  const chat = (platform, name, position) =>
    Number(
      db
        .prepare("INSERT INTO outside_chats (platform, address, name, position, created_at) VALUES (?, ?, ?, ?, '2026-11-01T09:00:00.000Z')")
        .run(platform, `${name}-address`, name, position).lastInsertRowid
    );
  const signal = chat("signal", "HAREM CHIC", 1);
  const whatsapp = chat("whatsapp", "EVOANTHRO SUPPORT GROUP", 2);
  const sent = (userId, body, at) => Number(db.prepare("INSERT INTO dispatches (user_id, body, created_at) VALUES (?, ?, ?)").run(userId, body, at).lastInsertRowid);
  const went = db.prepare("INSERT INTO deliveries (dispatch_id, chat_id, chat_name, platform, state, detail, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const file = db.prepare("INSERT INTO dispatch_files (dispatch_id, user_id, name, folder, removed_at, created_at, type, bytes) VALUES (?, ?, ?, ?, ?, ?, 'image/png', 68)");

  const first = sent(keeper, "Anisogamy is not a metaphor.\n\nIt's typed as it's typed.", "2026-11-02T10:00:00.000Z");
  went.run(first, signal, "HAREM CHIC", "signal", "sent", null, "2026-11-02T10:00:02.000Z");
  went.run(first, whatsapp, "EVOANTHRO SUPPORT GROUP", "whatsapp", "sent", null, "2026-11-02T10:00:03.000Z");
  // one with files and no words, which went to one chat and not to the other
  const second = sent(keeper, "", "2026-11-03T11:00:00.000Z");
  went.run(second, whatsapp, "EVOANTHRO SUPPORT GROUP", "whatsapp", "failed", "rate-overlimit for …", "2026-11-03T11:00:04.000Z");
  file.run(second, keeper, "a photo.jpg", "folder-1", "2026-11-03T11:00:05.000Z", "2026-11-03T10:59:00.000Z");
  file.run(second, keeper, 'the "paper".pdf', "folder-2", null, "2026-11-03T10:59:30.000Z");
  // one sent to a chat that has since been taken off the list, by someone who is no longer a member
  const third = sent(null, "To a chat there no longer is.", "2026-11-04T12:00:00.000Z");
  went.run(third, null, "A chat since removed", "signal", "sent", null, "2026-11-04T12:00:01.000Z");
  // and a file sent up and never sent, which belongs to nothing
  file.run(null, keeper, "thought better of.png", "folder-3", null, "2026-11-04T12:30:00.000Z");

  db.exec("PRAGMA user_version = 19");
  beforeTheTwentieth(db);
  const before = everything(db);
  assert.ok(!("thoughts" in before));
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // one table more, and every table there was is exactly as it was, to the row: what was sent, how it went, its files
  assert.deepEqual(Object.keys(after), [...Object.keys(before), "thoughts", ...LATER, ...NEWER, ...NEWEST, ...DRAFT, ...SHELLS].sort());
  assert.deepEqual(beforeThoughts(after), before);
  for (const table of ["dispatches", "deliveries", "dispatch_files", "outside_chats"]) assert.ok(before[table].length > 0, table);

  // the stream begins with each thing that was sent, the oldest first: its words and its date, the names of its files, the chats it was for
  const stream = rowsOf(after.thoughts).map((thought) => ({ ...thought, files: JSON.parse(thought.files), sent_to: JSON.parse(thought.sent_to) }));
  assert.deepEqual(
    stream.map(({ id: _id, origin: _origin, ...rest }) => rest),
    [
      {
        user_id: keeper,
        body: "Anisogamy is not a metaphor.\n\nIt's typed as it's typed.",
        files: [],
        sent_to: [{ name: "HAREM CHIC", platform: "signal" }, { name: "EVOANTHRO SUPPORT GROUP", platform: "whatsapp" }],
        dispatch_id: first,
        created_at: "2026-11-02T10:00:00.000Z",
      },
      {
        user_id: keeper,
        body: "",
        files: ["a photo.jpg", 'the "paper".pdf'],
        sent_to: [{ name: "EVOANTHRO SUPPORT GROUP", platform: "whatsapp" }],
        dispatch_id: second,
        created_at: "2026-11-03T11:00:00.000Z",
      },
      {
        user_id: null,
        body: "To a chat there no longer is.",
        files: [],
        sent_to: [{ name: "A chat since removed", platform: "signal" }],
        dispatch_id: third,
        created_at: "2026-11-04T12:00:00.000Z",
      },
    ]
  );
  assert.deepEqual(stream.map((thought) => thought.id), [...stream.map((thought) => thought.id)].sort((a, b) => a - b));

  // started again, the forum changes nothing: the stream is begun once, and not begun again
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // so a thought its keeper forgets stays forgotten, and one written since stays, whatever is still remembered of what was sent
  forum(`
    const { thoughts } = await import("./src/stream.mjs");
    thoughts.remove(${stream[1].id});
    thoughts.keep({ userId: ${keeper}, body: "Written since.", chats: [{ name: "HAREM CHIC", platform: "signal", address: "not kept" }] });
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  assert.deepEqual(rowsOf(kept.thoughts).map((thought) => thought.body), [stream[0].body, stream[2].body, "Written since."]);
  assert.equal(rowsOf(kept.thoughts).at(-1).sent_to, JSON.stringify([{ name: "HAREM CHIC", platform: "signal" }]));
  // forgetting a thought took nothing else with it
  assert.deepEqual(beforeThoughts(kept), before);
});

test("the twenty-first and twenty-second steps make the roles a list that is kept and let the stream be answered, and change nothing else", () => {
  // what a forum holds of roles: some of the three it began with, and others that were typed, for members and for someone invited
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 22);
  db.exec("UPDATE users SET title = 'Sister (QUB)' WHERE username = 'mira'");
  db.exec("UPDATE users SET title = 'Scribe' WHERE username = 'zed'");
  db.exec("UPDATE users SET title = 'archivist' WHERE username = 'abe'");
  db.prepare("INSERT INTO contacts (position, name, title, created_at) VALUES (1, 'Someone Invited', 'Archivist', '2026-11-05T09:00:00.000Z')").run();
  db.prepare("INSERT INTO contacts (position, name, title, created_at) VALUES (2, 'Another Invited', 'Novice', '2026-11-05T09:01:00.000Z')").run();
  db.exec("PRAGMA user_version = 20");
  beforeTheTwentyFirst(db);
  const before = everything(db);
  for (const table of LATER) assert.ok(!(table in before), table);
  assert.ok(before.thoughts.length > 0 && before.users.length > 0 && before.contacts.length > 0);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // three tables more, and every table there was is exactly as it was, to the row: every member and their role, everyone invited
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...LATER, ...NEWER, ...NEWEST, ...DRAFT, ...SHELLS].sort());
  for (const table of Object.keys(before)) if (table !== "thoughts") assert.deepEqual(beforeReview(after)[table], before[table], table);
  // a thought is what it was, and is said to have come from nowhere else
  assert.deepEqual(rowsOf(after.thoughts).map(({ origin: _origin, ...rest }) => rest), rowsOf(before.thoughts));
  assert.ok(rowsOf(after.thoughts).every((thought) => thought.origin === null));

  // the roles begin as they were offered: the three the forum began with, and after them every other that anyone has, once each
  // however it is capitalised, by the alphabet
  const roles = rowsOf(after.roles).sort((a, b) => a.position - b.position).map((role) => role.name);
  assert.deepEqual(roles.slice(0, 3), ["Reverend Mother", "Sister (QUB)", "Outer Party"]);
  assert.deepEqual(roles.slice(3).map((role) => role.toLowerCase()), ["archivist", "novice", "scribe"]);
  // and nothing has been noted of anyone, or said under any thought
  assert.deepEqual([after.member_notes, after.thought_replies], [[], []]);

  // started again, the forum changes nothing: the list is begun once
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // so a role its keeper deletes stays deleted, and one renamed stays renamed, for everyone who had it
  forum(`
    const { db } = await import("./src/db.mjs");
    const { removeRole, renameRole } = await import("./src/roles.mjs");
    const id = (name) => db.prepare("SELECT id FROM roles WHERE name = ?").get(name).id;
    removeRole(id("Outer Party"));
    renameRole(id("Scribe"), "Amanuensis");
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  const names = rowsOf(kept.roles).map((role) => role.name);
  assert.ok(!names.includes("Outer Party") && !names.includes("Scribe") && names.includes("Amanuensis"));
  assert.equal(rowsOf(kept.users).find((member) => member.username === "zed").title, "Amanuensis");
  assert.equal(rowsOf(kept.users).find((member) => member.username === "mira").title, "Sister (QUB)");
});

test("the twenty-third, twenty-fourth and twenty-fifth steps let a piece wait for review, be commented on by those who edit, and keep the house, and change nothing else", () => {
  // everything the forum holds by now: pieces at every stage, members, roles, the stream, what was sent
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 25);
  db.exec("PRAGMA user_version = 22");
  beforeTheTwentyThird(db);
  assert.ok(!db.prepare(`PRAGMA table_info("posts")`).all().some((column) => column.name === "review"));
  const before = everything(db);
  for (const table of NEWER) assert.ok(!(table in before), table);
  for (const table of ["posts", "users", "roles", "thoughts", "settings"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // four tables more (and the one a later step adds), each empty: nothing is put in them by the forum, no comment, no room, no name and no sum
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...NEWER, ...NEWEST, ...DRAFT, ...SHELLS].sort());
  for (const table of [...NEWER, ...NEWEST]) assert.deepEqual(after[table], [], table);
  // every table there was is exactly as it was, to the row; a piece is what it was, and none is said to wait for review
  for (const table of Object.keys(before)) assert.deepEqual(beforeReview(after)[table], before[table], table);
  assert.ok(rowsOf(after.posts).every((post) => post.review === 0));
  const stages = (kept) => rowsOf(kept).map((post) => [post.id, post.stage]);
  assert.deepEqual(stages(after.posts), stages(before.posts), "how far along each piece is said to be is what it was");

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // and what is done afterwards is kept through another start: a piece that waits, a comment on it, and what is kept of the house
  const piece = rowsOf(after.posts).find((post) => post.kind !== "work").id;
  const someone = rowsOf(after.users)[0].id;
  forum(`
    const { posts, remarks } = await import("./src/db.mjs");
    const { board, events, rooms } = await import("./src/house.mjs");
    posts.setStage(${piece}, "needs-review");
    remarks.add({ postId: ${piece}, userId: ${someone}, quote: "a passage", body: "Is this so?" });
    events.add({ title: "The bins go out", day: "2026-12-01", kind: "trash", repeats: "weekly", by: ${someone} });
    board.add({ kind: "mail", tag: "Someone", body: "A parcel", by: ${someone} });
    rooms.update(rooms.add({ floor: "lower", name: "A room" }), { name: "A room", residents: "Someone, A Guest*", rent: 50000, utilities: null, notes: "" });
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  const waits = rowsOf(kept.posts).find((post) => post.id === piece);
  assert.deepEqual([waits.stage, waits.review], ["drafted", 1], "a piece that needs review is kept as drafted, with a mark that it waits");
  assert.deepEqual(NEWER.map((table) => kept[table].length), [1, 1, 1, 1]);
  assert.deepEqual(
    rowsOf(kept.house_rooms).map(({ floor, name, residents, rent, utilities }) => ({ floor, name, residents, rent, utilities })),
    [{ floor: "lower", name: "A room", residents: "Someone, A Guest*", rent: 50000, utilities: null }]
  );
});

test("the twenty-sixth step adds who reviews a piece, the text and the paper of a work, when an entry ends, and whether a room has a guest, and changes nothing else", () => {
  // everything the forum holds by now, the house among it: an entry of the calendar, something on the board, a room with someone in it
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 26);
  db.exec("PRAGMA user_version = 25");
  beforeTheTwentySixth(db);
  const columns = (table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
  for (const [table, added] of Object.entries(ADDED)) for (const column of added) assert.ok(!columns(table).includes(column), `${table}.${column}`);
  const before = everything(db);
  for (const table of NEWEST) assert.ok(!(table in before), table);
  for (const table of ["posts", "users", "roles", "thoughts", "settings", "post_comments", "house_events", "house_board", "house_rooms"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // one table more, with nothing in it, and no table gone
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...NEWEST, ...DRAFT, ...SHELLS].sort());
  for (const table of NEWEST) assert.deepEqual(after[table], [], table);
  // every table there was has the rows it had, each exactly as it was, to the letter, but for what the step added to it
  for (const table of Object.keys(before)) assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
  assert.deepEqual(beforePapers(after), before);
  // and what it added says nothing yet: nobody reviews, no work has a text, no entry an end, and no room a guest
  for (const post of rowsOf(after.posts)) assert.deepEqual([post.reviewer, post.work_text], [null, null], post.title);
  for (const event of rowsOf(after.house_events)) assert.deepEqual([event.end_time, event.repeat_every, event.repeat_unit], [null, null, null], event.title);
  for (const room of rowsOf(after.house_rooms)) assert.equal(room.guest, 0, room.name);
  // what was on the calendar is still what it was: its kind and how it repeats are not rewritten for the names they now go by
  assert.deepEqual(rowsOf(after.house_events).map(({ title, kind, repeats }) => ({ title, kind, repeats })), [{ title: "The bins go out", kind: "trash", repeats: "weekly" }]);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // and what is done afterwards is kept through another start
  const piece = rowsOf(after.posts).find((post) => post.kind !== "work").id;
  const work = rowsOf(after.posts).find((post) => post.kind === "work").id;
  const someone = rowsOf(after.users)[0].id;
  const room = rowsOf(after.house_rooms)[0];
  forum(`
    const { documents, posts } = await import("./src/db.mjs");
    const { events, rooms } = await import("./src/house.mjs");
    posts.setReviewer(${piece}, "Someone");
    posts.setWorkText(${work}, "The text of it.");
    documents.create({ name: "abc123.pdf", userId: ${someone}, bytes: 68, original: "a paper.pdf" });
    events.add({ title: "Supper", day: "2026-12-03", time: "18:30", endTime: "20:00", kind: "event-other", repeats: "custom", every: 3, unit: "day", by: ${someone} });
    rooms.update(${room.id}, { name: ${JSON.stringify(room.name)}, residents: ${JSON.stringify(room.residents)}, guest: true, rent: ${room.rent}, utilities: null, notes: "" });
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  assert.equal(rowsOf(kept.posts).find((post) => post.id === piece).reviewer, "Someone");
  assert.equal(rowsOf(kept.posts).find((post) => post.id === work).work_text, "The text of it.");
  assert.deepEqual(rowsOf(kept.documents).map(({ name, bytes, original }) => ({ name, bytes, original })), [{ name: "abc123.pdf", bytes: 68, original: "a paper.pdf" }]);
  const supper = rowsOf(kept.house_events).at(-1);
  assert.deepEqual([supper.time, supper.end_time, supper.kind, supper.repeats, supper.repeat_every, supper.repeat_unit], ["18:30", "20:00", "event-other", "custom", 3, "day"]);
  assert.equal(rowsOf(kept.house_rooms).find((each) => each.id === room.id).guest, 1);
});

test("the twenty-seventh step gives a paper that is kept the name others see it by, and changes nothing else", () => {
  // everything the forum holds by now, a paper among it, as it stood before the step: no paper has such a name yet
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 27);
  db.exec("PRAGMA user_version = 26");
  // (here only, to a scratch database: the forum itself never takes a column away)
  beforeTheTwentyEighth(db);
  db.exec("ALTER TABLE documents DROP COLUMN title");
  const columns = () => db.prepare(`PRAGMA table_info("documents")`).all().map((column) => column.name);
  assert.ok(!columns().includes("title"));
  const before = everything(db);
  for (const table of ["posts", "users", "roles", "settings", "documents", "house_events", "house_rooms"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table more and none gone, and every table has the rows it had, each exactly as it was, to the letter
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...DRAFT, ...SHELLS].sort());
  for (const table of Object.keys(before)) assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
  const unnamed = { ...beforeMarks(after), documents: after.documents.map((row) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(row)).filter(([column]) => column !== "title")))) };
  assert.deepEqual(unnamed, before);
  // and what it added says nothing yet: a paper goes by its work's title until it is given a name
  for (const paper of rowsOf(after.documents)) assert.equal(paper.title, null, paper.name);
  assert.deepEqual(rowsOf(after.documents).map(({ name, bytes, original }) => ({ name, bytes, original })), [{ name: "abc123.pdf", bytes: 68, original: "a paper.pdf" }]);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // a name that is given is kept through another start, and is taken away again only by whoever empties it
  forum(`const { documents } = await import("./src/db.mjs"); documents.entitle("abc123.pdf", "A paper, as others see it");`);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  assert.equal(rowsOf(kept.documents)[0].title, "A paper, as others see it");
  assert.deepEqual({ ...kept, documents: [] }, { ...after, documents: [] }, "and nothing else was touched by it");
  forum(`const { documents } = await import("./src/db.mjs"); documents.entitle("abc123.pdf", "");`);
  assert.deepEqual(read(), after);
});

test("the twenty-eighth step lets a title be marked and noted in the list of every piece and a work be found in more places than one, and changes nothing else", () => {
  // everything the forum holds by now, as it stood before the step: no piece is marked or noted, and a work has its one link
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 28);
  db.exec("PRAGMA user_version = 27");
  // (here only, to a scratch database: the forum itself never takes a column away)
  beforeTheTwentyEighth(db);
  const columns = () => db.prepare(`PRAGMA table_info("posts")`).all().map((column) => column.name);
  for (const column of MARKS) assert.ok(!columns().includes(column), column);
  const before = everything(db);
  for (const table of ["posts", "users", "roles", "settings", "post_comments", "documents", "house_events", "house_rooms"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table more and none gone, and every table has the rows it had, each exactly as it was, to the letter, but for what the step added to a piece
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...DRAFT, ...SHELLS].sort());
  for (const table of Object.keys(before)) assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
  assert.deepEqual(beforeMarks(after), before);
  // and what it added says nothing yet: no title is marked, nothing is noted, and no work is found anywhere but at its link
  for (const post of rowsOf(after.posts)) assert.deepEqual([post.struck, post.highlit, post.note, post.more_links], [0, 0, null, null], post.title);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);
  // what is done afterwards is kept through another start, and touches nothing else of the piece: not even when it was last changed
  const piece = rowsOf(after.posts).find((post) => post.kind !== "work");
  const work = rowsOf(after.posts).find((post) => post.kind === "work");
  forum(`
    const { posts } = await import("./src/db.mjs");
    posts.mark(${piece.id}, { struck: true });
    posts.mark(${piece.id}, { highlit: true });
    posts.setNote(${work.id}, "to be read again");
    posts.describe(${work.id}, { creator: ${JSON.stringify(work.creator)}, medium: ${JSON.stringify(work.medium)}, link: ${JSON.stringify(work.link)}, moreLinks: "https://example.org/one\\nhttps://example.org/two" });
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept);
  const marked = rowsOf(kept.posts).find((post) => post.id === piece.id);
  assert.deepEqual([marked.struck, marked.highlit, marked.note], [1, 1, null]);
  assert.deepEqual({ ...marked, struck: 0, highlit: 0 }, piece, "marking a title changes nothing else of the piece");
  const found = rowsOf(kept.posts).find((post) => post.id === work.id);
  assert.deepEqual([found.note, found.more_links, found.link], ["to be read again", "https://example.org/one\nhttps://example.org/two", work.link]);
  // a mark is taken off as it was put on, one at a time; and a work that is described again without a word of its further links keeps them
  forum(`
    const { posts } = await import("./src/db.mjs");
    posts.mark(${piece.id}, { struck: false });
    posts.describe(${work.id}, { creator: ${JSON.stringify(work.creator)}, medium: ${JSON.stringify(work.medium)}, link: ${JSON.stringify(work.link)} });
  `);
  const later = read();
  const unmarked = rowsOf(later.posts).find((post) => post.id === piece.id);
  assert.deepEqual([unmarked.struck, unmarked.highlit], [0, 1]);
  assert.equal(rowsOf(later.posts).find((post) => post.id === work.id).more_links, "https://example.org/one\nhttps://example.org/two");
  assert.deepEqual({ ...later, posts: [] }, { ...after, posts: [] }, "and nothing but the pieces was touched by it");
});

test("the twenty-ninth and thirtieth steps let a piece be moved to the foundations with its text put by, and a comment be reworded with what it said before kept, and change nothing else", () => {
  // everything the forum holds by now, as it stood before the step: no piece has been moved, and no comment reworded
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 30);
  db.exec("PRAGMA user_version = 28");
  // (here only, to a scratch database: the forum itself never takes a column away)
  beforeTheTwentyNinth(db);
  const columns = (table) => db.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
  for (const [table, added] of Object.entries(MOVES)) for (const column of added) assert.ok(!columns(table).includes(column), column);
  const before = everything(db);
  for (const table of ["posts", "users", "roles", "settings", "post_comments", "documents", "house_events", "house_rooms"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table more and none gone, and every table has the rows it had, each exactly as it was, to the letter, but for what the step added
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...DRAFT, ...SHELLS].sort());
  for (const table of Object.keys(before)) assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
  assert.deepEqual(beforeMoves(after), before);
  // and what it added says nothing yet: no piece was moved, none has a text put by, and no comment was reworded
  for (const post of rowsOf(after.posts)) assert.deepEqual([post.moved_at, post.text_before], [null, null], post.title);
  for (const comment of rowsOf(after.post_comments)) assert.deepEqual([comment.edited_at, comment.said_before], [null, null]);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);

  // a piece that is moved to the foundations afterwards loses nothing: it is a work, last of them all, and the text it had is put by, whole
  const piece = rowsOf(after.posts).find((post) => post.kind !== "work" && post.body);
  const comment = rowsOf(after.post_comments)[0];
  forum(`
    const { posts, remarks } = await import("./src/db.mjs");
    posts.toFoundations(${piece.id});
    remarks.reword(${comment.id}, "Said again, in other words.");
  `);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept, "and it is kept through another start");
  const moved = rowsOf(kept.posts).find((post) => post.id === piece.id);
  assert.deepEqual([moved.kind, moved.layer, moved.body, moved.text_before], ["work", "foundations", "", piece.body]);
  assert.ok(moved.moved_at, "when it was moved is kept");
  assert.equal(moved.position, Math.max(...rowsOf(after.posts).map((post) => post.position)) + 1, "it stands after every other piece");
  const changed = ["kind", "layer", "body", "text_before", "moved_at", "updated_at", "position"];
  const rest = (post) => Object.fromEntries(Object.entries(post).filter(([column]) => !changed.includes(column)));
  assert.deepEqual(rest(moved), rest(piece), "and nothing else of the piece is touched: its title, its author, the letter after its title, what is said of it, its dates");
  // every other piece is as it was
  assert.deepEqual(
    rowsOf(kept.posts).filter((post) => post.id !== piece.id),
    rowsOf(after.posts).filter((post) => post.id !== piece.id)
  );
  // a work is not moved again, and loses nothing by its being asked for
  forum(`const { posts } = await import("./src/db.mjs"); posts.toFoundations(${piece.id});`);
  assert.deepEqual(read(), kept);

  // the comment says what it now says, and when it was reworded; what it said before is kept with it, and when that was
  // said; nothing else of it has changed, and no other comment has
  const reworded = rowsOf(kept.post_comments).find((each) => each.id === comment.id);
  assert.equal(reworded.body, "Said again, in other words.");
  assert.ok(reworded.edited_at);
  assert.deepEqual(JSON.parse(reworded.said_before), [{ body: comment.body, at: comment.created_at }]);
  assert.deepEqual({ ...reworded, body: comment.body, edited_at: null, said_before: null }, comment);
  // reworded again, both of its earlier wordings are kept, the first first
  forum(`const { remarks } = await import("./src/db.mjs"); remarks.reword(${comment.id}, "And a third time.");`);
  const again = rowsOf(read().post_comments).find((each) => each.id === comment.id);
  assert.deepEqual(JSON.parse(again.said_before), [
    { body: comment.body, at: comment.created_at },
    { body: "Said again, in other words.", at: reworded.edited_at },
  ]);
  forum(`const { remarks } = await import("./src/db.mjs"); remarks.reword(${comment.id}, "Said again, in other words.");`);
  assert.deepEqual(
    rowsOf(kept.post_comments).filter((each) => each.id !== comment.id),
    rowsOf(after.post_comments).filter((each) => each.id !== comment.id)
  );
  assert.deepEqual({ ...kept, posts: [], post_comments: [] }, { ...after, posts: [], post_comments: [] }, "and nothing but the piece and the comment was touched");
});

test("the thirty-first step lets a work be said to be a founding text, and changes nothing else", () => {
  // everything the forum holds by now, as it stood before the step: no work could be said to be foundational
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 31);
  db.exec("PRAGMA user_version = 30");
  // (here only, to a scratch database: the forum itself never takes a column away)
  beforeTheThirtyFirst(db);
  assert.ok(!db.prepare(`PRAGMA table_info("posts")`).all().some((column) => FOUNDING.includes(column.name)));
  const before = everything(db);
  for (const table of ["posts", "users", "roles", "settings", "post_comments", "documents", "house_events", "house_rooms"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table more and none gone, and every table has the rows it had, each exactly as it was, to the letter, but for what the step added
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...DRAFT, ...SHELLS].sort());
  for (const table of Object.keys(before)) assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
  assert.deepEqual(beforeFounding(after), before);
  // and what it added says nothing yet: nothing is foundational until it is said to be
  for (const post of rowsOf(after.posts)) assert.equal(post.foundational, 0, post.title);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);

  // a work said to be foundational afterwards is so through another start, and nothing else of it is touched, nor any other piece
  const work = rowsOf(after.posts).find((post) => post.kind === "work");
  forum(`const { posts } = await import("./src/db.mjs"); posts.curate(${work.id}, { foundational: true });`);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept, "and it is kept through another start");
  assert.deepEqual(
    rowsOf(kept.posts).find((post) => post.id === work.id),
    { ...work, foundational: 1 }
  );
  assert.deepEqual(
    rowsOf(kept.posts).filter((post) => post.id !== work.id),
    rowsOf(after.posts).filter((post) => post.id !== work.id)
  );
  // what else is settled of a work leaves it as it is, when whether it is foundational is not said
  forum(`const { posts } = await import("./src/db.mjs"); posts.curate(${work.id}, { showTell: ${work.show_tell ? "true" : "false"} });`);
  assert.equal(rowsOf(read().posts).find((post) => post.id === work.id).foundational, 1);
  assert.deepEqual({ ...kept, posts: [] }, { ...after, posts: [] }, "and nothing but the work was touched");
});

test("the thirty-second step lets a founding text be given its place in the order they are read in, and changes nothing else", () => {
  // everything the forum holds by now, as it stood before the step: no work had a place in any such order
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 32);
  db.exec("PRAGMA user_version = 31");
  // (here only, to a scratch database: the forum itself never takes a column away)
  beforeTheThirtySecond(db);
  assert.ok(!db.prepare(`PRAGMA table_info("posts")`).all().some((column) => READING.includes(column.name)));
  const before = everything(db);
  for (const table of ["posts", "users", "roles", "settings", "post_comments", "documents", "house_events", "house_rooms"]) assert.ok(before[table].length > 0, table);
  // (a work that was said to be foundational before the step is one still)
  assert.ok(rowsOf(before.posts).some((post) => post.foundational === 1));
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // no table more and none gone, and every table has the rows it had, each exactly as it was, to the letter, but for what the step added
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...DRAFT, ...SHELLS].sort());
  for (const table of Object.keys(before)) assert.equal(after[table].length, before[table].length, `${table} has the rows it had`);
  assert.deepEqual(beforeReading(after), before);
  // and what it added says nothing yet: no work has a place in the order until it is given one
  for (const post of rowsOf(after.posts)) assert.equal(post.reading, null, post.title);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);

  // a work given a place afterwards has it through another start, and nothing else of it is touched, nor any other piece
  const work = rowsOf(after.posts).find((post) => post.kind === "work" && post.foundational === 1);
  forum(`const { posts } = await import("./src/db.mjs"); posts.curate(${work.id}, { reading: 3 });`);
  const kept = read();
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept, "and it is kept through another start");
  assert.deepEqual(
    rowsOf(kept.posts).find((post) => post.id === work.id),
    { ...work, reading: 3 }
  );
  assert.deepEqual(
    rowsOf(kept.posts).filter((post) => post.id !== work.id),
    rowsOf(after.posts).filter((post) => post.id !== work.id)
  );
  // what else is settled of a work leaves its place as it is, when its place is not said; and a place that is no place is not kept
  forum(`const { posts } = await import("./src/db.mjs"); posts.curate(${work.id}, { foundational: true });`);
  assert.equal(rowsOf(read().posts).find((post) => post.id === work.id).reading, 3);
  assert.equal(forum(`const { posts } = await import("./src/db.mjs"); try { posts.curate(${work.id}, { reading: 100 }); console.log("kept"); } catch { console.log("refused"); }`).trim(), "refused");
  assert.equal(rowsOf(read().posts).find((post) => post.id === work.id).reading, 3);
  // and it is taken out of the order again by being given none
  forum(`const { posts } = await import("./src/db.mjs"); posts.curate(${work.id}, { reading: null });`);
  assert.deepEqual(read(), after, "with which everything is as it was");
});

test("the thirty-third step adds the draft of the outer site and what is said of it, empty, and changes nothing else", () => {
  // everything the forum holds by now, as it stood before the step: there was no draft, and nowhere to keep one
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 33);
  db.exec("PRAGMA user_version = 32");
  // (here only, to a scratch database: the forum itself never takes a table away)
  beforeTheThirtyThird(db);
  const before = everything(db);
  for (const table of DRAFT) assert.ok(!(table in before), table);
  for (const table of ["posts", "users", "roles", "settings", "post_comments", "documents", "house_events", "house_rooms"]) assert.ok(before[table].length > 0, table);
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // two tables more and none gone, and every table there was has the rows it had, each exactly as it was, to the letter
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...DRAFT, ...SHELLS].sort());
  assert.deepEqual(beforeDraft(after), before);
  // and the two it added hold nothing: the forum drafts nothing by itself, and brings nothing in on starting
  for (const table of DRAFT) assert.deepEqual(after[table], [], table);

  // started again, the forum changes nothing
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);

  // a draft made afterwards, and something said of it, are kept through another start, and nothing else is touched by them
  const made = JSON.parse(
    forum(`
      const { outerDraft, users } = await import("./src/db.mjs");
      const keep = await import("./src/outer-keep.mjs");
      const by = users.byUsername("lillian").id;
      const first = keep.revise({ sections: [{ name: "", blocks: [{ kind: "lines", text: "ALL life springs from us." }] }] }, { userId: by });
      const second = keep.change((doc) => ({ doc: { ...doc, sections: [...doc.sections, { key: "s" + doc.next, name: "Hestia", blocks: [] }], next: doc.next + 1 }, summary: "Added section 2 (Hestia)." }), { userId: by });
      const note = outerDraft.notes.add({ blockKey: null, kind: "comment", body: "It begins well.", version: second.n, userId: by });
      console.log(JSON.stringify({ first: first.n, second: second.n, note }));
    `)
  );
  assert.deepEqual([made.first, made.second], [1, 2]);
  const kept = read();
  assert.deepEqual([kept.outer_versions.length, kept.outer_notes.length], [2, 1]);
  assert.deepEqual(beforeDraft(kept), before, "nothing else was touched");
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept, "and they are kept through another start");
  // a later version is added beside the earlier ones, which stay exactly as they were
  forum(`
    const keep = await import("./src/outer-keep.mjs");
    keep.change((doc) => ({ doc: { ...doc, sections: doc.sections.map((section, i) => (i === 1 ? { ...section, name: "Hearth" } : section)) }, summary: "Named section 2 “Hearth”." }));
  `);
  const later = read();
  assert.equal(later.outer_versions.length, 3);
  for (const row of kept.outer_versions) assert.ok(later.outer_versions.includes(row), "an earlier version is as it was");
});

test("the thirty-fourth step makes everyone there is one of the hidden core, names zan the Mentat, adds what is released and what the sisters say, empty, and changes nothing else", () => {
  // someone of that screen name is here, and someone who was invited and has not come
  forum(`
    const { adminLog, db, users } = await import("./src/db.mjs");
    const zan = users.create({ username: "zan", name: "Zan Huang", role: "admin", passwordHash: "x" });
    adminLog.record({ action: "added", member: zan, detail: "as an admin" });
    db.prepare("INSERT INTO contacts (position, name, created_at) VALUES (1, 'Nel Ward', '2026-01-01T00:00:00.000Z')").run();
  `);
  // everything the forum holds by now, as it stood before the step: one layer, and nobody called anything in it
  const db = new DatabaseSync(join(scratch, "gesserit.db"));
  const latest = db.prepare("PRAGMA user_version").get().user_version;
  assert.ok(latest >= 34);
  db.exec("PRAGMA user_version = 33");
  // (here only, to a scratch database: the forum itself never takes a table or a column away)
  beforeTheThirtyFourth(db);
  const before = everything(db);
  for (const table of SHELLS) assert.ok(!(table in before), table);
  for (const [table, added] of Object.entries(SHELL_COLUMNS)) for (const column of added) assert.ok(!(column in JSON.parse(before[table][0])), `${table}.${column}`);
  for (const table of ["posts", "users", "contacts", "roles", "settings", "post_comments", "admin_log", "outer_versions"]) assert.ok(before[table].length > 0, table);
  // members who are not admins are among them, one who cannot sign in too
  assert.ok(rowsOf(before.users).filter((member) => member.role === "member").length >= 3);
  assert.ok(rowsOf(before.users).some((member) => !member.active));
  db.close();

  // the forum, started, brings it up to date
  assert.equal(forum(`const { db } = await import("./src/db.mjs"); console.log(db.prepare("PRAGMA user_version").get().user_version);`).trim(), String(latest));
  const read = () => {
    const now = new DatabaseSync(join(scratch, "gesserit.db"), { readOnly: true });
    try {
      return everything(now);
    } finally {
      now.close();
    }
  };
  const after = read();

  // three tables more and none gone, and they hold nothing: nothing is released by the step, and nothing said
  assert.deepEqual(Object.keys(after), [...Object.keys(before), ...SHELLS].sort());
  for (const table of SHELLS) assert.deepEqual(after[table], [], table);
  // every member there was is of the hidden core, admin or not, and sees what they saw
  const members = rowsOf(after.users);
  assert.equal(members.length, before.users.length);
  for (const member of members) assert.equal(member.shell, "core", member.username);
  // zan is the Mentat and nobody else is, and the log says so, in one line that nobody signed
  assert.deepEqual(members.filter((member) => member.mentat).map((member) => member.username), ["zan"]);
  const zan = members.find((member) => member.username === "zan").id;
  const said = rowsOf(after.admin_log).filter((line) => line.action === "mentat");
  assert.deepEqual(said.map(({ by_id, member_id, detail }) => ({ by_id, member_id, detail })), [{ by_id: null, member_id: zan, detail: "named, as the layers were made" }]);
  // whoever was invited and has not come is to be a sister when they do
  for (const contact of rowsOf(after.contacts)) assert.equal(contact.shell, "middle", contact.name);
  // and but for that one line, every table there was has the rows it had, each exactly as it was, to the letter
  const butTheLine = (all) => ({ ...beforeShells(all), admin_log: all.admin_log.filter((row) => JSON.parse(row).action !== "mentat") });
  assert.deepEqual(butTheLine(after), before);

  // started again, the forum changes nothing: nobody is named a second time
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), after);

  // whoever is added from now on is a sister unless it is said that they are of the core, or they are an admin
  const made = JSON.parse(
    forum(`
      const { users } = await import("./src/db.mjs");
      const { shellOf } = await import("./src/permissions.mjs");
      const of = (fields) => shellOf(users.byId(users.create({ passwordHash: "x", ...fields })));
      console.log(JSON.stringify([
        of({ username: "newcomer", name: "A Newcomer" }),
        of({ username: "chosen", name: "One Chosen", shell: "core" }),
        of({ username: "another", name: "Another Admin", role: "admin" }),
      ]));
    `)
  );
  assert.deepEqual(made, ["middle", "core", "core"]);

  // what is released and what is said of it are kept through another start, and nothing else is touched by them
  const done = JSON.parse(
    forum(`
      const { posts, users } = await import("./src/db.mjs");
      const { comments, releases } = await import("./src/shells.mjs");
      const zan = users.byUsername("zan");
      const piece = posts.create({ authorId: zan.id, title: "Opened", body: "For the sisters.", status: "published", layer: "apocrypha" });
      const proposed = releases.propose({ postId: piece, target: "middle", by: zan.id });
      const open = proposed.state;
      const granted = releases.grant({ id: proposed.id, by: zan.id });
      const sister = users.byUsername("newcomer");
      comments.add({ postId: piece, userId: sister.id, body: "Read, and kept." });
      console.log(JSON.stringify({ piece, id: proposed.id, open, state: granted.state, how: granted.decided_how }));
    `)
  );
  assert.deepEqual([done.open, done.state, done.how], ["open", "released", "mentat"]);
  const kept = read();
  assert.deepEqual([kept.releases.length, kept.middle_comments.length], [1, 1]);
  forum(`await import("./src/db.mjs");`);
  assert.deepEqual(read(), kept, "and they are kept through another start");

  // nothing stands released that nobody decided: the database itself refuses it
  const last = new DatabaseSync(join(scratch, "gesserit.db"));
  try {
    const at = "2026-01-01T00:00:00.000Z";
    const open = Number(last.prepare("INSERT INTO releases (post_id, target, title, body, proposed_at) VALUES (?, 'middle', 'x', 'x', ?)").run(done.piece, at).lastInsertRowid);
    assert.throws(() => last.prepare("UPDATE releases SET state = 'released' WHERE id = ?").run(open), /CHECK constraint failed/);
    assert.throws(() => last.prepare("UPDATE releases SET state = 'released', decided_how = 'somebody', decided_at = ? WHERE id = ?").run(at, open), /CHECK constraint failed/);
    assert.throws(() => last.prepare("UPDATE users SET shell = 'outer' WHERE username = 'newcomer'").run(), /CHECK constraint failed/);
    last.prepare("DELETE FROM releases WHERE id = ?").run(open);
  } finally {
    last.close();
  }
});
