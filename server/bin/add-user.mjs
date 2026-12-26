#!/usr/bin/env node
/*
 * Adds a member from the command line, gives an existing one a new
 * password or another name, or names which admin is the main one. This is
 * how the first admin is made, and the admin portal does the same.
 *
 *   npm run add-user -- [--admin | --core] <screen name> "<Full Name>"
 *   npm run add-user -- --reset <screen name>
 *   npm run add-user -- --rename <screen name> "<New Name>"
 *   npm run add-user -- --main <screen name>
 *   npm run add-user -- --mentat <screen name>
 *
 * A member's name is what the forum calls them; what they sign in with
 * stays as it was.
 *
 * The inner site has two layers (src/shells.mjs). An admin is of the
 * hidden core. Anyone else added here is a sister, of the middle shell, who
 * reads what has been released there and nothing else, unless --core says
 * they are of the core; an admin moves them from one to the other in the
 * Member Log.
 *
 * The Mentat is the one of the core by whose leave alone a piece may be
 * released from one layer to the next. There is one or none; naming
 * someone takes it from whoever was. The main admin can also say so in the
 * Member Log.
 *
 * The main admin is the one whose writing is the canon. Until one is named
 * it is the admin who has been here longest.
 */

import { notAsRoot } from "../src/own-user.mjs";

notAsRoot("add-user");

// the database is opened when these are loaded, so not before the check above
const { generatePassword, hashPassword, destroySessionsFor } = await import("../src/auth.mjs");
const { adminLog, users } = await import("../src/db.mjs");

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith("--")));
const [username, ...rest] = args.filter((arg) => !arg.startsWith("--"));
const name = rest.join(" ").trim();

function usage(message) {
  if (message) console.error(`${message}\n`);
  console.error('Usage: npm run add-user -- [--admin | --core] <screen name> "<Full Name>"');
  console.error("       npm run add-user -- --reset <screen name>");
  console.error('       npm run add-user -- --rename <screen name> "<New Name>"');
  console.error("       npm run add-user -- --main <screen name>");
  console.error("       npm run add-user -- --mentat <screen name>");
  process.exit(1);
}

if (!username) usage();
if (!/^[A-Za-z0-9._-]{2,32}$/.test(username))
  usage("A screen name is 2 to 32 letters, digits, dots, dashes or underscores.");

const existing = users.byUsername(username);
const password = generatePassword();

if (flags.has("--main")) {
  if (!existing) usage(`There is no member called "${username}".`);
  if (existing.role !== "admin" || !existing.active)
    usage(`${existing.name} is not an admin, and only an admin can be the main admin.`);
  users.setMain(existing.id);
  adminLog.record({ action: "main", member: existing.id });
  console.log(`${existing.name} (${existing.username}) is now the main admin. The canon is what they have published.`);
} else if (flags.has("--mentat")) {
  if (!existing) usage(`There is no member called "${username}".`);
  if (!existing.active || !(existing.role === "admin" || existing.shell === "core"))
    usage(`${existing.name} is not of the hidden core, or cannot sign in, and only one of the core who can is the Mentat.`);
  users.setMentat(existing.id, true);
  adminLog.record({ action: "mentat", member: existing.id, detail: "named" });
  console.log(`${existing.name} (${existing.username}) is now the Mentat, by whose leave alone a piece may be released to the next layer.`);
} else if (flags.has("--rename")) {
  if (!existing) usage(`There is no member called "${username}".`);
  if (!name) usage("Give their new name after the screen name.");
  if (name.length > 80) usage("Keep the name under 80 characters.");
  users.setName(existing.id, name);
  adminLog.record({ action: "renamed", member: existing.id, detail: existing.name });
  console.log(`${existing.name} (${existing.username}) is now called ${name}. They sign in as before.`);
} else if (flags.has("--reset")) {
  if (!existing) usage(`There is no member called "${username}".`);
  users.setPassword(existing.id, await hashPassword(password));
  destroySessionsFor(existing.id);
  adminLog.record({ action: "password", member: existing.id });
  console.log(`New password for ${existing.name} (${existing.username}): ${password}`);
} else {
  if (existing) usage(`"${username}" is taken. Use --reset to give them a new password.`);
  if (!name) usage("Give their full name after the screen name.");
  const role = flags.has("--admin") ? "admin" : "member";
  const core = role === "admin" || flags.has("--core");
  const id = users.create({ username, name, passwordHash: await hashPassword(password), role, shell: core ? "core" : "middle" });
  adminLog.record({ action: "added", member: id, detail: role === "admin" ? "as an admin" : core ? "to the hidden core" : "as a sister" });
  console.log(`Added ${name} as ${role === "admin" ? "an admin" : core ? "a member of the hidden core" : "a sister, of the middle shell"}.`);
  console.log(`  Screen name: ${username}`);
  console.log(`  Password:     ${password}`);
  console.log("The password is not stored in readable form; note it now. It can be changed after signing in.");
}
