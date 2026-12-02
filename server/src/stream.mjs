/*
 * The stream of thought: everything the main admin writes on Stream, kept
 * in the order it was written. Most of it was sent to the group chats as it
 * was written (relay.mjs); some was written only to be kept.
 *
 * How a thing went to each chat is remembered for a while, so that what did
 * not go can be sent again, and its files only until they have gone. A
 * thought is its words, the names of its files and the names of the chats it
 * was sent to, and stays when those are forgotten. It is taken away only by
 * whoever keeps the stream pressing for that, one thought at a time.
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

export const thoughts = {
  byId: (id) => read(db.prepare(`${SELECT} WHERE thoughts.id = ?`).get(id)),
  /** the thought that one thing sent was, if it is kept */
  byDispatch: (dispatchId) => read(db.prepare(`${SELECT} WHERE thoughts.dispatch_id = ?`).get(dispatchId)),
  count: () => db.prepare("SELECT COUNT(*) AS n FROM thoughts").get().n,

  /**
   * Keeps a thought. `files` are the names of what went with it and `chats` the chats it was
   * sent to, each { name, platform }; `dispatchId` is the sending of it, where it was sent.
   */
  keep({ userId, body, files = [], chats = [], dispatchId = null }) {
    return Number(
      db
        .prepare("INSERT INTO thoughts (user_id, body, files, sent_to, dispatch_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(
          userId,
          body,
          JSON.stringify(files.map(String)),
          JSON.stringify(chats.map(({ name, platform }) => ({ name, platform }))),
          dispatchId,
          now()
        ).lastInsertRowid
    );
  },

  /**
   * The stream, newest first, `SHOWN` at a time: those before the thought `before`, or the
   * latest. Gives { thoughts, earlier }, `earlier` being what to ask for the next of them by,
   * or null where there are no more.
   */
  page({ before = null } = {}) {
    const rows = db
      .prepare(`${SELECT} WHERE (?1 IS NULL OR thoughts.id < ?1) ORDER BY thoughts.id DESC LIMIT ?2`)
      .all(before, SHOWN + 1);
    const shown = rows.slice(0, SHOWN);
    return { thoughts: shown.map(read), earlier: rows.length > SHOWN ? shown.at(-1).id : null };
  },

  /** takes one thought out of the stream; what it was sent to keeps it */
  remove: (id) => db.prepare("DELETE FROM thoughts WHERE id = ?").run(id),
};
