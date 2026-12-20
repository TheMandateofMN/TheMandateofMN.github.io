#!/usr/bin/env node
/*
 * The draft of the outer site, from a shell: for whoever revises the landing
 * page outside the forum, a person or a program. The forum keeps the draft
 * (the Outer Site page, src/routes-outer.mjs); this reads it out, takes a
 * revision back, and writes a version of it into index.html, which is then
 * committed and merged as any change to the landing page is. Nothing here
 * publishes: the landing page is still what is in git.
 *
 * Run from server/ as  node --env-file-if-exists=.env bin/outer-site.mjs …
 *
 *   (nothing)                     the draft as a brief: the page block by block,
 *                                 what is said of it and not yet dealt with,
 *                                 what has changed since the landing page was
 *                                 last written, and the versions
 *   --json                        the same as data; its `doc` is the document
 *   check [file]                  what writing the draft into index.html would
 *                                 change there; writes nothing
 *   apply [file]                  writes the draft into index.html: the first
 *                                 page and the sections, between their marks,
 *                                 and not a character besides
 *   take                          brings index.html into the draft as its next
 *                                 version (after the page was changed by hand)
 *   revise <file>                 keeps a revised document as the next version;
 *                                 `-` reads it from standard input
 *   published <n>                 notes that the landing page now shows version n
 *
 * `file` is what --json printed or the forum gave as /outer/draft.json, or a
 * document alone. With a file, check and apply do not open the database, so
 * the landing page can be written on a machine that has only the repository.
 *
 *   --version <n>     check, apply: that version rather than the latest
 *   --page <path>     the page to read and write, rather than ../index.html
 *   --over            apply: write even over a page that was changed by hand
 *                     and not brought in. revise: keep a revision of a version
 *                     that is no longer the latest, undoing what came since
 *   --summary "…"     revise: what the revision did, in a sentence
 *   --by <username>   take, revise, published: the member it is done for
 *   --as "…"          take, revise: who did it, when it is not a member
 *                     (a program's name, say); "a command" if neither is said
 *
 * Members are "member 4" in what this prints, never named: what it prints is
 * for reading and revising, and is not to be committed.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO_ROOT } from "../src/config.mjs";
import { brief, changes, digest, DraftError, rekey, same, sound } from "../src/outer-draft.mjs";
import { applied, read } from "../src/outer-page.mjs";
import { notAsRoot } from "../src/own-user.mjs";

const USAGE = `Usage: node bin/outer-site.mjs [--json]
       node bin/outer-site.mjs check [file] [--version n] [--page path]
       node bin/outer-site.mjs apply [file] [--version n] [--page path] [--over]
       node bin/outer-site.mjs take [--page path] [--by username | --as "who"]
       node bin/outer-site.mjs revise <file | -> [--summary "…"] [--over] [--by username | --as "who"]
       node bin/outer-site.mjs published <n> [--by username]`;

class Wrong extends Error {}

/* what was asked: the words that are not options, and the options with what follows each */
const TAKES = new Set(["--version", "--page", "--summary", "--by", "--as"]);
const FLAGS = new Set(["--json", "--over", "--help"]);
const words = [];
const options = {};
try {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (TAKES.has(arg)) {
      if (i + 1 >= args.length) throw new Wrong(`${arg} needs something after it.`);
      options[arg.slice(2)] = args[++i];
    } else if (FLAGS.has(arg)) options[arg.slice(2)] = true;
    else if (arg.startsWith("--")) throw new Wrong(`There is no option ${arg}.`);
    else words.push(arg);
  }
} catch (error) {
  console.error(`${error.message}\n\n${USAGE}`);
  process.exit(1);
}

const [command = "", operand] = words;
const pagePath = () => resolve(options.page || join(REPO_ROOT, "index.html"));

/** the forum's own keeping of the draft, opened only when it is needed: it opens the database */
let kept = null;
async function forum() {
  if (!kept) {
    notAsRoot("as-forum node /app/server/bin/outer-site.mjs");
    const [keep, db] = await Promise.all([import("../src/outer-keep.mjs"), import("../src/db.mjs")]);
    kept = { ...keep, outerDraft: db.outerDraft, users: db.users };
  }
  return kept;
}

/** by whom: the member named with --by, or what --as says */
async function by() {
  if (!options.by) return { madeBy: String(options.as || "").replace(/\s+/g, " ").trim().slice(0, 80) || null };
  const { users } = await forum();
  const user = users.byUsername(String(options.by).trim()) || users.byUsername(String(options.by).trim().toLowerCase());
  if (!user) throw new Wrong(`There is no member with the username ${options.by}.`);
  return { userId: user.id };
}

function numbered(value, what) {
  if (!/^\d+$/.test(String(value ?? ""))) throw new Wrong(`${what} is a number.`);
  return Number(value);
}

function parsed(text, from) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Wrong(`${from} is not JSON.`);
  }
}

const fromFile = (path) => {
  if (path === "-") return parsed(readFileSync(0, "utf8"), "What was handed in");
  if (!existsSync(path)) throw new Wrong(`There is no file at ${path}.`);
  return parsed(readFileSync(path, "utf8"), path);
};

/** the document to write into the page and the version it is: from a file, or from the forum */
async function chosen() {
  if (operand) {
    const given = fromFile(operand);
    if (options.version) throw new Wrong("A file holds one version: --version is for the forum's own draft.");
    const doc = sound(given.doc ?? given);
    // the number it came with is its own only while it says what it said then: a revised document is no version yet
    const still = given.version?.n && given.version.digest === digest(given.doc);
    if (given.version?.n && !still) console.log(`The document in ${operand === "-" ? "what was handed in" : operand} is not version ${given.version.n} any more: it was revised, so the page will not say a version.`);
    return { doc, n: still ? given.version.n : null, versions: null };
  }
  const { outerDraft } = await forum();
  const version = options.version ? outerDraft.get(numbered(options.version, "--version")) : outerDraft.latest();
  if (!version) throw new Wrong(options.version ? `There is no version ${options.version}.` : "Nothing has been drafted yet. Bring the landing page in first: take.");
  return { doc: version.doc, n: version.n, versions: outerDraft };
}

/** whether a page says just what a document says, whatever keys either goes by */
const says = (pageDoc, doc) => same(rekey(structuredClone(pageDoc), doc), doc);

/**
 * What writing the chosen draft into the page would do: the page as it would be, what of its
 * words would change, and whether the page as it stands is one the draft knows (a version of
 * it), or has been changed by hand since.
 */
async function weighed() {
  const path = pagePath();
  if (!existsSync(path)) throw new Wrong(`There is no page at ${path}.`);
  const source = readFileSync(path, "utf8");
  const { doc, n, versions } = await chosen();
  const now = read(source);
  const differences = changes(rekey(structuredClone(now.doc), doc), doc);
  let known = null; // not to be told, with only a file to go by
  if (versions) {
    const shown = now.version ? versions.get(now.version) : null;
    known = Boolean(shown && says(now.doc, shown.doc)) || versions.list().some((each) => says(now.doc, versions.get(each.n).doc));
  }
  return { path, source, out: applied(source, doc, { version: n }), n, shows: now.version, differences, known };
}

const BY_HAND =
  "The page says something no version of the draft says: it was changed by hand since it was brought in.\n" +
  "Bring it in first (take), so that what it says is kept as a version, or write over it with --over.";

function tell({ path, n, shows, differences, source, out }) {
  console.log(`${path} ${shows ? `says it shows version ${shows}` : "does not say which version it shows"}.`);
  console.log(`The draft${n ? `, version ${n},` : ""} differs from it in ${differences.length} ${differences.length === 1 ? "place" : "places"}${differences.length ? ":" : "."}`);
  for (const each of differences) console.log(`  ${each.says}`);
  if (!differences.length && out !== source) console.log("Only how the source is laid out, and the marks about the draft's parts, would change.");
}

try {
  if (options.help) console.log(USAGE);
  else if (command === "") {
    const { gathered } = await forum();
    const out = gathered();
    if (options.json) console.log(JSON.stringify(out, null, 2));
    else if (!out.doc) console.log("Nothing has been drafted yet. Bring the landing page in first: take.");
    else console.log(brief(out));
  } else if (command === "check") {
    const found = await weighed();
    tell(found);
    if (found.known === false) console.log(`\n${BY_HAND}`);
    console.log(found.out === found.source ? "\nThe page is as the draft would write it." : "\nNothing was written. To write it: apply.");
  } else if (command === "apply") {
    const found = await weighed();
    tell(found);
    if (found.known === false && !options.over) throw new Wrong(`${BY_HAND}\nNothing was written.`);
    if (found.out === found.source) console.log("\nThe page is already as the draft would write it. Nothing was written.");
    else {
      writeFileSync(found.path, found.out);
      console.log(`\nWritten into ${found.path}. Nothing else was touched: the page is published when that file is committed and merged.`);
      if (found.n) console.log(`When it is, say so in the forum (the version's page, or: published ${found.n}).`);
    }
  } else if (command === "take") {
    const { take, landingPage } = await forum();
    const { source, from } = await landingPage(options.page ? pagePath() : undefined);
    const done = take(source, await by());
    console.log(done.changed ? `Version ${done.n}, from ${from}. ${done.summary}` : `${from} says what version ${done.n} says. Nothing was kept.`);
  } else if (command === "revise") {
    if (!operand) throw new Wrong("Say which file holds the revised document (or - to read it from standard input).");
    const given = fromFile(operand);
    const { revise } = await forum();
    const done = revise(given, { summary: options.summary || "", over: Boolean(options.over), ...(await by()) });
    console.log(done.changed ? `Version ${done.n}. ${done.summary}` : `That is what version ${done.n} says. Nothing was kept.`);
  } else if (command === "published") {
    const n = numbered(operand, "The version");
    const { outerDraft } = await forum();
    if (!outerDraft.get(n)) throw new Wrong(`There is no version ${n}.`);
    const who = await by();
    outerDraft.publish(n, who.userId ?? null);
    console.log(`Noted: the landing page shows version ${n}.`);
  } else throw new Wrong(`There is no command ${command}.\n\n${USAGE}`);
} catch (error) {
  if (!(error instanceof Wrong) && !(error instanceof DraftError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
