/*
 * Roles: what someone is here, in the words its keeper has for it. Reverend
 * Mother, Sister (QUB), Outer Party; and whatever else an admin types, which
 * is a role from then on, until an admin renames it or deletes it.
 *
 * A role is a name and nothing more. What someone may do is said elsewhere:
 * by their being an admin or a member, and by the permissions a sub-admin is
 * given (see permissions.mjs). The roles there are, are a list (the table
 * `roles`), in the order they are offered in. The one someone has is kept by
 * its name in users.title, and for someone invited who has not come yet in
 * contacts.title, to be theirs when they do: renaming a role renames it for
 * everyone who has it, and deleting one leaves them with none.
 */

import { db, now, transaction } from "./db.mjs";

/* the roles there were before any was typed: the list of them began as these (see the migration that made it) */
export const ROLES = ["Reverend Mother", "Sister (QUB)", "Outer Party"];

const MOST = 40;

/* what the list of roles sends when a new one is to be typed, and when the roles themselves are to be changed */
export const NEW_ROLE = "+";
export const EDIT_ROLES = "~";

const tidy = (typed) => String(typed ?? "").replace(/\s+/g, " ").trim();

/* every role anyone has that is not on the list: there is none, unless a role was given some other way than through these pages */
const strays = () =>
  db
    .prepare(
      `SELECT title FROM (
         SELECT title FROM users WHERE title IS NOT NULL AND title <> ''
         UNION SELECT title FROM contacts WHERE title IS NOT NULL AND title <> ''
       ) WHERE title COLLATE NOCASE NOT IN (SELECT name FROM roles)
       ORDER BY title COLLATE NOCASE`
    )
    .all()
    .map((row) => row.title);

/** every role there is, in the order they are offered in */
export function roles() {
  const listed = db.prepare("SELECT name FROM roles ORDER BY position, id").all().map((row) => row.name);
  return [...listed, ...strays()];
}

/** the roles as they are kept, for the page they are changed on: each with its id and how many have it, members and those invited */
export const roleList = () =>
  db
    .prepare(
      `SELECT roles.id, roles.name,
         (SELECT COUNT(*) FROM users WHERE users.title = roles.name COLLATE NOCASE)
         + (SELECT COUNT(*) FROM contacts WHERE contacts.title = roles.name COLLATE NOCASE AND contacts.accepted_at IS NULL) AS held
       FROM roles ORDER BY roles.position, roles.id`
    )
    .all();

export const roleById = (id) => db.prepare("SELECT id, name FROM roles WHERE id = ?").get(id) ?? null;

/** what is the matter with a name for a role, if anything; `except` is the role whose name it is to be */
function nameProblem(name, except = 0) {
  if (!name) return "Give the role a name.";
  if (name.length > MOST) return `Keep a role under ${MOST} characters.`;
  if (name === NEW_ROLE || name === EDIT_ROLES) return "A role is called by a word.";
  const same = db.prepare("SELECT id FROM roles WHERE name = ? COLLATE NOCASE").get(name);
  return same && same.id !== except ? "There is a role of that name already." : null;
}

/** puts a role on the list, at its end, unless it is there; gives back what is the matter with it, or null */
export function addRole(typed) {
  const name = tidy(typed);
  const problem = nameProblem(name);
  if (problem) return problem;
  db.prepare("INSERT INTO roles (name, position, created_at) VALUES (?, (SELECT COALESCE(MAX(position), 0) + 1 FROM roles), ?)").run(name, now());
  return null;
}

/**
 * Renames a role, for everyone who has it and everyone who is to have it
 * when they come. Gives back what is the matter with the name, or null.
 */
export function renameRole(id, typed) {
  const role = roleById(id);
  const name = tidy(typed);
  const problem = nameProblem(name, id);
  if (problem) return problem;
  if (name === role.name) return null;
  transaction(() => {
    db.prepare("UPDATE users SET title = ? WHERE title = ? COLLATE NOCASE").run(name, role.name);
    db.prepare("UPDATE contacts SET title = ? WHERE title = ? COLLATE NOCASE").run(name, role.name);
    db.prepare("UPDATE roles SET name = ? WHERE id = ?").run(name, id);
  });
  return null;
}

/** puts the roles in the order given, the first first: the order they are listed in, and offered in */
export function arrangeRoles(ids) {
  const set = db.prepare("UPDATE roles SET position = ? WHERE id = ?");
  transaction(() => ids.forEach((id, i) => set.run(i + 1, id)));
}

/**
 * Deletes a role: it is offered no longer, and whoever had it has none.
 * This is done only by an admin who presses the button for it, having been
 * told how many have the role.
 */
export function removeRole(id) {
  const role = roleById(id);
  transaction(() => {
    db.prepare("UPDATE users SET title = NULL WHERE title = ? COLLATE NOCASE").run(role.name);
    db.prepare("UPDATE contacts SET title = NULL WHERE title = ? COLLATE NOCASE").run(role.name);
    db.prepare("DELETE FROM roles WHERE id = ?").run(id);
  });
}

/**
 * The role a form says, as { title, error }: `get` reads a field of the form
 * by name. One typed in `new_role` is the role, whatever the list says, so
 * that a role is made by typing it, and is on the list from then on; a role
 * that is already there is taken as it is written there, whatever its
 * capitals. Nothing chosen is no role.
 */
export function readRole(get) {
  const typed = tidy(get("new_role"));
  const chosen = String(get("role") ?? "").trim();
  if (typed.length > MOST) return { title: "", error: `Keep a role under ${MOST} characters.` };
  const all = roles();
  const said = typed || (chosen === NEW_ROLE || chosen === EDIT_ROLES ? "" : chosen);
  if (!said) return { title: "", error: null };
  const known = all.find((role) => role.toLowerCase() === said.toLowerCase());
  // only a role that was typed can be a new one: the list sends what it offered
  if (!known && !typed) return { title: "", error: "There is no such role. Type it to make it one." };
  if (!known) {
    const problem = addRole(typed);
    if (problem) return { title: "", error: problem };
  }
  return { title: known || typed, error: null };
}
