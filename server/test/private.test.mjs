/*
 * Nothing private in what git publishes. The repository is public: whatever is in a tracked
 * file can be read by anyone. Names that must never be there (a member's, the owner's, a
 * screen name, the name of a private chat) are written down, one to a line, in
 * server/private-names.txt, which git ignores and which therefore exists only on the machine
 * of whoever keeps the forum. This looks for each of them in every tracked file and in the
 * names of the files, and fails if one is found.
 *
 * What it says when it fails is the file and which line of the list was found in it, never
 * the name: what a test prints is pasted into places that are public too.
 *
 * The history is as public as the files: who signed each commit and what each commit says.
 * So it also looks through every commit behind the one this working copy stands on, and at
 * the name the next commit would be signed with. (Where .githooks/since names a commit, the
 * history is looked through from there: what is behind it was made before this rule.) And it tries .githooks/pre-push, which
 * looks through whatever is about to be pushed and refuses it if a name is there, against a
 * scratch repository with invented names.
 *
 * Where there is no list (a fresh clone), or no git (the forum's own machine), there is
 * nothing to look for, and it says so.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(SERVER_ROOT, "..");
const LIST = join(SERVER_ROOT, "private-names.txt");

/** the files git publishes from here, or null where this is not a working copy of the repository */
function tracked() {
  try {
    return execFileSync("git", ["ls-files", "-z"], { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

/** the names written down, each with the line of the list it is on; a line that begins with # is a remark */
const listed = () =>
  readFileSync(LIST, "utf8")
    .split("\n")
    .map((line, i) => ({ name: line.trim(), line: i + 1 }))
    .filter(({ name }) => name && !name.startsWith("#"));

/** a name as it would stand in a text: whole, in any case, and not as part of a longer word */
const whole = (name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu");

const files = tracked();
const why = !existsSync(LIST) ? "server/private-names.txt is not here, so there is no name to look for" : !files ? "this is not a working copy of the repository" : false;

test("git ignores the list of private names, so that the list is never what gives them away", { skip: why }, () => {
  assert.ok(!files.includes("server/private-names.txt"), "server/private-names.txt is tracked: take it out of git");
  const ignored = execFileSync("git", ["check-ignore", "server/private-names.txt"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  assert.equal(ignored, "server/private-names.txt");
});

test("no name that is written down as private is in a file git publishes, or in the name of one", { skip: why }, () => {
  const names = listed().map((entry) => ({ ...entry, found: whole(entry.name) }));
  assert.ok(names.length > 0, "the list is empty");
  const found = [];
  for (const file of files) {
    for (const { line, found: at } of names) if (at.test(file)) found.push(`the name of ${file} has line ${line} of the list in it`);
    const path = join(REPO_ROOT, file);
    // (a file that is tracked and has been taken away here is not what would be published from here)
    if (!existsSync(path)) continue;
    // read as bytes-for-letters, so that what is kept inside a picture or a font is looked through as well
    const text = readFileSync(path, "latin1");
    const asWritten = readFileSync(path, "utf8");
    for (const { line, found: at } of names) if (at.test(text) || at.test(asWritten)) found.push(`${file} has line ${line} of the list in it`);
  }
  assert.deepEqual(found, [], "a private name is in what git publishes (the list is server/private-names.txt)");
});

/** what git says here, or null where it has nothing to say */
function git(...args) {
  try {
    return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/** the commit the history is looked through from: the one written in .githooks/since, where it is behind this one; otherwise the beginning */
function since() {
  const file = join(REPO_ROOT, ".githooks", "since");
  if (!existsSync(file)) return null;
  const written = readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => /^[0-9a-f]{7,64}$/.test(line));
  if (!written) return null;
  return git("merge-base", "--is-ancestor", written, "HEAD") === null ? null : written;
}

test("no commit since names were kept out of the history is signed with a private name, or has one in what it says", { skip: why }, () => {
  const names = listed().map((entry) => ({ ...entry, found: whole(entry.name) }));
  const from = since();
  // one commit to a record: its short name, who wrote it, who committed it, and what it says
  const commits = (git("log", "-z", "--format=%h%x01%an <%ae>%x01%cn <%ce>%x01%B", from ? `${from}..HEAD` : "HEAD") ?? "").split("\0").filter(Boolean);
  // (with nothing written down to begin from, there is at least the commit this stands on)
  if (!from) assert.ok(commits.length > 0, "there is no commit to look at");
  const found = [];
  for (const commit of commits) {
    const [short, author, committer, message] = commit.split("\x01");
    for (const { line, found: at } of names) {
      if (at.test(author)) found.push(`commit ${short} was written under line ${line} of the list`);
      if (at.test(committer)) found.push(`commit ${short} was committed under line ${line} of the list`);
      if (at.test(message)) found.push(`what commit ${short} says has line ${line} of the list in it`);
    }
  }
  // (a history full of them is said briefly)
  const said = found.length > 12 ? [...found.slice(0, 12), `and ${found.length - 12} more of the same`] : found;
  assert.deepEqual(said, [], "a private name is in the history git publishes (the list is server/private-names.txt)");
});

test("the next commit would not be signed with a private name", { skip: why }, () => {
  const names = listed().map((entry) => ({ ...entry, found: whole(entry.name) }));
  const found = [];
  for (const [who, ident] of [
    ["author", git("var", "GIT_AUTHOR_IDENT")],
    ["committer", git("var", "GIT_COMMITTER_IDENT")],
  ]) {
    // (where git has been told no name at all it will not commit, which signs nothing)
    if (!ident) continue;
    for (const { line, found: at } of names) if (at.test(ident)) found.push(`the ${who} git would sign with has line ${line} of the list in it`);
  }
  assert.deepEqual(found, [], "set the name and address for this repository: git config user.name, git config user.email");
});

test("the check before a push refuses a commit signed with a listed name, one that says it, one that adds it to a file, and a branch called by it, and lets through what has none", { skip: process.platform === "win32" }, () => {
  const scratch = mkdtempSync(join(tmpdir(), "gesserit-push-"));
  try {
    const there = join(scratch, "there.git");
    const here = join(scratch, "here");
    const run = (args, env = {}) => {
      try {
        const out = execFileSync("git", args, {
          cwd: here,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
          env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "The House", GIT_AUTHOR_EMAIL: "house@example.org", GIT_COMMITTER_NAME: "The House", GIT_COMMITTER_EMAIL: "house@example.org", ...env },
        });
        return { ok: true, said: out };
      } catch (error) {
        return { ok: false, said: `${error.stdout ?? ""}${error.stderr ?? ""}` };
      }
    };
    mkdirSync(here);
    execFileSync("git", ["init", "--quiet", "--bare", there]);
    assert.ok(run(["init", "--quiet", "--initial-branch=main"]).ok);
    mkdirSync(join(here, ".githooks"));
    copyFileSync(join(REPO_ROOT, ".githooks", "pre-push"), join(here, ".githooks", "pre-push"));
    mkdirSync(join(here, "server"));
    // invented names, and a remark, as the real list is written
    writeFileSync(join(here, "server", "private-names.txt"), "# nobody real\nquillon\n  Marrow Lane Chat  \n\n");
    writeFileSync(join(here, ".gitignore"), "server/private-names.txt\n");
    run(["config", "core.hooksPath", ".githooks"]);
    run(["remote", "add", "origin", there]);
    const sent = () => execFileSync("git", ["for-each-ref", "--format=%(refname:short) %(subject)", "refs/heads"], { cwd: there, encoding: "utf8" }).trim();
    const commit = (file, text, says, env) => {
      writeFileSync(join(here, file), text);
      run(["add", "-A"]);
      const made = run(["commit", "--quiet", "-m", says], env);
      assert.ok(made.ok, made.said);
    };
    const refused = (what, branch = "main") => {
      const push = run(["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
      assert.equal(push.ok, false, `${what}: it went out`);
      assert.match(push.said, /nothing was pushed/);
      // what it says is where, never the name
      assert.doesNotMatch(push.said, /quillon|marrow/i);
      return push.said;
    };
    const back = () => assert.ok(run(["reset", "--quiet", "--hard", "origin/main"]).ok);

    // with no name in it, it goes
    commit("page.txt", "The house stands.\n", "A page");
    const first = run(["push", "--quiet", "origin", "HEAD:refs/heads/main"]);
    assert.ok(first.ok, first.said);
    assert.equal(sent(), "main A page");
    run(["fetch", "--quiet", "origin"]);

    // signed with a listed name: as its author, and as its committer
    commit("page.txt", "The house stands still.\n", "Another page", { GIT_AUTHOR_NAME: "Quillon Vane" });
    assert.match(refused("written under a listed name"), /is signed with a private name/);
    back();
    commit("page.txt", "The house stands still.\n", "Another page", { GIT_COMMITTER_EMAIL: "quillon@example.org" });
    assert.match(refused("committed under a listed name"), /is signed with a private name/);
    back();

    // said in what the commit says, in any case, and over two words
    commit("page.txt", "The house stands still.\n", "As they asked in MARROW LANE CHAT");
    assert.match(refused("said in the message"), /in its message/);
    back();

    // added to a file, and to the name of one
    commit("page.txt", "The house stands, and Quillon keeps it.\n", "Another page");
    assert.match(refused("added to a file"), /adds a private name/);
    back();
    commit("quillon.txt", "A page.\n", "Another page");
    assert.match(refused("the name of a file"), /adds a private name/);
    back();

    // in a commit that a later commit takes it out of again: the history keeps it, so it is refused
    commit("page.txt", "The house stands, and Quillon keeps it.\n", "Another page");
    commit("page.txt", "The house stands still.\n", "Put right");
    assert.match(refused("taken out again by a later commit"), /adds a private name/);
    back();

    // a branch called by one
    commit("page.txt", "The house stands still.\n", "Another page");
    assert.match(refused("a branch called by a listed name", "for-quillon"), /name of the branch/);

    // a name that only has a listed one inside it is nobody's, and the same commit goes out under a plain branch
    commit("more.txt", "Tranquillons are not a person.\n", "More");
    const last = run(["push", "--quiet", "origin", "HEAD:refs/heads/main"]);
    assert.ok(last.ok, last.said);
    assert.equal(sent(), "main More");

    // and nothing that was refused ever reached the other side
    const all = execFileSync("git", ["log", "--all", "--format=%an %ae %cn %ce %B", "-p"], { cwd: there, encoding: "utf8" });
    assert.doesNotMatch(all, /\bquillon\b|marrow lane/i);

    // where a commit is written down as the one the rule begins after, what is behind it is
    // let be (it is public already), and what comes after it is looked through as before
    commit("old.txt", "An old page.\n", "From before", { GIT_AUTHOR_NAME: "Quillon Vane" });
    const old = run(["rev-parse", "HEAD"]).said.trim();
    writeFileSync(join(here, ".githooks", "since"), `# from before the rule\n${old}\n`);
    commit("new.txt", "A new page.\n", "After");
    const later = run(["push", "--quiet", "origin", "HEAD:refs/heads/later"]);
    assert.ok(later.ok, later.said);
    commit("new.txt", "A new page, which Quillon wrote.\n", "After that");
    assert.match(refused("added after the commit written down", "later"), /adds a private name/);
    assert.match(refused("added after the commit written down, on a new branch", "newer"), /adds a private name/);
    assert.ok(run(["reset", "--quiet", "--hard", "origin/later"]).ok);

    // and a commit written down that is not here lets nothing be: everything is looked through
    writeFileSync(join(here, ".githooks", "since"), "0123456789abcdef0123456789abcdef01234567\n");
    commit("newest.txt", "The newest page.\n", "Last");
    assert.match(refused("behind a commit that is not here", "another"), /is signed with a private name/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
