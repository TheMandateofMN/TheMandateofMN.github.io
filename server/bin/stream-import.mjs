#!/usr/bin/env node
/*
 * Brings what was written in a chat kept elsewhere into the stream of
 * thought, as thoughts of the main admin's, each at the moment it was
 * written there. It only adds: nothing that is in the stream is changed or
 * taken away, and what is brought over twice is kept once. Pictures and
 * files are not brought over: a thought that had some keeps their names,
 * and a message that was only a picture is left where it is.
 *
 *   node bin/stream-import.mjs <file>             says what would be kept, and keeps nothing
 *   node bin/stream-import.mjs <file> --write     keeps it
 *   node bin/stream-import.mjs <file> --from "Me,A Name"
 *                                                 whose messages are the thoughts: the names the
 *                                                 export gives its own side ("Me" and "You" unless said)
 *   node bin/stream-import.mjs <file> --all       everyone's messages, each begun with who said it
 *
 * The file is one of:
 *
 *   - a chat as signal-export writes it (https://github.com/carderne/signal-export), its chat.md:
 *       [2026-03-01 21:14] Me: the words, which may run
 *       over several lines
 *     Times are taken to be in the time of the machine this is run on.
 *
 *   - JSON, an array of messages or one message to a line, each with when it was sent
 *     ("sent_at", "timestamp", "date" or "at": milliseconds, or a date as written), its words
 *     ("body", "text" or "message") and who sent it ("sender", "from", "author" or "source").
 *
 * Like the forum it reads DATA_DIR. Try it on a copy first, and back the data folder up before
 * keeping anything in the forum's own (see README, "Never erase the site's data").
 */

import { readFileSync } from "node:fs";
import { notAsRoot } from "../src/own-user.mjs";

notAsRoot("as-forum node /app/server/bin/stream-import.mjs");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const valueOf = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? null : args[at + 1];
};
const file = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--from");
if (!file || flag("--help")) {
  console.error('Usage: node bin/stream-import.mjs <chat.md | messages.json> [--from "Me,You"] [--all] [--write]');
  process.exit(file ? 0 : 1);
}
const mine = new Set((valueOf("--from") || "Me,You").split(",").map((name) => name.trim().toLowerCase()).filter(Boolean));
const everyone = flag("--all");

/* ------------------------------------------------------------- reading */

const LINE = /^\[(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\]\s*([^:\n]{1,80}?):[ \t]?(.*)$/;
const REACTIONS = /^\(-.*-\)$/;
const ATTACHED = /!?\[([^\]]*)\]\(([^)]+)\)/g;

/** the messages of a chat written out as signal-export writes it */
function fromMarkdown(source) {
  const messages = [];
  let current = null;
  for (const line of source.split(/\r?\n/)) {
    const begun = LINE.exec(line);
    if (begun) {
      const at = new Date(`${begun[1]}T${begun[2]}`);
      current = Number.isNaN(at.getTime()) ? null : { at, from: begun[3].trim(), lines: [begun[4]] };
      if (current) messages.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return messages.map(({ at, from, lines }) => {
    const files = [];
    const body = lines
      .filter((each) => !REACTIONS.test(each.trim()))
      .join("\n")
      // what was attached is kept by its name, as the files of a thought are
      .replace(ATTACHED, (whole, name, where) => {
        if (/^[a-z][a-z0-9+.-]*:/i.test(where)) return whole; // a link, which is words
        files.push(name || where.split("/").pop());
        return "";
      });
    return { at, from, body, files };
  });
}

const first = (object, keys) => keys.map((key) => object?.[key]).find((value) => value !== undefined && value !== null && value !== "");

/** the messages of a JSON file: an array of them, or one to a line */
function fromJson(source) {
  let list;
  try {
    const parsed = JSON.parse(source);
    list = Array.isArray(parsed) ? parsed : (parsed.messages ?? []);
  } catch {
    list = source
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
  }
  return list.map((each) => {
    const when = first(each, ["sent_at", "timestamp", "date", "at"]);
    const at = new Date(typeof when === "number" || /^\d+$/.test(String(when)) ? Number(when) : String(when));
    const from = first(each, ["sender", "from", "author", "source"]);
    return {
      at,
      from: String(typeof from === "object" ? (first(from, ["name", "profileName", "number"]) ?? "") : (from ?? "")),
      body: String(first(each, ["body", "text", "message"]) ?? ""),
      files: (each.attachments ?? []).map((attached) => String(first(attached, ["fileName", "name", "path"]) ?? "a file")),
    };
  });
}

const source = readFileSync(file, "utf8");
const read = /^\s*[[{]/.test(source) && !LINE.test(source.split(/\r?\n/, 1)[0]) ? fromJson(source) : fromMarkdown(source);

const tidy = (body) =>
  body
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const wanted = read
  .filter((each) => !Number.isNaN(each.at.getTime()))
  .filter((each) => everyone || mine.has(each.from.toLowerCase()))
  .map((each) => ({ ...each, body: tidy(everyone && !mine.has(each.from.toLowerCase()) ? `${each.from}: ${each.body}` : each.body) }))
  // a picture or a file is not brought over, only its name: a message that was nothing else is left where it is
  .filter((each) => each.body)
  .sort((a, b) => a.at - b.at);

const names = [...new Set(read.map((each) => each.from))];
console.log(`${file}: ${read.length} messages, from ${names.length === 0 ? "nobody" : names.join(", ")}`);
if (wanted.length === 0) {
  console.log(`None of them is from ${[...mine].join(" or ")}. Say whose are the thoughts with --from "<name>", or take everyone's with --all.`);
  process.exit(1);
}

/* ------------------------------------------------------------- keeping */

// the database is opened when these are loaded, so not before the checks above
const { transaction, users } = await import("../src/db.mjs");
const { thoughts } = await import("../src/stream.mjs");

const keeper = users.main();
if (!keeper) {
  console.error("There is no main admin for the thoughts to be the thoughts of.");
  process.exit(1);
}

const fresh = wanted.filter((each) => !thoughts.has({ body: each.body, at: each.at.toISOString() }));
const shown = (each) => `  ${each.at.toISOString().slice(0, 16).replace("T", " ")}  ${each.body.replace(/\s+/g, " ").slice(0, 70)}${each.files.length > 0 ? `  [${each.files.length} file${each.files.length === 1 ? "" : "s"}]` : ""}`;
console.log(`${wanted.length} would be thoughts of ${keeper.name}'s; ${wanted.length - fresh.length} of them are in the stream already.`);
for (const each of fresh.slice(0, 3)) console.log(shown(each));
if (fresh.length > 6) console.log(`  … ${fresh.length - 6} more …`);
for (const each of fresh.slice(Math.max(3, fresh.length - 3))) console.log(shown(each));

if (!flag("--write")) {
  console.log(fresh.length > 0 ? "Nothing was kept. Run it again with --write to keep them." : "There is nothing new to keep.");
  process.exit(0);
}

transaction(() => {
  for (const each of fresh)
    thoughts.keep({ userId: keeper.id, body: each.body, files: each.files, origin: "signal", at: each.at.toISOString() });
});
console.log(`${fresh.length} kept. The stream has ${thoughts.count()} thoughts.`);
