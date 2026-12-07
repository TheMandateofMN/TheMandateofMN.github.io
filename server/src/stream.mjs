/*
 * The stream of thought: everything the main admin writes on Stream, kept
 * in the order it was written. Most of it was sent to the group chats as it
 * was written (relay.mjs); some was written only to be kept here; and some
 * was brought over from a chat kept elsewhere (bin/stream-import.mjs).
 * Every member reads it, and may say something under a thought.
 *
 * How a thing went to each chat is remembered for a while, so that what did
 * not go can be sent again, and its files only until they have gone. A
 * thought is its words, the names of its files and the names of the chats it
 * was sent to, and stays when those are forgotten. It is taken away only by
 * whoever keeps the stream pressing for that, one thought at a time, and
 * what was said under it goes with it. A reply is taken away by whoever
 * wrote it, or by the keeper of the stream, likewise one at a time.
 */

import { db, now } from "./db.mjs";
import { deliveries, dispatches } from "./relay.mjs";

/** how many are shown at a time */
export const SHOWN = 30;

const listOf = (kept) => {
  try {
    const list = JSON.parse(kept);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

/** a thought as it is read: its files' names and its chats as lists, and how it is going while that is remembered */
function read(row) {
  if (!row) return null;
  const sending = row.dispatch_id && dispatches.byId(row.dispatch_id) ? { id: row.dispatch_id, deliveries: deliveries.of(row.dispatch_id) } : null;
  return { ...row, files: listOf(row.files), sent_to: listOf(row.sent_to), sending };
}

const SELECT = `SELECT thoughts.*, users.name AS author FROM thoughts LEFT JOIN users ON users.id = thoughts.user_id`;

/* the longest a reply can be */
export const MOST_REPLY = 4000;

const REPLY = `SELECT thought_replies.*, users.name AS author, users.username AS author_username
  FROM thought_replies LEFT JOIN users ON users.id = thought_replies.user_id`;

/** what members have said under the thoughts: the oldest first under each */
export const replies = {
  byId: (id) => db.prepare(`${REPLY} WHERE thought_replies.id = ?`).get(id) ?? null,
  of: (thoughtId) => db.prepare(`${REPLY} WHERE thought_replies.thought_id = ? ORDER BY thought_replies.id`).all(thoughtId),
  add: ({ thoughtId, userId, body }) =>
    Number(
      db.prepare("INSERT INTO thought_replies (thought_id, user_id, body, created_at) VALUES (?, ?, ?, ?)").run(thoughtId, userId, body, now())
        .lastInsertRowid
    ),
  /** takes one reply away: its author's to do, or the keeper of the stream's */
  remove: (id) => db.prepare("DELETE FROM thought_replies WHERE id = ?").run(id),
};

export const thoughts = {
  byId: (id) => read(db.prepare(`${SELECT} WHERE thoughts.id = ?`).get(id)),
  /** the thought that one thing sent was, if it is kept */
  byDispatch: (dispatchId) => read(db.prepare(`${SELECT} WHERE thoughts.dispatch_id = ?`).get(dispatchId)),
  count: () => db.prepare("SELECT COUNT(*) AS n FROM thoughts").get().n,

  /**
   * Keeps a thought. `files` are the names of what went with it and `chats` the chats it was
   * sent to, each { name, platform }: none, for one written only to be kept here. `dispatchId`
   * is the sending of it, where it was sent. One brought over from elsewhere says where from
   * (`origin`) and when it was written there (`at`).
   */
  keep({ userId, body, files = [], chats = [], dispatchId = null, origin = null, at = null }) {
    return Number(
      db
        .prepare("INSERT INTO thoughts (user_id, body, files, sent_to, dispatch_id, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .run(
          userId,
          body,
          JSON.stringify(files.map(String)),
          JSON.stringify(chats.map(({ name, platform }) => ({ name, platform }))),
          dispatchId,
          origin,
          at ?? now()
        ).lastInsertRowid
    );
  },

  /** whether a thought of these words, written at this moment, is kept already: what is brought over twice is kept once */
  has: ({ body, at }) => Boolean(db.prepare("SELECT 1 FROM thoughts WHERE created_at = ? AND body = ?").get(at, body)),

  /**
   * The stream, newest first, `SHOWN` at a time: those written before the thought `before`,
   * or the latest; each with what has been said under it. It is in the order the thoughts were
   * written in, which for those brought over from elsewhere is not the order they were kept in.
   * Gives { thoughts, earlier }, `earlier` being what to ask for the next of them by, or null
   * where there are no more.
   */
  page({ before = null } = {}) {
    const from = before === null ? null : db.prepare("SELECT id, created_at FROM thoughts WHERE id = ?").get(before);
    const rows = db
      .prepare(
        `${SELECT}
         WHERE (?1 IS NULL OR thoughts.created_at < ?1 OR (thoughts.created_at = ?1 AND thoughts.id < ?2))
         ORDER BY thoughts.created_at DESC, thoughts.id DESC LIMIT ?3`
      )
      .all(from?.created_at ?? null, from?.id ?? null, SHOWN + 1);
    const shown = rows.slice(0, SHOWN);
    return {
      thoughts: shown.map((row) => ({ ...read(row), replies: replies.of(row.id) })),
      earlier: rows.length > SHOWN ? shown.at(-1).id : null,
    };
  },

  /** takes one thought out of the stream; what it was sent to keeps it */
  remove: (id) => db.prepare("DELETE FROM thoughts WHERE id = ?").run(id),
};
