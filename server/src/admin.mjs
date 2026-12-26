/*
 * What the admin portal may ask of a forum.
 *
 * The portal (server/portal) runs on the machine of whoever keeps the forum,
 * and never opens a database itself. It asks: each request is a small object
 * naming one thing to do, and each reply a small object saying what came of
 * it. bin/admin.mjs carries them, on this machine or over `fly ssh` into the
 * machine on Fly.io, so the portal manages either forum the same way.
 *
 * This is the server's own hand, like bin/add-user.mjs: it answers to whoever
 * can run programs on the forum's machine, and so may do what no page of the
 * forum lets even an admin do, such as make another admin. What it keeps to
 * is what holds the forum together: there is always an admin, nobody who has
 * been removed holds anything, a sister holds nothing of the core's, and no
 * password is shown twice or written down. What it does to members goes into the same record as what admins do.
 *
 * It tells of what members did (wrote, noted, said, signed in), never of
 * what they wrote: titles, but no text, and nothing said in a conversation.
 */

import { statSync } from "node:fs";
import { join } from "node:path";
import { PROTOCOL } from "./admin-wire.mjs";
import { destroySessionOf, destroySessionsFor, generatePassword, hashPassword } from "./auth.mjs";
import { config } from "./config.mjs";
import { adminLog, db, now, users } from "./db.mjs";
import { isSister, isSubAdmin, permissionKeys, PERMISSIONS, shellOf, standing } from "./permissions.mjs";
import { canDraw } from "./tex.mjs";

/** a request that cannot be done, and why, in words for whoever asked */
class Refusal extends Error {}
const refuse = (message) => {
  throw new Refusal(message);
};

const count = (sql, ...values) => db.prepare(sql).get(...values).n;

/* ---------------------------------------------------------------- members */

/** the member a request is about, by id */
function theMember(request) {
  const id = Number(request.id);
  const member = Number.isSafeInteger(id) && id > 0 ? users.byId(id) : null;
  return member ?? refuse("There is no such member.");
}

const activeAdmins = () => count("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1");

/** everyone, with what each is and what is known of what they have done; never a hash */
function members() {
  const at = now();
  const main = users.main()?.id ?? null;
  const rows = db
    .prepare(
      `SELECT users.id, users.username, users.name, users.role, users.permissions, users.active, users.shell, users.mentat,
              users.created_at, users.signed_in_at,
              (SELECT COUNT(*) FROM sessions WHERE sessions.user_id = users.id AND sessions.expires_at > ?) AS sessions,
              (SELECT MAX(seen_at) FROM sessions WHERE sessions.user_id = users.id AND sessions.expires_at > ?) AS seen_at,
              (SELECT COUNT(*) FROM posts WHERE posts.author_id = users.id AND posts.status = 'published') AS posts,
              (SELECT COUNT(*) FROM notes WHERE notes.user_id = users.id AND notes.removed_at IS NULL) AS notes,
              (SELECT COUNT(*) FROM messages
                WHERE messages.user_id = users.id AND messages.kind = 'said' AND messages.removed_at IS NULL) AS messages
       FROM users ORDER BY users.active DESC, users.name COLLATE NOCASE`
    )
    .all(at, at);
  return {
    members: rows.map((row) => ({
      ...row,
      active: Boolean(row.active),
      main: row.id === main,
      // which layer of the inner site they are of, and whether they are the Mentat (src/shells.mjs)
      shell: shellOf(row),
      mentat: Boolean(row.mentat) && Boolean(row.active) && !isSister(row),
      permissions: row.role === "admin" || isSister(row) ? [] : permissionKeys(row.permissions),
      standing: standing(row),
    })),
    // what a sub-admin can be given, as this forum knows it
    permissions: PERMISSIONS,
  };
}

async function add(request) {
  const name = String(request.name ?? "").trim().replace(/\s+/g, " ");
  const username = String(request.username ?? "").trim();
  const role = request.role === "admin" ? "admin" : "member";
  if (!name || name.length > 80) refuse("Give their name, up to 80 characters.");
  if (!/^[A-Za-z0-9._-]{2,32}$/.test(username))
    refuse("A screen name is 2 to 32 letters, digits, dots, dashes or underscores.");
  if (users.byUsername(username)) refuse("That screen name is taken.");
  // whoever is added is a sister, of the middle shell, unless it is said that they are of the core; an admin is
  const shell = role === "admin" || request.shell === "core" ? "core" : "middle";
  const password = generatePassword();
  const id = users.create({ username, name, role, shell, passwordHash: await hashPassword(password) });
  adminLog.record({ action: "added", member: id, detail: role === "admin" ? "as an admin" : shell === "core" ? "to the hidden core" : "as a sister" });
  return { issued: { id, name, username, role, shell, password } };
}

/** a new password, shown this once; wherever they were signed in, they no longer are */
async function password(request) {
  const member = theMember(request);
  const issued = generatePassword();
  users.setPassword(member.id, await hashPassword(issued));
  destroySessionsFor(member.id);
  adminLog.record({ action: "password", member: member.id });
  return { issued: { id: member.id, name: member.name, username: member.username, password: issued } };
}

/** makes a member an admin, or an admin a member again */
function role(request) {
  const member = theMember(request);
  const to = request.role === "admin" ? "admin" : request.role === "member" ? "member" : refuse("A member is an admin or a member.");
  if (member.role === to) return { member: member.id, name: member.name };
  if (to === "admin") {
    if (!member.active) refuse("Restore them first: someone who has been removed can do nothing here.");
    users.setRole(member.id, "admin");
    // an admin needs no permissions, and should not find old ones waiting if made a member again
    users.setPermissions(member.id, []);
  } else {
    if (member.active && activeAdmins() <= 1)
      refuse(`${member.name} is the only admin. Make someone else an admin first, or nobody could manage the forum.`);
    users.setRole(member.id, "member");
  }
  adminLog.record({ action: "role", member: member.id, detail: to });
  return { member: member.id, name: member.name };
}

/** what a member may do besides what every member may; with none, a member and nothing more */
function permissions(request) {
  const member = theMember(request);
  if (member.role === "admin") refuse("An admin can already do everything.");
  if (!member.active) refuse("Restore them first: someone who has been removed can do nothing here.");
  if (isSister(member)) refuse("A sister holds nothing in the core. Bring them into the core first.");
  const keys = permissionKeys(Array.isArray(request.keys) ? request.keys : []);
  users.setPermissions(member.id, keys);
  adminLog.record({ action: "permissions", member: member.id, detail: keys.join(" ") });
  return { member: member.id, name: member.name, permissions: keys };
}

/**
 * Which layer of the inner site a member is of: brought into the hidden core, or made a sister
 * of the middle shell, who holds nothing the core gave and is not the Mentat.
 */
function shell(request) {
  const member = theMember(request);
  const to = request.shell === "core" ? "core" : request.shell === "middle" ? "middle" : refuse("A member is of the core or of the middle shell.");
  if (member.role === "admin") refuse("An admin is of the hidden core. Make them a member first.");
  if (shellOf(member) === to) return { member: member.id, name: member.name, shell: to };
  users.setShell(member.id, to);
  if (to === "middle") users.setPermissions(member.id, []);
  adminLog.record({ action: "shell", member: member.id, detail: to === "core" ? "into the hidden core" : "to the middle shell" });
  return { member: member.id, name: member.name, shell: to };
}

/** names the Mentat, by whose leave alone a piece is released to the next layer; or, with mentat false, says there is none */
function mentat(request) {
  const member = theMember(request);
  const named = request.mentat !== false;
  if (named && (!member.active || isSister(member))) refuse("The Mentat is one of the hidden core, who can sign in.");
  if (named !== Boolean(member.mentat)) {
    users.setMentat(member.id, named);
    adminLog.record({ action: "mentat", member: member.id, detail: named ? "named" : "no longer" });
  }
  return { member: member.id, name: member.name, mentat: named };
}

/** names the main admin, whose writing is the canon */
function main(request) {
  const member = theMember(request);
  if (member.role !== "admin" || !member.active) refuse("Only an admin can be made the main admin.");
  users.setMain(member.id);
  adminLog.record({ action: "main", member: member.id });
  return { member: member.id, name: member.name };
}

function remove(request) {
  const member = theMember(request);
  if (member.role === "admin") refuse("Make them a member first: an admin cannot be removed.");
  users.setActive(member.id, false);
  users.setPermissions(member.id, []);
  users.setMentat(member.id, false);
  destroySessionsFor(member.id);
  adminLog.record({ action: "removed", member: member.id });
  return { member: member.id, name: member.name };
}

function restore(request) {
  const member = theMember(request);
  users.setActive(member.id, true);
  adminLog.record({ action: "restored", member: member.id });
  return { member: member.id, name: member.name };
}

/** signs a member out everywhere, or out of the one session named */
function signOut(request) {
  const member = theMember(request);
  if (request.session === undefined) {
    const ended = destroySessionsFor(member.id).changes;
    if (ended > 0) adminLog.record({ action: "signed-out", member: member.id });
    return { member: member.id, name: member.name, ended: Number(ended) };
  }
  const ended = destroySessionOf(member.id, Number(request.session)) ? 1 : 0;
  if (ended) adminLog.record({ action: "signed-out", member: member.id, detail: "one session" });
  return { member: member.id, name: member.name, ended };
}

/* --------------------------------------------------------------- activity */

/* What members have done, each as one row: what kind of thing, when, who, and
   the title of what it was done to. A draft is nobody's business until it is
   published, and what was said in a conversation is only counted as said. */
const EVENTS = `
  SELECT CASE WHEN revisions.n = 1 THEN 'published' ELSE 'revised' END AS kind,
         revisions.created_at AS at, revisions.user_id AS user_id,
         posts.id AS post_id, posts.title AS title, NULL AS place, NULL AS detail
    FROM revisions JOIN posts ON posts.id = revisions.post_id
  UNION ALL
  SELECT CASE WHEN notes.parent_id IS NULL THEN 'noted' ELSE 'replied' END,
         notes.created_at, notes.user_id, posts.id, posts.title, NULL, NULL
    FROM notes JOIN posts ON posts.id = notes.post_id
  UNION ALL
  SELECT 'said', messages.created_at, messages.user_id, NULL, NULL, projects.title, rooms.kind
    FROM messages JOIN rooms ON rooms.id = messages.room_id LEFT JOIN projects ON projects.id = rooms.project_id
    WHERE messages.kind = 'said'
  UNION ALL
  SELECT 'page', page_versions.created_at, page_versions.user_id, NULL, pages.title, projects.title, NULL
    FROM page_versions JOIN pages ON pages.id = page_versions.page_id JOIN projects ON projects.id = pages.project_id
  UNION ALL
  SELECT 'suggested', proposals.created_at, proposals.user_id, NULL, pages.title, projects.title, NULL
    FROM proposals JOIN pages ON pages.id = proposals.page_id JOIN projects ON projects.id = pages.project_id
  UNION ALL
  SELECT 'project', projects.created_at, projects.owner_id, NULL, projects.title, NULL, NULL FROM projects
  UNION ALL
  SELECT 'picture', media.created_at, media.user_id, NULL, NULL, NULL, NULL FROM media
  UNION ALL
  SELECT 'signed-in', sessions.created_at, sessions.user_id, NULL, NULL, NULL, sessions.agent FROM sessions
  UNION ALL
  SELECT 'joined', users.created_at, users.id, NULL, NULL, NULL, NULL FROM users
`;

const most = (asked, fallback, ceiling) => {
  const n = Number(asked);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, ceiling) : fallback;
};

/** the latest of what members did, of one member if one is named; where each is signed in; and what was done to members */
function activity(request) {
  const member = request.id === undefined || request.id === null ? null : theMember(request);
  const limit = most(request.limit, 100, 500);
  const of = member ? "WHERE events.user_id = ?" : "";
  const events = db
    .prepare(
      `SELECT events.*, users.name, users.username
       FROM (${EVENTS}) AS events JOIN users ON users.id = events.user_id
       ${of} ORDER BY events.at DESC LIMIT ?`
    )
    .all(...(member ? [member.id, limit] : [limit]));
  const sessions = db
    .prepare(
      `SELECT sessions.rowid AS id, sessions.user_id, sessions.agent, sessions.created_at, sessions.seen_at,
              users.name, users.username
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.expires_at > ? ${member ? "AND sessions.user_id = ?" : ""}
       ORDER BY sessions.seen_at DESC, sessions.rowid DESC`
    )
    .all(...(member ? [now(), member.id] : [now()]));
  const log = adminLog
    .latest(limit)
    .filter((entry) => !member || entry.member_id === member.id || entry.by_id === member.id);
  return {
    member: member && { id: member.id, name: member.name, username: member.username },
    events,
    sessions,
    log,
  };
}

/* --------------------------------------------------------------- overview */

const bytesOf = (path) => statSync(path, { throwIfNoEntry: false })?.size ?? 0;

/** the forum at a glance: who is in it, how much has been written, how it stands */
function overview() {
  const database = join(config.dataDir, "gesserit.db");
  const everyone = users.all();
  const mainAdmin = users.main();
  return {
    members: {
      active: everyone.filter((user) => user.active).length,
      admins: everyone.filter((user) => user.active && user.role === "admin").length,
      subAdmins: everyone.filter((user) => user.active && isSubAdmin(user)).length,
      removed: everyone.filter((user) => !user.active).length,
      // with a live session used in the last quarter of an hour
      here: count(
        "SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE expires_at > ? AND seen_at > ?",
        now(),
        new Date(Date.now() - 15 * 60 * 1000).toISOString()
      ),
    },
    mainAdmin: mainAdmin && { id: mainAdmin.id, name: mainAdmin.name, username: mainAdmin.username },
    writing: {
      posts: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'"),
      drafts: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'draft'"),
      notes: count("SELECT COUNT(*) AS n FROM notes WHERE removed_at IS NULL"),
      messages: count("SELECT COUNT(*) AS n FROM messages WHERE kind = 'said' AND removed_at IS NULL"),
      projects: count("SELECT COUNT(*) AS n FROM projects"),
      pictures: count("SELECT COUNT(*) AS n FROM media"),
    },
    latest: db.prepare(`SELECT MAX(at) AS at FROM (${EVENTS})`).get().at,
    storage: {
      database: bytesOf(database) + bytesOf(`${database}-wal`),
      pictures: Number(db.prepare("SELECT COALESCE(SUM(bytes), 0) AS n FROM media").get().n),
    },
    schema: db.prepare("PRAGMA user_version").get().user_version,
    diagrams: canDraw,
    publicUrl: config.publicUrl,
  };
}

/* ---------------------------------------------------------------- asking */

const ACTIONS = {
  overview,
  members,
  add,
  password,
  role,
  permissions,
  shell,
  mentat,
  main,
  remove,
  restore,
  "sign-out": signOut,
  activity,
};

/** does what one request asks, and answers it; a request that is refused is answered too, with why */
export async function perform(request) {
  const name = String(request?.do ?? "");
  if (!Object.hasOwn(ACTIONS, name))
    return { ok: false, v: PROTOCOL, error: `This forum does not know how to “${name}”. It may be older than the portal: deploy it again.` };
  try {
    return { ok: true, v: PROTOCOL, ...(await ACTIONS[name](request)) };
  } catch (err) {
    if (err instanceof Refusal) return { ok: false, v: PROTOCOL, error: err.message };
    throw err;
  }
}
