/*
 * Roles: what someone is here, in the words its keeper has for it. Reverend
 * Mother, Sister (QUB), Outer Party; and whatever else an admin types, which
 * is a role from then on for as long as anyone has it.
 *
 * A role is a name and nothing more. What someone may do is said elsewhere:
 * by their being an admin or a member, and by the permissions a sub-admin is
 * given (see permissions.mjs). It is kept in users.title, and for someone
 * invited who has not come yet in contacts.title, to be theirs when they do.
 */

import { db } from "./db.mjs";

/* the roles there are before any is typed */
export const ROLES = ["Reverend Mother", "Sister (QUB)", "Outer Party"];

const MOST = 40;

/* what the list of roles sends when a new one is to be typed */
export const NEW_ROLE = "+";

/** every role there is: those above, and after them any other that someone has, in the order of the alphabet */
export function roles() {
  const used = db
    .prepare(
      `SELECT title FROM users WHERE title IS NOT NULL AND title <> ''
       UNION SELECT title FROM contacts WHERE title IS NOT NULL AND title <> ''`
    )
    .all()
    .map((row) => row.title);
  const known = new Set(ROLES.map((role) => role.toLowerCase()));
  const more = used.filter((role) => !known.has(role.toLowerCase())).sort((a, b) => a.localeCompare(b));
  return [...ROLES, ...more];
}

/**
 * The role a form says, as { title, error }: `get` reads a field of the form
 * by name. One typed in `new_role` is the role, whatever the list says, so
 * that a role is made by typing it; a role that is already there is taken as
 * it is written there, whatever its capitals. Nothing chosen is no role.
 */
export function readRole(get) {
  const typed = String(get("new_role") ?? "").replace(/\s+/g, " ").trim();
  const chosen = String(get("role") ?? "").trim();
  if (typed.length > MOST) return { title: "", error: `Keep a role under ${MOST} characters.` };
  const all = roles();
  const said = typed || (chosen === NEW_ROLE ? "" : chosen);
  if (!said) return { title: "", error: null };
  const known = all.find((role) => role.toLowerCase() === said.toLowerCase());
  // only a role that was typed can be a new one: the list sends what it offered
  if (!known && !typed) return { title: "", error: "There is no such role. Type it to make it one." };
  return { title: known || typed, error: null };
}
