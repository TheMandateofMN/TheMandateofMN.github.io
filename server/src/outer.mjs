/*
 * From the inner site to the outer one.
 *
 * The forum (the inner site) runs on a server of its own and holds what is
 * written. The landing page (the outer site) is a handful of files in a git
 * repository, which GitHub Pages serves. This is the groundwork for sending
 * pieces from the one to the other: the pieces marked Missionaria, which are
 * the ones meant for those outside.
 *
 * WHAT IS HERE, AND WHAT IS NOT. Everything up to the sending is here: the
 * settings, the gathering of what would go, the files it would be written
 * as, and the working out of which of them are new, changed or the same as
 * what the outer site already has. `npm run outer` shows all of that and
 * sends nothing. The sending itself (`send`, at the foot of this file) is
 * deliberately not written yet, and says so. Nothing in the forum's pages
 * leads here.
 *
 * How it is meant to go, once it is finished:
 *
 *   1. `bundle(outward())` makes the files: one for each piece that stands
 *      released to the outer site (src/shells.mjs), in the wording that was
 *      released, and a list of them (index.json), all under one folder of
 *      the outer repository (OUTER_PATH, "missionaria" unless said otherwise).
 *   2. What that folder holds there now is asked of GitHub: for each file its
 *      path and the hash git knows it by, and the list that was sent last.
 *   3. `plan` sets the two side by side. A file is added, updated or left as
 *      it is; a file of an earlier push that is no longer wanted is left
 *      where it is and only dropped from the list.
 *   4. `send` writes the added and updated files as one commit on
 *      OUTER_BRANCH, and GitHub Pages publishes it.
 *
 * WHAT IT MAY TOUCH. Only the files it made itself, under its own folder.
 * It never deletes anything, on either side; it never writes outside
 * OUTER_PATH; and it stops rather than write over a file of that folder that
 * it did not put there (`plan` calls that a clash). It reads the forum's
 * database and changes nothing in it. See .cursor/rules/preserve-site-data.mdc.
 *
 * WHAT MAY GO. Ticking Missionaria, in Editorial or on a work's form, is
 * never what publishes: a box is ticked by accident. It marks a piece as
 * meant for those outside and nothing more. A piece goes only when it
 * stands RELEASED to the outer site (src/shells.mjs): proposed there on
 * purpose, after it has been released to the middle shell, and let through
 * by the Mentat's leave or by the consent of everyone in the inner circle.
 * So `posts.outward()` is only what is marked, and `outward()` of
 * src/shells.mjs is what may go, each piece in the wording that was
 * released. `send` is to take that and nothing else.
 *
 * WHAT IS LEFT TO DECIDE, for whoever finishes it:
 *
 *   - Who may send, and from where: a button for the main admin, or the
 *     command alone. `send` should be recorded in the admin log either way.
 *   - How the landing page shows what it is sent. The files are data (JSON,
 *     with the piece as HTML inside); index.html does not read them yet.
 *   - Pictures and links. A piece's pictures are kept by the forum, behind
 *     its sign-in, and its links to other pieces lead into the forum. Each
 *     such address is listed with the piece (`inward`) so that it can be
 *     seen; none of them will work on the outer site as it stands.
 *   - Taking a piece back. Unticking Missionaria drops a piece from the
 *     list at the next push and leaves its file. Whether the file should
 *     then be emptied is a choice for a person.
 */

import { createHash } from "node:crypto";
import { config } from "./config.mjs";
import { renderPost } from "./render.mjs";

/** the name of the list of what was sent, in the folder the pieces are sent to */
export const MANIFEST = "index.json";

/* What the list says it is, so that the page that one day reads it can tell an older list from a newer. */
const FORMAT = 1;

/*
 * The folders and files of the outer repository that are not this one's to write under: the landing
 * page itself, what it is built from, and the forum's own code. OUTER_PATH may not be, or begin with, any of them.
 */
const NOT_OURS = new Set(["assets", "server", "tools", "portal", "index.html", "styles.css", "cname", "readme.md", "agents.md"]);

/** what could not be done, said so that it can be shown to whoever asked */
export class OuterError extends Error {}

/**
 * The folder of the outer repository the pieces go under, from what OUTER_PATH says: one or more
 * plain names with slashes between, none of them the landing page's own. Anything else is refused,
 * so that a slip in a setting cannot point the push at the landing page.
 */
export function outerPath(setting = config.outer.path) {
  const path = String(setting ?? "").trim().replace(/^\/+|\/+$/g, "");
  const parts = path.split("/");
  if (!path || !parts.every((part) => /^[a-z0-9][a-z0-9_-]*$/i.test(part)))
    throw new OuterError(`OUTER_PATH is ${JSON.stringify(setting)}: name a folder, such as missionaria.`);
  if (NOT_OURS.has(parts[0].toLowerCase()))
    throw new OuterError(`OUTER_PATH is ${JSON.stringify(setting)}: that belongs to the landing page. Name a folder of its own.`);
  return path;
}

/**
 * Whether there is enough set to send, and what is wanting. The token is never handed on from
 * here, only whether there is one.
 */
export function readiness(outer = config.outer) {
  const missing = [];
  if (!/^[\w.-]+\/[\w.-]+$/.test(outer.repo)) missing.push("OUTER_REPO");
  if (!outer.token) missing.push("OUTER_TOKEN");
  let path = null;
  try {
    path = outerPath(outer.path);
  } catch {
    missing.push("OUTER_PATH");
  }
  return { ready: missing.length === 0, missing, repo: outer.repo, branch: outer.branch, path, token: Boolean(outer.token) };
}

/** a title as it could stand in an address: "The Two Rules" is "the-two-rules" */
export function slug(title) {
  return String(title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** the addresses in a piece's HTML that lead into the forum, each once: its pictures, and its links to other pieces */
export function inward(html) {
  const found = new Set();
  for (const [, address] of html.matchAll(/\s(?:src|href)="(\/[^"/][^"]*)"/g)) found.add(address);
  return [...found];
}

/** a file's text, always ending in one newline, as git would have it */
const text = (value) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * The files that would be sent for these pieces (`outward()` of src/shells.mjs: what stands released
 * to the outer site, each as it was worded then, in the order the pieces are kept in), under `path`:
 * one for each piece, and the list of them last.
 *
 * A piece's file is named by its number here, which never changes, and not by its title, which
 * can: a piece renamed is then the same file changed, and leaves no other behind. No date is
 * sent, since none is shown for any piece.
 */
export function bundle(pieces, { path = outerPath() } = {}) {
  const files = [];
  const listed = [];
  for (const piece of pieces) {
    const html = renderPost(piece.body ?? "");
    const file = `piece-${piece.id}.json`;
    const said = { id: piece.id, slug: slug(piece.title) || `piece-${piece.id}`, title: piece.title ?? "", file };
    files.push({ path: `${path}/${file}`, text: text({ format: FORMAT, ...said, html }), piece: piece.id });
    listed.push({ ...said, inward: inward(html) });
  }
  files.push({ path: `${path}/${MANIFEST}`, text: text({ format: FORMAT, pieces: listed.map(({ inward: _, ...rest }) => rest) }) });
  return { path, files, pieces: listed };
}

/** the hash git knows a file of this text by, which is how GitHub says what a file is without sending it */
export function blobSha(value) {
  const bytes = Buffer.from(value, "utf8");
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

/**
 * What a push would do. `there` is what the folder holds on the outer site now, each path with
 * the hash git knows it by; `ours` is the paths the last push listed as its own (those of the
 * list it left there, and the list itself).
 *
 *   add     files the outer site does not have
 *   update  files of ours that have changed
 *   same    files of ours that are as they were
 *   clash   files the bundle would write over that an earlier push did not make: nothing is
 *           sent while there are any
 *   left    files of ours on the outer site that this bundle no longer has: they stay
 *
 * Nothing is ever removed, so there is no list of that.
 */
export function plan(files, there = new Map(), ours = new Set()) {
  const out = { add: [], update: [], same: [], clash: [], left: [] };
  const wanted = new Set(files.map((file) => file.path));
  for (const file of files) {
    const sha = there.get(file.path);
    if (sha === undefined) out.add.push(file.path);
    else if (sha === blobSha(file.text)) out.same.push(file.path);
    else if (ours.has(file.path)) out.update.push(file.path);
    else out.clash.push(file.path);
  }
  for (const path of ours) if (there.has(path) && !wanted.has(path)) out.left.push(path);
  return out;
}

/** the paths a list that was sent says are its own: the list, and the file of each piece on it */
export function oursFrom(manifest, path) {
  const ours = new Set([`${path}/${MANIFEST}`]);
  for (const piece of manifest?.pieces ?? []) {
    if (typeof piece?.file === "string" && /^piece-\d+\.json$/.test(piece.file)) ours.add(`${path}/${piece.file}`);
  }
  return ours;
}

/**
 * Sends a bundle to the outer site. NOT WRITTEN YET, on purpose: the owner asked for the groundwork
 * and no more. Until it is, this refuses, whatever is set.
 *
 * What it is to do, in order (GitHub's REST API, with OUTER_TOKEN, a fine-grained token that can
 * write the contents of OUTER_REPO and nothing else):
 *
 *   1. GET  /repos/{repo}/git/trees/{branch}?recursive=1   what is under OUTER_PATH, with hashes
 *      GET  /repos/{repo}/contents/{path}/index.json       the list sent last, for `oursFrom`
 *   2. plan(files, there, ours); stop if there is a clash, and if nothing is to be added or updated
 *   3. POST /repos/{repo}/git/blobs, one for each file added or updated
 *      POST /repos/{repo}/git/trees with base_tree, naming only those paths (so nothing else moves)
 *      POST /repos/{repo}/git/commits, then PATCH /repos/{repo}/git/refs/heads/{branch}, never forced
 *   4. adminLog.record(...) of who sent how many pieces, by name and with no token
 */
export async function send() {
  throw new OuterError("Sending to the landing page is not built yet. `npm run outer` shows what would go.");
}
