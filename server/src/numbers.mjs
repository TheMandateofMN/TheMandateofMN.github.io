/*
 * Those who are invited, their telephone numbers, and the accounts that
 * wait for them.
 *
 * An admin puts people down one by one, in order, each with a number, an
 * address for letters, both or neither, with the screen name proposed for
 * them and the role they are to have. Whoever is invited is given a link by
 * which they take up the account that waits for them: they keep the screen
 * name or choose another, choose a password, and are in. The link
 * reaches them in a text the forum sends to their number, or an admin has
 * it made and passes it on by hand. The account is made when it is taken
 * up, so that until then nothing of theirs stands among the members. A link
 * nobody uses runs out after ninety days, and with it the account; nobody
 * who has not taken theirs up is texted about it more than twice.
 *
 * A number is never kept as it is. It is sealed with a key the database does
 * not hold (NUMBERS_KEY, from the environment), so that the database alone,
 * a copy of it, or a backup, gives no number away; and beside it is kept a
 * keyed mark of the number, by which the same number put down twice is
 * known without either being read. Numbers are opened for the admins' own
 * pages and for the moment of sending, and are written nowhere else: not in
 * what the server logs, not in what is kept of each text. An address for
 * letters is sealed the same way, and is no more to be read without the key.
 */

import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { config } from "./config.mjs";
import { db, now, transaction, users } from "./db.mjs";

/* ------------------------------------------------------------ the seal */

const SHORTEST_KEY = 32;

/** whether there is a key to seal numbers with: without one, none is kept */
export const canKeep = () => config.numbersKey.length >= SHORTEST_KEY;

/* two keys from the one secret, so that the mark of a number says nothing of how it is sealed */
let made = null;
function keys() {
  if (!canKeep()) throw new Error("NUMBERS_KEY is not set, or is shorter than 32 characters: no number can be kept or read.");
  made ??= {
    seal: Buffer.from(hkdfSync("sha256", config.numbersKey, "gesserit", "numbers: seal", 32)),
    mark: Buffer.from(hkdfSync("sha256", config.numbersKey, "gesserit", "numbers: mark", 32)),
  };
  return made;
}

/** a number sealed for keeping: what it is cannot be read, nor changed unnoticed, without the key */
export function seal(number) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keys().seal, iv);
  const sealed = Buffer.concat([cipher.update(number, "utf8"), cipher.final()]);
  return Buffer.concat([iv, sealed, cipher.getAuthTag()]).toString("base64");
}

/** the number that was sealed; throws if it was sealed with another key, or has been altered */
export function open(sealed) {
  const all = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", keys().seal, all.subarray(0, 12));
  decipher.setAuthTag(all.subarray(all.length - 16));
  return Buffer.concat([decipher.update(all.subarray(12, all.length - 16)), decipher.final()]).toString("utf8");
}

/** what the same number always comes to, and no other does, for whoever holds the key */
export const markOf = (number) => createHmac("sha256", keys().mark).update(number).digest("hex");

/**
 * A number as it was typed, made the one way a number is written to be
 * dialled from anywhere: +14155550100. Ten digits are taken to be a number
 * in the United States or Canada. Null if it is not a number.
 */
export function dialled(typed) {
  const said = String(typed ?? "").trim();
  if (!/^\+?[\d\s().-]+$/.test(said)) return null;
  const digits = said.replace(/\D/g, "");
  const number = said.startsWith("+") ? digits : digits.length === 10 ? `1${digits}` : digits.length === 11 && digits[0] === "1" ? digits : "";
  return /^[1-9]\d{7,14}$/.test(number) ? `+${number}` : null;
}

/** a number with all but its last four digits covered, for a list that may be looked at over a shoulder */
export const covered = (number) => `${"•".repeat(Math.max(0, number.length - 5))} ${number.slice(-4)}`;

/** an address for letters as it was typed, if it is one: someone@somewhere.org. Null if it is not */
export function addressed(typed) {
  const said = String(typed ?? "").trim();
  return said.length <= 254 && /^[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[^\s@<>"',;:.]{2,}$/.test(said) ? said : null;
}

/** an address with all but its first letter and where it is kept covered: a•••@example.org */
export const coveredAddress = (address) => `${address[0]}•••${address.slice(address.lastIndexOf("@"))}`;

/* what a screen name is made of: what someone signs in with, and is tagged by */
export const SCREEN_NAME = /^[A-Za-z0-9._-]{2,32}$/;
export const SCREEN_NAME_SAYS = "A screen name is 2 to 32 letters, digits, dots, dashes or underscores.";

/* ------------------------------------------------------- those invited */

const CONTACT = `SELECT contacts.*, users.username AS username, users.texts AS wants, users.active AS member_active,
                        (SELECT MAX(expires_at) FROM invitations WHERE invitations.contact_id = contacts.id) AS link_until
                 FROM contacts LEFT JOIN users ON users.id = contacts.user_id`;
const IN_ORDER = "ORDER BY contacts.position, contacts.id";

const hashOf = (token) => createHash("sha256").update(token).digest("hex");

/** a screen name made from someone's name: "Claire O'Brien" is claire.obrien, and the second of them claire.obrien2 */
export function signInNameFor(name) {
  const plain = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 28);
  const base = plain.length >= 2 ? plain : "guest";
  for (let n = 1; ; n++) {
    const username = n === 1 ? base : `${base}${n}`;
    if (!users.byUsername(username)) return username;
  }
}

/** the screen name someone is offered as they come in: the one proposed for them, while nobody has it, or one made from their name */
export const screenNameFor = (found) =>
  found.screen_name && !users.byUsername(found.screen_name) ? found.screen_name : signInNameFor(found.name);

export const contacts = {
  all: () => db.prepare(`${CONTACT} ${IN_ORDER}`).all(),
  byId: (id) => db.prepare(`${CONTACT} WHERE contacts.id = ?`).get(id) ?? null,
  byUser: (userId) => db.prepare(`${CONTACT} WHERE contacts.user_id = ?`).get(userId) ?? null,
  count: () => db.prepare("SELECT COUNT(*) AS n FROM contacts").get().n,
  /** whether a number is already put down, for someone other than `except` */
  taken: (number, except = 0) =>
    Boolean(db.prepare("SELECT 1 FROM contacts WHERE number_mark = ? AND id <> ?").get(markOf(number), except)),

  /**
   * Puts someone down, after everyone who is there already. `number` and
   * `email` are null for someone who has none here; `screenName` is the one
   * proposed for them, and `title` the role they are to have, either of
   * which may be left out. `shell` is which layer of the inner site they are
   * to be of when they come: the middle shell, as a sister, unless it says
   * "core".
   */
  add({ name, number = null, email = null, screenName = null, title = null, shell = null }) {
    const position = db.prepare("SELECT COALESCE(MAX(position), 0) + 1 AS next FROM contacts").get().next;
    return Number(
      db
        .prepare(
          `INSERT INTO contacts (position, name, number, number_mark, email, screen_name, title, created_at, shell)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(position, name, number && seal(number), number && markOf(number), email && seal(email), screenName || null, title || null, now(), shell === "core" ? "core" : "middle")
        .lastInsertRowid
    );
  },

  /**
   * Puts down a number for someone who is a member already and was never on the list: one who
   * was added by hand, before there were invitations or beside them. They are on it as one who
   * has come, at its end, so that the log has their number with their name.
   */
  addFor(user, number) {
    const position = db.prepare("SELECT COALESCE(MAX(position), 0) + 1 AS next FROM contacts").get().next;
    const at = now();
    return Number(
      db
        .prepare(
          `INSERT INTO contacts (position, name, number, number_mark, user_id, accepted_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(position, user.name, seal(number), markOf(number), user.id, at, at).lastInsertRowid
    );
  },

  /**
   * Changes what is kept of someone. With `number` left out their number
   * stays as it is; null deletes it; and so with `email`, `screenName` and
   * `title`. That a number asked for nothing more is not held against
   * another put in its place. `shell`, where it is said, is which layer they
   * are to be of when they come.
   */
  change(id, { name, number, email, screenName, title, shell }) {
    transaction(() => {
      db.prepare("UPDATE contacts SET name = ? WHERE id = ?").run(name, id);
      if (number !== undefined) {
        const mark = number && markOf(number);
        db.prepare(
          `UPDATE contacts SET number = ?, number_mark = ?,
             stopped_at = CASE WHEN number_mark IS ? THEN stopped_at ELSE NULL END
           WHERE id = ?`
        ).run(number && seal(number), mark, mark, id);
      }
      if (email !== undefined) db.prepare("UPDATE contacts SET email = ? WHERE id = ?").run(email && seal(email), id);
      if (screenName !== undefined) db.prepare("UPDATE contacts SET screen_name = ? WHERE id = ?").run(screenName || null, id);
      if (title !== undefined) db.prepare("UPDATE contacts SET title = ? WHERE id = ?").run(title || null, id);
      if (shell !== undefined) db.prepare("UPDATE contacts SET shell = ? WHERE id = ?").run(shell === "core" ? "core" : "middle", id);
    });
  },

  /** the role someone is to have when they come, in its keeper's words, or none */
  setTitle: (id, title) => db.prepare("UPDATE contacts SET title = ? WHERE id = ?").run(title || null, id),

  /** moves someone to the `place`th of the list, counting from one, and closes the others up */
  move(id, place) {
    transaction(() => {
      const order = contacts.all().map((each) => each.id).filter((each) => each !== id);
      order.splice(Math.min(Math.max(place, 1), order.length + 1) - 1, 0, id);
      const set = db.prepare("UPDATE contacts SET position = ? WHERE id = ?");
      order.forEach((each, i) => set.run(i + 1, each));
    });
  },

  /**
   * Takes someone off the list, and their number with them: a link they
   * were sent leads nowhere from then on. An account they have taken up is
   * theirs, and stays, though it is sent no more texts.
   */
  remove: (id) => db.prepare("DELETE FROM contacts WHERE id = ?").run(id),

  /** the carrier says this number has asked to be sent nothing more */
  stopped: (id) => db.prepare("UPDATE contacts SET stopped_at = COALESCE(stopped_at, ?) WHERE id = ?").run(now(), id),

  /**
   * Those with a number here who are to be told of something by a text: of
   * every new piece, those who are told of `pieces`; of any other change to
   * the corpus, those who asked to be told of the `corpus`, who are told of
   * a new piece as well. They are of the hidden core, all of them: a sister
   * is told of nothing that is published there.
   */
  wanting(key = "pieces") {
    const asked = (each) => `(' ' || users.texts || ' ') LIKE '% ${each} %'`;
    const wanted = key === "pieces" ? `${asked("pieces")} OR ${asked("corpus")}` : asked("corpus");
    return db
      .prepare(
        `${CONTACT} WHERE contacts.number IS NOT NULL AND contacts.accepted_at IS NOT NULL AND contacts.stopped_at IS NULL
           AND users.active = 1 AND (users.role = 'admin' OR users.shell = 'core') AND (${wanted}) ${IN_ORDER}`
      )
      .all();
  },
};

/* ------------------------------------------------------- the invitation */

/** whether someone can be texted, once more, about the account that waits for them */
export const canTell = (contact) =>
  Boolean(contact.number) && !contact.accepted_at && !contact.stopped_at && contact.told < config.mostTellings;

/** whether a link can be made for someone to be handed: for anyone who has not come in, however often */
export const canLink = (contact) => !contact.accepted_at;

/** whether the link someone was last given still stands */
export const linkStands = (contact) => !contact.accepted_at && Boolean(contact.link_until) && contact.link_until > now();

/**
 * Makes a new link for someone to take up their account by, good for ninety
 * days. Gives back the link's token, which is kept nowhere: only its hash
 * is. A link they had before stands until this one is settled on, so that a
 * text that does not go takes nothing from them.
 */
export function invite(contact) {
  const token = randomBytes(18).toString("base64url");
  const until = new Date(Date.now() + config.inviteDays * 24 * 60 * 60 * 1000).toISOString();
  transaction(() => {
    db.prepare("INSERT INTO invitations (token_hash, contact_id, expires_at) VALUES (?, ?, ?)").run(hashOf(token), contact.id, until);
    db.prepare("UPDATE contacts SET lapsed_at = NULL WHERE id = ?").run(contact.id);
  });
  return token;
}

/** the link has reached them, or is in an admin's hands to pass on: it is the one they have, and any before it ends */
export const settle = (contactId, token) =>
  db.prepare("DELETE FROM invitations WHERE contact_id = ? AND token_hash <> ?").run(contactId, hashOf(token));

/** a link was made to be passed on by hand, which is not a text and is not counted as one */
export const linked = (contactId) => db.prepare("UPDATE contacts SET linked_at = ? WHERE id = ?").run(now(), contactId);

/** the text went: they have been written to once more */
export const told = (contactId) =>
  db.prepare("UPDATE contacts SET told = told + 1, told_at = ? WHERE id = ?").run(now(), contactId);

/** the text did not go: the link made for it leads nowhere, and one they had before is as it was */
export const uninvite = (token) => db.prepare("DELETE FROM invitations WHERE token_hash = ?").run(hashOf(token));

/** the invitation a link leads to, with whose it is, while it lasts */
export function invitation(token) {
  if (!/^[\w-]{20,64}$/.test(String(token))) return null;
  return (
    db
      .prepare(
        `SELECT invitations.contact_id, contacts.name, contacts.screen_name, contacts.title, contacts.shell
         FROM invitations JOIN contacts ON contacts.id = invitations.contact_id
         WHERE invitations.token_hash = ? AND invitations.expires_at > ? AND contacts.accepted_at IS NULL`
      )
      .get(hashOf(token), now()) ?? null
  );
}

/**
 * The account is taken up: it is made, with the screen name and the
 * password its member chose and the role that was set down for them, in
 * the layer that was set down for them, which is the middle shell unless an
 * admin said the core; and the link that led to it is spent. Gives back the
 * new member's id.
 */
export function accept(found, { username, passwordHash }) {
  return transaction(() => {
    const userId = users.create({ username, name: found.name, passwordHash, title: found.title, shell: found.shell === "core" ? "core" : "middle" });
    db.prepare("UPDATE contacts SET user_id = ?, accepted_at = ? WHERE id = ?").run(userId, now(), found.contact_id);
    db.prepare("DELETE FROM invitations WHERE contact_id = ?").run(found.contact_id);
    return userId;
  });
}

/**
 * Lets go of the accounts that were not taken up in the time they were
 * given: the link that led to each is deleted, and there is nothing else of
 * it. Whoever it waited for stays on the list, to be invited again if the
 * main admin chooses. Gives back how many lapsed.
 */
export function lapse() {
  return transaction(() => {
    db.prepare("DELETE FROM invitations WHERE expires_at <= ?").run(now());
    return Number(
      db
        .prepare(
          `UPDATE contacts SET lapsed_at = ?
           WHERE (told > 0 OR linked_at IS NOT NULL) AND accepted_at IS NULL AND lapsed_at IS NULL
             AND NOT EXISTS (SELECT 1 FROM invitations WHERE invitations.contact_id = contacts.id)`
        )
        .run(now()).changes
    );
  });
}

/* ------------------------------------------------- what was sent, and how */

export const sent = {
  /** `detail` says how it failed, in words that name no number */
  record: ({ contactId, kind, postId = null, ok, detail = null }) =>
    db
      .prepare("INSERT INTO texts (contact_id, kind, post_id, ok, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(contactId, kind, postId, ok ? 1 : 0, detail, now()),
  /** the last thing that happened with each of those invited, by their id */
  latest: () =>
    new Map(
      db
        .prepare("SELECT * FROM texts WHERE id IN (SELECT MAX(id) FROM texts GROUP BY contact_id)")
        .all()
        .map((row) => [row.contact_id, row])
    ),
  /** who has already been sent a text about a piece */
  aboutPost: (postId) =>
    new Set(db.prepare("SELECT DISTINCT contact_id FROM texts WHERE post_id = ? AND kind = 'piece' AND ok = 1").all(postId).map((row) => row.contact_id)),
};

/**
 * What a member is told of, as the keys kept for them: `pieces`, every new piece, which a member
 * is told of unless they say otherwise; and `corpus`, every change to the corpus, a work added
 * to the foundations among them.
 */
export const TEXT_KEYS = ["pieces", "corpus"];
export const wantsOf = (user) => String(user?.texts ?? "").split(" ").filter((key) => TEXT_KEYS.includes(key));
export const setWants = (userId, keys) =>
  db.prepare("UPDATE users SET texts = ? WHERE id = ?").run(TEXT_KEYS.filter((key) => keys.includes(key)).join(" "), userId);
