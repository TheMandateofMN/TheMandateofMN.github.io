#!/usr/bin/env node
/*
 * Shows what would be sent from the forum to the landing page: the pieces
 * that stand released to the outer site (src/shells.mjs), each as it was
 * worded when it was released, and the files they would be written as. A
 * piece that is published and marked Missionaria is only proposed by that:
 * it is listed here as not released, and is no part of what would go. It
 * sends nothing; the sending is not built yet (src/outer.mjs says what is
 * here and what is left).
 *
 *   npm run outer                    what would go, and what is set
 *   npm run outer -- --out <folder>  writes the files into a folder on this
 *                                    machine as well, to be looked at
 *   npm run outer -- --send          says that sending is not built yet
 *
 * It reads the database and changes nothing in it.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { notAsRoot } from "../src/own-user.mjs";

notAsRoot("outer");

// the database is opened when these are loaded, so not before the check above
const { posts } = await import("../src/db.mjs");
const { OuterError, bundle, readiness, send } = await import("../src/outer.mjs");
const { outward } = await import("../src/shells.mjs");

const args = process.argv.slice(2);
const at = args.indexOf("--out");
const out = at === -1 ? null : args[at + 1];

if (at !== -1 && (!out || out.startsWith("--"))) {
  console.error("Usage: npm run outer -- [--out <folder>] [--send]");
  process.exit(1);
}

try {
  const state = readiness();
  console.log("To the landing page");
  console.log(`  repository  ${state.repo || "not set (OUTER_REPO)"}`);
  console.log(`  branch      ${state.branch}`);
  console.log(`  folder      ${state.path ?? "not usable (OUTER_PATH)"}`);
  console.log(`  token       ${state.token ? "set" : "not set (OUTER_TOKEN)"}`);
  console.log("");

  // only what stands released to the outer site would go, as it was worded when it was released
  const released = outward();
  const made = bundle(released, state.path ? { path: state.path } : { path: "missionaria" });
  const held = posts.outward().filter((post) => !released.some((piece) => piece.id === post.id));
  if (held.length > 0) {
    console.log(`${held.length} ${held.length === 1 ? "piece is" : "pieces are"} published and marked Missionaria, and not released to the outer site, so would not go:`);
    for (const post of held) console.log(`  ${post.title || "[Untitled]"}`);
    console.log("");
  }
  if (made.pieces.length === 0) {
    console.log("No piece stands released to the outer site, so there is nothing to send.");
  } else {
    console.log(`${made.pieces.length} ${made.pieces.length === 1 ? "piece" : "pieces"} would go:`);
    for (const piece of made.pieces) {
      console.log(`  ${piece.title || "[Untitled]"}  (${made.path}/${piece.file})`);
      for (const address of piece.inward) console.log(`      leads into the forum, and will not work outside it: ${address}`);
    }
  }
  console.log("");
  console.log(`${made.files.length} ${made.files.length === 1 ? "file" : "files"}, ${made.files.reduce((sum, file) => sum + Buffer.byteLength(file.text), 0)} bytes in all.`);

  if (out) {
    const folder = resolve(out);
    for (const file of made.files) {
      const to = join(folder, file.path);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, file.text);
    }
    console.log(`Written under ${folder}.`);
  }

  if (args.includes("--send")) await send();
  else console.log("Nothing was sent.");
} catch (error) {
  if (!(error instanceof OuterError)) throw error;
  console.error(error.message);
  process.exit(2);
}
