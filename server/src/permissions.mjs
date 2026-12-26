/*
 * What a sub-admin may be given leave to do.
 *
 * An admin can do everything here. A member can be made a sub-admin by an
 * admin, who chooses which of an admin's powers they are to have: each is
 * one of the permissions below, and a sub-admin may hold any of them, in any
 * combination. A member who holds none is a member and nothing more.
 *
 * Some things stay with the admins whatever is given: making and unmaking
 * sub-admins, anything done to an admin or to another sub-admin, and naming
 * the main admin, whose writing is the canon.
 *
 * A member's permissions are kept in users.permissions, as their keys with
 * spaces between.
 */

/* each with the few words it goes by and what it lets its holder do, as the page that grants it says it */
export const PERMISSIONS = [
  {
    key: "write",
    name: "Write",
    says: "Write a new piece or add a work to the foundations of the corpus, publish it themselves, and answer a piece with a commentary. Without this or the next, a member adds nothing to the corpus.",
  },
  {
    key: "edit",
    name: "Edit what is written",
    says: "See what is not yet published, and change, publish, take back or delete any piece, the canon included. Say how far along a piece is, whether it is published and whether it is Missionaria, and put the pieces in order. Pin the piece the corpus is drawn around, and write its claims. Drag the titles of the corpus to where they belong.",
  },
  {
    key: "moderate",
    name: "Moderate",
    says: "Remove anyone’s margin note or reply, and any message in a room they can read.",
  },
  {
    key: "members",
    name: "Manage members",
    says: "Issue members new passwords, and remove or restore them. Admins and other sub-admins are out of their reach.",
  },
  {
    key: "projects",
    name: "Oversee projects",
    says: "See every project, the private ones too, with its conversation, and do in each what its owner can.",
  },
];

const KEYS = PERMISSIONS.map((permission) => permission.key);

/**
 * The permissions named in a stored list, or by the boxes ticked in a form,
 * as their keys in the order above. Anything that is not one of them is
 * dropped, so nothing can be granted that is not known here.
 */
export function permissionKeys(value) {
  const named = new Set(Array.isArray(value) ? value.map(String) : String(value ?? "").split(/\s+/));
  return KEYS.filter((key) => named.has(key));
}

/**
 * Which layer of the inner site a member is of (src/shells.mjs says what each is): "core", the
 * hidden core, for an admin and for whoever is said to be of it; and "middle", the middle shell,
 * for everyone else, who are the sisters. Whoever is not said to be of the core is not of it.
 */
export const shellOf = (user) => (user && (user.role === "admin" || user.shell === "core") ? "core" : "middle");

/** whether a member is of the hidden core */
export const inCore = (user) => shellOf(user) === "core";

/** whether a member is a sister, of the middle shell: one who reads what is released to her, and nothing else */
export const isSister = (user) => Boolean(user) && shellOf(user) === "middle";

/** what a member holds, as the permissions themselves: for an admin, every one; for a sister, none */
export const held = (user) => {
  const keys = user.role === "admin" ? KEYS : inCore(user) ? permissionKeys(user.permissions) : [];
  return PERMISSIONS.filter((permission) => keys.includes(permission.key));
};

/**
 * Whether a member may do what a permission lets its holder do: an admin always may. A
 * permission is held in the hidden core and nowhere else: a sister may do none of it, whatever
 * is kept of what she was once given.
 */
export function can(user, key) {
  // a permission misspelt where it is asked about would otherwise be refused to everyone but the admins, and go unnoticed
  if (!KEYS.includes(key)) throw new RangeError(`There is no permission called "${key}".`);
  return Boolean(user) && (user.role === "admin" || (inCore(user) && permissionKeys(user.permissions).includes(key)));
}

/**
 * Whether a member has the page the corpus is kept from, Editorial, which lists every piece: an
 * admin, or a sub-admin who publishes or edits. Everyone else has the corpus, which is theirs to
 * read. Whoever manages the members has a page for that, the Member Log.
 */
export const scribes = (user) => ["write", "edit"].some((key) => can(user, key));

/** a member of the core who is not an admin but has been given some of what an admin may do */
export const isSubAdmin = (user) => user.role !== "admin" && inCore(user) && permissionKeys(user.permissions).length > 0;

/** what someone is here, in a word: "Admin", "Sub-admin" or "Member", of the hidden core; and "Sister", of the middle shell */
export const standing = (user) =>
  user.role === "admin" ? "Admin" : !inCore(user) ? "Sister" : isSubAdmin(user) ? "Sub-admin" : "Member";
