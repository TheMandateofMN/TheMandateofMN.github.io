/*
 * Documents sent up to stand where a work's link would: a paper or a book
 * whose author has let it be kept here, as a PDF.
 *
 * As with a picture, a file is taken for what its first bytes say it is and
 * never for what it was called, and is kept in the data folder under a
 * random name (in `papers/`, beside `media/`). A work points at one by its
 * link, which is then an address of this forum: /papers/<name>.pdf. It is
 * for members' eyes like everything else, and is read in the page of the
 * work it belongs to, or by itself.
 *
 * What a document is called for those who open it is not what the file was
 * called where it came from: it is the name given it where its work is
 * changed, or else the work's title. That name is what a saved copy is
 * called, and it is the end of the address the document is opened at
 * (/papers/<name>/<what it is called>.pdf), which is what a browser shows
 * over it.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config } from "./config.mjs";
import { documents } from "./db.mjs";
import { COMMON_HEADERS, HttpError } from "./http.mjs";

const FOLDER = join(config.dataDir, "papers");

const NAME = /^[a-z0-9]+\.pdf$/;
const ADDRESS = /^\/papers\/([a-z0-9]+\.pdf)$/;

/** the name a document is kept under, from the address a work's link gives it; null if the link is no such address */
export const paperNamed = (link) => ADDRESS.exec(String(link ?? ""))?.[1] ?? null;

/** whether there is a document kept under a name */
export const paperKept = (name) => NAME.test(name) && Boolean(documents.byName(name));

/** the address of the document a work's link leads to, if it leads to one that is kept here */
export function paperOf(link) {
  const name = paperNamed(link);
  return name && paperKept(name) ? `/papers/${name}` : null;
}

/* the most letters in what a document is called */
export const MOST_PAPER_NAME = 120;

/** what a document is called, set straight: one line, without the ending a file has, and nothing a path is made of */
export const paperName = (value) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f/\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.pdf$/i, "")
    .trim()
    .slice(0, MOST_PAPER_NAME);

/**
 * The document a work's link leads to, if it leads to one that is kept here: `address`, which is what the link
 * is; `given`, the name it was given, if any; `called`, what it goes by (that name, or the work's title); and
 * `href`, the address it is opened at, which ends in what it is called.
 */
export function paperFor(link, { title = "" } = {}) {
  const name = paperNamed(link);
  const kept = name && NAME.test(name) ? documents.byName(name) : null;
  if (!kept) return null;
  const given = paperName(kept.title);
  const called = given || paperName(title) || paperName(documents.workTitle(`/papers/${name}`)) || "document";
  return { address: `/papers/${name}`, name, given, called, href: `/papers/${name.replace(/\.pdf$/, "")}/${encodeURIComponent(called)}.pdf` };
}

/** says what a document is called; nothing, and it goes by its work's title again */
export function namePaper(link, value) {
  const name = paperNamed(link);
  if (name && paperKept(name)) documents.entitle(name, paperName(value));
}

/* a PDF says so within its first lines, though something may stand before that */
const isPdf = (buffer) => buffer.subarray(0, 1024).includes("%PDF-");

/** keeps a document that was sent up and gives back the address it can be read from */
export async function keepPaper(buffer, { userId, original = "" }) {
  if (buffer.length === 0) throw new HttpError(400, "That file is empty.");
  if (!isPdf(buffer)) throw new HttpError(415, "That is not a PDF. Only a PDF can be kept here in place of a link.");
  const name = `${randomBytes(9).toString("base64url").replace(/[-_]/g, "x").toLowerCase()}.pdf`;
  await mkdir(FOLDER, { recursive: true, mode: 0o700 });
  await writeFile(join(FOLDER, name), buffer, { flag: "wx", mode: 0o600 });
  documents.create({ name, userId, bytes: buffer.length, original: original.slice(0, 200) || null });
  return `/papers/${name}`;
}

/**
 * Sends a document. It may be shown within a page of this forum, which is how
 * a work's own page shows it, and within no other site's; nothing else here
 * may be framed at all.
 */
export async function sendPaper(res, asked) {
  // (it is asked for by the name it is kept under, with or without its ending)
  const name = /\.pdf$/.test(asked) ? asked : `${asked}.pdf`;
  const kept = NAME.test(name) ? documents.byName(name) : null;
  let bytes = null;
  try {
    bytes = kept && (await readFile(join(FOLDER, name)));
  } catch {
    bytes = null;
  }
  if (!bytes) throw new HttpError(404, "That document is not here.");
  // what it is called, for whoever saves a copy: the name it was given or its work's title, and never what the
  // file was called where it came from. Said twice, in plain letters and in full, so that the header is one
  const called = paperFor(`/papers/${name}`).called;
  const plain = called.replace(/[^\w .()-]/g, "").trim() || "document";
  res.writeHead(200, {
    "Content-Type": "application/pdf",
    "Content-Length": bytes.length,
    "Content-Disposition": `inline; filename="${plain}.pdf"; filename*=UTF-8''${encodeURIComponent(called).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}.pdf`,
    // a document never changes once it has been kept
    "Cache-Control": "private, max-age=31536000, immutable",
    ...COMMON_HEADERS,
    "X-Frame-Options": "SAMEORIGIN",
    "Content-Security-Policy": "frame-ancestors 'self'",
  });
  res.end(res.req.method === "HEAD" ? undefined : bytes);
}
