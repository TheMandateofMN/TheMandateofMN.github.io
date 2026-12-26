/*
 * The layers, and what passes between them.
 *
 * There are three. The HIDDEN CORE is the forum as it has always been: the corpus, Editorial,
 * the Member Log, the house, Stream, the draft of the outer site. Its members are the inner
 * circle, and they see every layer. The MIDDLE SHELL stands between the core and the world: its
 * members are the sisters, who read what of the Apocrypha has been released to them, say what
 * they have to say of it there, and have nothing else; not the calendar, not the corpus, not a
 * name. The OUTER SITE is the landing page, which anyone reads.
 *
 * Nothing goes from one layer to the next by being written, published or ticked. It goes by
 * being RELEASED, which is a thing done on purpose and kept on record (the table `releases`):
 *
 *   1. It is proposed, by someone of the core who edits. Only a piece of the Apocrypha that
 *      is published in the core can be, and for the outer site only one that is marked
 *      Missionaria and already stands released to the middle shell: nothing reaches the outer
 *      site that has not first been through the middle one.
 *   2. What is proposed is a wording, copied into the release as it then stood. That wording
 *      is what is consented to, what is released and what is read. A piece changed in the core
 *      afterwards is still read as it was released, until the new wording is released in turn.
 *   3. It is released in one of two ways and no other: by the permission of the Mentat, or by
 *      the consent of everyone in the inner circle, with nobody wanting. An objection stands
 *      until whoever made it takes it back.
 *   4. It can be taken back at any time, by the Mentat or by anyone of the inner circle, since
 *      a consent that is withdrawn is no longer everyone's. Taken back from the middle shell,
 *      a piece is taken back from the outer site with it.
 *   5. And it is read only while the piece is still published in the core: a piece taken back
 *      there is gone from every layer beyond it.
 *
 * Who is of which layer is `users.shell` (src/permissions.mjs, `shellOf`), and is read again at
 * every request. What a sister may ask for at all is the short list below (`SISTERS_MAY`):
 * everything else the forum has is not there to her, whatever it is and whenever it was added,
 * because the list says what is open and not what is shut. server.mjs asks it before any route
 * is gone to.
 */

import { config } from "./config.mjs";
import { adminLog, db, now, posts, transaction, users } from "./db.mjs";
import { can, inCore, isSister, shellOf } from "./permissions.mjs";
import { diagrams, escapeHtml, firstSentence, renderPost, withLookup } from "./render.mjs";
import { hashOf } from "./tex.mjs";

export { inCore, isSister, shellOf };

/* ------------------------------------------------ what a sister may ask for */

/*
 * Every route a sister may go to, as it is written where it is made. Whatever is not here
 * answers her that there is no such page, before anything of it is run.
 */
export const SISTERS_MAY = new Set([
  // the door, in and out
  "GET /login",
  "POST /login",
  "POST /logout",
  "GET /welcome/:token",
  "POST /welcome/:token",
  // the first page, which takes her to the reading room
  "GET /",
  // the reading room: what is released, a piece of it, and what is said of it there
  "GET /apocrypha",
  "GET /apocrypha/:id",
  "POST /apocrypha/:id/comments",
  "POST /apocrypha/comments/:id/remove",
  // her own preferences: the lighting, her screen name, her password
  "GET /account",
  "POST /account/name",
  "POST /account/password",
  "POST /account/theme",
  // what a page is made of. A picture and a drawing are sent her only where a released wording has them (see below)
  "GET /media/:name",
  "GET /tex/:file",
  "GET /mark/:name",
  "GET /static/:file",
  "GET /katex/katex.min.css",
  "GET /katex/fonts/:file",
  "GET /assets/:file",
  "GET /assets/fonts/:file",
  "GET /robots.txt",
  "GET /manifest.webmanifest",
]);

/** whether a sister may go to a route, as the router names it: { method, path } */
export const sisterMay = (route) => Boolean(route) && !route.methodNotAllowed && SISTERS_MAY.has(`${route.method} ${route.path}`);

/* ------------------------------------------------------------ the releases */

/** what could not be done, said so that it can be shown to whoever asked */
export class ReleaseError extends Error {}

export const TARGETS = ["middle", "outer"];

/** a layer a piece is released to, as it is called */
export const targetName = (target) => (target === "outer" ? "the outer site" : "the middle shell");

/* a release with the piece it is of as the core has it now, and who proposed, decided and ended it */
const RELEASE = `
  SELECT releases.*,
         posts.title AS post_title, posts.body AS post_body, posts.status AS post_status, posts.kind AS post_kind,
         posts.layer AS post_layer, posts.parent_id AS post_parent, posts.missionaria AS post_missionaria,
         posts.position AS post_position,
         proposer.name AS proposed_by_name, decider.name AS decided_by_name, ender.name AS ended_by_name
  FROM releases
  JOIN posts ON posts.id = releases.post_id
  LEFT JOIN users AS proposer ON proposer.id = releases.proposed_by
  LEFT JOIN users AS decider ON decider.id = releases.decided_by
  LEFT JOIN users AS ender ON ender.id = releases.ended_by
`;

/* a piece that may be beyond the core at all: one written here, of the Apocrypha, standing by itself, and published */
const READABLE = "posts.status = 'published' AND posts.kind = 'writing' AND posts.layer = 'apocrypha' AND posts.parent_id IS NULL";

/* what stands released to the middle shell, and is read there */
const IN_MIDDLE = `releases.target = 'middle' AND releases.state = 'released' AND ${READABLE}`;

/* and to the outer site: it is still marked for those outside, and still stands in the middle shell */
const IN_OUTER = `releases.target = 'outer' AND releases.state = 'released' AND ${READABLE} AND posts.missionaria = 1
  AND EXISTS (SELECT 1 FROM releases AS through WHERE through.post_id = releases.post_id AND through.target = 'middle' AND through.state = 'released')`;

const standingSql = (target) => (target === "outer" ? IN_OUTER : IN_MIDDLE);

/**
 * Why a piece cannot be released to a layer, or null if it can: `post` is the piece as the core
 * has it now. These are asked when it is proposed and again when it is decided.
 */
export function unfit(post, target) {
  if (!TARGETS.includes(target)) return "There is no such layer to release to.";
  if (!post) return "That piece is no longer there.";
  if (post.kind !== "writing" || post.layer !== "apocrypha" || post.parent_id)
    return "Only a piece of the Apocrypha can be released: not a work of the Foundations, and not a commentary.";
  if (post.status !== "published") return "It is not published in the core. Publish it there first.";
  if (target === "outer") {
    if (!post.missionaria) return "It is not marked Missionaria. Mark it in Editorial first.";
    if (!releases.standingFor(post.id, "middle")) return "It does not stand released to the middle shell, and nothing reaches the outer site but through it.";
  }
  return null;
}

/** the Mentat, as they stand now: whoever is named, can sign in and is of the core */
const isMentat = (user) => Boolean(user) && Boolean(user.mentat) && Boolean(user.active) && inCore(user);

/** whether someone is of the inner circle as it stands now: of the core, and able to sign in */
const inCircle = (user) => Boolean(user) && Boolean(user.active) && inCore(user);

const titleOf = (release) => release.title || release.post_title || "[Untitled]";

/** what is written in the admin log of something done to a release */
const record = (by, action, release) =>
  adminLog.record({ by, action, detail: `to ${targetName(release.target)}, release ${release.id}: ${titleOf(release)}`.slice(0, 300) });

export const releases = {
  byId: (id) => db.prepare(`${RELEASE} WHERE releases.id = ?`).get(id) ?? null,

  /** what is proposed and not yet decided, the oldest first */
  open: () => db.prepare(`${RELEASE} WHERE releases.state = 'open' ORDER BY releases.id`).all(),

  /** what stands released to a layer and is read there, in the order the pieces are kept in */
  standing: (target) => db.prepare(`${RELEASE} WHERE ${standingSql(target)} ORDER BY posts.position, posts.id DESC`).all(),

  /** the release by which a piece stands in a layer, or null if it does not */
  standingFor: (postId, target) => db.prepare(`${RELEASE} WHERE ${standingSql(target)} AND releases.post_id = ?`).get(postId) ?? null,

  /** what was released and is read nowhere: because the piece is no longer published in the core, or no longer meets what its layer asks */
  dormant: () =>
    db
      .prepare(
        `${RELEASE} WHERE releases.state = 'released'
           AND NOT ((${IN_MIDDLE}) OR (${IN_OUTER})) ORDER BY releases.id DESC`
      )
      .all(),

  /** what is over: refused, taken back, or replaced by a later release of the same piece; the latest first */
  past: (limit = 60) =>
    db.prepare(`${RELEASE} WHERE releases.state IN ('refused', 'withdrawn', 'superseded') ORDER BY COALESCE(releases.ended_at, releases.proposed_at) DESC, releases.id DESC LIMIT ?`).all(limit),

  /** what each of the inner circle has answered to a release: everyone of the circle as it stands now, with their answer or none */
  answers(releaseId) {
    const given = new Map(
      db.prepare("SELECT user_id, answer, at FROM release_answers WHERE release_id = ?").all(releaseId).map((row) => [row.user_id, row])
    );
    return users.circle().map((member) => ({ ...member, answer: given.get(member.id)?.answer ?? null, at: given.get(member.id)?.at ?? null }));
  },

  /** how many releases are open that this member of the inner circle has not answered */
  awaiting: (userId) =>
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM releases WHERE state = 'open'
           AND NOT EXISTS (SELECT 1 FROM release_answers WHERE release_id = releases.id AND user_id = ?)`
      )
      .get(userId).n,

  /**
   * The pieces that could be proposed for a layer now: for the middle shell, what of the
   * Apocrypha is published; for the outer site, what of that stands released to the middle
   * shell and is marked Missionaria. Each says whether the wording that would go is already
   * released (`stands`) or already proposed (`proposed`).
   */
  candidates(target) {
    const wording = (post) => (target === "outer" ? releases.standingFor(post.id, "middle") : { title: post.title, body: post.body });
    return posts
      .ledger()
      .filter((post) => !unfit(post, target))
      .map((post) => {
        const would = wording(post);
        const same = (release) => Boolean(release) && release.title === would.title && release.body === would.body;
        return {
          id: post.id,
          title: post.title,
          stands: same(releases.standingFor(post.id, target)),
          proposed: same(db.prepare(`${RELEASE} WHERE releases.post_id = ? AND releases.target = ? AND releases.state = 'open'`).get(post.id, target)),
        };
      });
  },

  /**
   * Proposes that a piece be released to a layer, as it is worded now: to the middle shell, as
   * the core has it; to the outer site, as it stands released in the middle shell, which is
   * the only wording that has been that far. Whoever proposes consents by doing so, where they
   * are of the inner circle. Gives back the release, which may already be released if there
   * is nobody else to ask.
   */
  propose({ postId, target, by }) {
    return transaction(() => {
      const who = users.byId(by);
      if (!inCircle(who) || !can(who, "edit")) throw new ReleaseError("Only those of the core who edit can propose a release.");
      const post = posts.byId(postId);
      const why = unfit(post, target);
      if (why) throw new ReleaseError(why);
      const wording = target === "outer" ? releases.standingFor(post.id, "middle") : post;
      const same = (release) => Boolean(release) && release.title === wording.title && release.body === wording.body;
      if (same(releases.standingFor(post.id, target))) throw new ReleaseError(`That wording already stands released to ${targetName(target)}.`);
      if (db.prepare("SELECT 1 FROM releases WHERE post_id = ? AND target = ? AND state = 'open'").get(post.id, target))
        throw new ReleaseError("It is proposed already. That proposal is to be decided or withdrawn before another is made.");
      const at = now();
      const id = Number(
        db
          .prepare("INSERT INTO releases (post_id, target, title, body, state, proposed_by, proposed_at) VALUES (?, ?, ?, ?, 'open', ?, ?)")
          .run(post.id, target, wording.title ?? null, wording.body ?? "", by, at).lastInsertRowid
      );
      db.prepare("INSERT INTO release_answers (release_id, user_id, answer, at) VALUES (?, ?, 'consent', ?)").run(id, by, at);
      record(by, "release-proposed", releases.byId(id));
      settle(id, by);
      return releases.byId(id);
    });
  },

  /** what one of the inner circle answers to a release that is open: "consent" or "object". It can be changed while it is open */
  answer({ id, by, answer }) {
    return transaction(() => {
      if (!["consent", "object"].includes(answer)) throw new ReleaseError("An answer is consent or an objection.");
      const release = releases.byId(id);
      if (!release || release.state !== "open") throw new ReleaseError("That is no longer open to be answered.");
      if (!inCircle(users.byId(by))) throw new ReleaseError("Only the inner circle answers a release.");
      db.prepare(
        `INSERT INTO release_answers (release_id, user_id, answer, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (release_id, user_id) DO UPDATE SET answer = excluded.answer, at = excluded.at`
      ).run(id, by, answer, now());
      record(by, answer === "consent" ? "release-consent" : "release-objection", release);
      settle(id, by);
      return releases.byId(id);
    });
  },

  /** the Mentat gives leave, and the release stands, whatever the inner circle has or has not answered */
  grant({ id, by }) {
    return transaction(() => {
      const release = releases.byId(id);
      if (!release || release.state !== "open") throw new ReleaseError("That is no longer open to be decided.");
      if (!isMentat(users.byId(by))) throw new ReleaseError("Only the Mentat can release by their own leave.");
      const why = unfit(posts.byId(release.post_id), release.target);
      if (why) throw new ReleaseError(why);
      decide(release, "mentat", by);
      return releases.byId(id);
    });
  },

  /**
   * Ends a release. One that is open is withdrawn by whoever proposed it, or refused by the
   * Mentat. One that stands is taken back, by the Mentat or by anyone of the inner circle; and
   * a piece taken back from the middle shell is taken back from the outer site too, and
   * whatever was proposed for it there is withdrawn. The release is kept, as what it was.
   */
  end({ id, by }) {
    return transaction(() => {
      const release = releases.byId(id);
      const who = users.byId(by);
      if (!release || !["open", "released"].includes(release.state)) throw new ReleaseError("That is already over.");
      if (!inCircle(who)) throw new ReleaseError("Only the inner circle can do that.");
      let state = "withdrawn";
      if (release.state === "open") {
        if (release.proposed_by === by) state = "withdrawn";
        else if (isMentat(who)) state = "refused";
        else throw new ReleaseError("A proposal is withdrawn by whoever made it, or refused by the Mentat. To stand against it, object.");
      }
      close(release, state, by);
      record(by, state === "refused" ? "release-refused" : release.state === "open" ? "release-withdrawn" : "release-taken-back", release);
      if (release.target === "middle" && release.state === "released") {
        const beyond = db.prepare(`${RELEASE} WHERE releases.post_id = ? AND releases.target = 'outer' AND releases.state IN ('open', 'released')`).all(release.post_id);
        for (const outer of beyond) {
          close(outer, "withdrawn", by);
          record(by, outer.state === "open" ? "release-withdrawn" : "release-taken-back", outer);
        }
      }
      return releases.byId(id);
    });
  },
};

const close = (release, state, by) =>
  db.prepare("UPDATE releases SET state = ?, ended_by = ?, ended_at = ? WHERE id = ?").run(state, by, now(), release.id);

/** a release is decided: it stands, and an earlier one of the same piece to the same layer gives way to it */
function decide(release, how, by) {
  const at = now();
  db.prepare("UPDATE releases SET state = 'superseded', ended_by = ?, ended_at = ? WHERE post_id = ? AND target = ? AND state = 'released'").run(
    by,
    at,
    release.post_id,
    release.target
  );
  db.prepare("UPDATE releases SET state = 'released', decided_how = ?, decided_by = ?, decided_at = ? WHERE id = ? AND state = 'open'").run(how, by, at, release.id);
  record(by, how === "mentat" ? "release-granted" : "released", release);
}

/**
 * Releases what is open if everyone of the inner circle, as it stands now, has consented, and
 * the piece is still fit to go. With anyone wanting, or objecting, or with nobody in the circle
 * at all, it stays open.
 */
function settle(id, by) {
  const release = releases.byId(id);
  if (!release || release.state !== "open") return;
  const answers = releases.answers(id);
  if (answers.length === 0 || !answers.every((each) => each.answer === "consent")) return;
  if (unfit(posts.byId(release.post_id), release.target)) return;
  decide(release, "unanimous", by);
}

/**
 * What may go to the outer site: the pieces that stand released to it, each as { id, title,
 * body } in the wording that was released, in the order the pieces are kept in. It is what the
 * sending to the landing page takes (src/outer.mjs, `bundle`), and the only thing it may take.
 */
export const outward = () => releases.standing("outer").map((release) => ({ id: release.post_id, title: release.title, body: release.body, release: release.id }));

/* --------------------------------------------- what is read in the middle shell */

/**
 * What a released wording is set with: a name in it leads only to what is itself released,
 * and there; a link into the forum that a sister could not follow is set as the words it was
 * on; and nobody is tagged, so that no name of the core is given that the text does not give.
 */
function middleLookup() {
  const standing = new Map(releases.standing("middle").map((release) => [release.post_id, release]));
  return {
    post(title) {
      const found = posts.byTitle(title);
      const release = found && standing.get(found.id);
      return release ? { id: found.id, title: release.title || found.title, href: `/apocrypha/${found.id}` } : null;
    },
    member: () => null,
    // a piece that is not released is named as the text names it, with nothing to say whether there is one
    plain: true,
    link(href) {
      const written = String(href || "");
      if (/^(mailto:|#)/i.test(written)) return written;
      let path = written;
      if (/^https?:\/\//i.test(written)) {
        // a link written out in full leads outside, unless it is the forum's own address
        const own = ORIGIN && (written === ORIGIN || written.startsWith(`${ORIGIN}/`));
        if (!own) return written;
        path = written.slice(ORIGIN.length) || "/";
      }
      const piece = /^\/p\/([1-9]\d{0,14})(?=$|[/?#])/.exec(path);
      if (piece) return standing.has(Number(piece[1])) ? `/apocrypha/${piece[1]}` : null;
      const room = /^\/apocrypha(\/[1-9]\d{0,14})?(?=$|[?#])/.exec(path);
      if (room) return !room[1] || standing.has(Number(room[1].slice(1))) ? path : null;
      // a picture kept here is sent her where the wording has it; everything else of the forum is not hers to go to
      return /^\/media\/[A-Za-z0-9._-]+$/.test(path) ? path : null;
    },
  };
}

/* the forum's own address, so that a link written out in full is known as its own */
const ORIGIN = config.publicUrl;

/** a released wording as HTML, set for the middle shell */
export const renderReleased = (body, options = {}) => withLookup(middleLookup(), () => renderPost(body ?? "", options));

/** how a released wording opens, as plain words, for the list of what is released: its first sentence, with no name in it that the text does not give */
export const openingReleased = (release, length = 200) => {
  const body = String(release.body || "");
  // where the text opens with its own title on a line to itself, it begins after that
  const plainly = (words) => String(words || "").replace(/[*_`#]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const titled = release.title && plainly(body.trimStart().split("\n", 1)[0]) === plainly(release.title);
  return withLookup(middleLookup(), () => firstSentence(titled ? body.trimStart().split("\n").slice(1).join("\n") : body, length));
};

/** the pictures kept here that a released wording has, by name: the only ones a sister is sent */
export function releasedPictures() {
  const names = new Set();
  for (const release of releases.standing("middle"))
    for (const [, name] of String(release.body).matchAll(/\/media\/([A-Za-z0-9._-]+)/g)) names.add(name);
  return names;
}

/** the drawings a released wording has, by the hash each is kept under: the only ones a sister is sent */
export function releasedDrawings() {
  const hashes = new Set();
  for (const release of releases.standing("middle")) for (const source of diagrams(release.body)) hashes.add(hashOf(source));
  return hashes;
}

/* ------------------------------------------ what is said in the middle shell */

export const MOST_COMMENT = 4000;

const COMMENT = `
  SELECT middle_comments.*, users.name AS author_name, users.role AS author_role, users.shell AS author_shell
  FROM middle_comments JOIN users ON users.id = middle_comments.user_id
`;

export const comments = {
  byId: (id) => db.prepare(`${COMMENT} WHERE middle_comments.id = ?`).get(id) ?? null,
  /** what is said of a piece there and still stands, the oldest first */
  on: (postId) => db.prepare(`${COMMENT} WHERE middle_comments.post_id = ? AND middle_comments.removed_at IS NULL ORDER BY middle_comments.id`).all(postId),
  /** how many stand under each piece, by the piece */
  counts: () =>
    new Map(
      db
        .prepare("SELECT post_id, COUNT(*) AS n FROM middle_comments WHERE removed_at IS NULL GROUP BY post_id")
        .all()
        .map((row) => [row.post_id, row.n])
    ),
  add({ postId, userId, body }) {
    return Number(
      db.prepare("INSERT INTO middle_comments (post_id, user_id, body, created_at) VALUES (?, ?, ?, ?)").run(postId, userId, body, now()).lastInsertRowid
    );
  },
  /** one taken away is kept, hidden, with who took it away and when */
  remove: (id, by) => db.prepare("UPDATE middle_comments SET removed_at = ?, removed_by = ? WHERE id = ? AND removed_at IS NULL").run(now(), by, id),
};

/** what was said, as plain words: paragraphs and line breaks, and nothing in it that is read as anything else */
export const said = (body) =>
  String(body ?? "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("");
