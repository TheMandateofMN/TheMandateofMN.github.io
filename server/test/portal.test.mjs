/*
 * The admin portal (portal/), run as it is run, with a stand-in for `fly`.
 *
 * Fly.io itself cannot be part of a test, so the portal is given a program
 * of the same name that keeps a little state in a file and writes down
 * every command line it is handed. What is tested is then what the portal
 * is answerable for: who it answers to, exactly what it runs and where, what
 * it writes into fly.toml, and that members are managed in the right forum.
 * The stand-in's `fly ssh console` runs the forum's own bin/admin.mjs
 * against a second database, as the real one does inside the machine.
 */

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { createServer as createProbe } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(SERVER_ROOT, "..");

const scratch = mkdtempSync(join(tmpdir(), "gesserit-portal-test-"));
const HERE = join(scratch, "here"); // the database of the forum "on this machine"
const THERE = join(scratch, "there"); // and of the one "on Fly.io"
const FOLDER = join(scratch, "repo"); // where fly.toml is, and so where `fly` is run
const TOML = join(FOLDER, "fly.toml");
const STATE = join(scratch, "fly-state.json");
const CALLS = join(scratch, "fly-calls.jsonl");
const HOLD = join(scratch, "hold"); // while this is there, the stand-in's deploy does not finish
for (const dir of [HERE, THERE, FOLDER]) mkdirSync(dir);

// the forum's database is opened on import: this process looks into the one "on this machine"
process.env.DATA_DIR = HERE;
const auth = await import("../src/auth.mjs");
const { users } = await import("../src/db.mjs");
const { permissionKeys, shellOf } = await import("../src/permissions.mjs");

/* ------------------------------------------------------- the stand-in */

const FAKE_FLY = String.raw`
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const { FAKE_STATE, FAKE_CALLS, FAKE_THERE, FAKE_HOLD, FAKE_SERVER_ROOT } = process.env;
const args = process.argv.slice(2);
appendFileSync(FAKE_CALLS, JSON.stringify({ args, cwd: process.cwd() }) + "\n");

const state = JSON.parse(readFileSync(FAKE_STATE, "utf8"));
const save = () => writeFileSync(FAKE_STATE, JSON.stringify(state));
const fail = (text) => {
  console.error("Error: " + text);
  process.exit(1);
};
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const told = (key) => readFileSync("fly.toml", "utf8").match(new RegExp("^\\s*" + key + '\\s*=\\s*"([^"]*)"', "m"))?.[1];
const is = (...words) => words.every((word, i) => args[i] === word);

if (is("auth", "login")) {
  console.log("Opening https://fly.io/app/auth/cli/0123456789abcdef ...\n");
  state.account = "zak@example.org";
  save();
  console.log("Waiting for session... Done\nsuccessfully logged in as zak@example.org");
  process.exit(0);
}
if (is("auth", "logout")) {
  state.account = null;
  save();
  console.log("No longer signed in.");
  process.exit(0);
}
if (!state.account) fail("no access token available. Please login with 'flyctl auth login'");
if (is("auth", "whoami")) {
  console.log(state.account);
  process.exit(0);
}

if (is("apps", "create")) {
  const name = args[2];
  if (state.apps[name]) fail("Validation failed: Name has already been taken");
  state.apps[name] = { org: after("--org"), machines: 0, certs: [], publicUrl: "", snapshots: 0 };
  save();
  console.log("New app created: " + name);
  process.exit(0);
}

if (is("config", "validate")) {
  console.log("Validating " + process.cwd() + "/fly.toml\n✓ Configuration is valid");
  process.exit(0);
}

const name = is("deploy") ? told("app") : is("apps", "restart") ? args[2] : after("-a");
const app = state.apps[name];
if (!app) fail('Could not find App "' + name + '"');

if (is("deploy")) {
  console.log("==> Building image\n--> Building image done");
  while (existsSync(FAKE_HOLD)) await new Promise((wake) => setTimeout(wake, 40));
  app.machines = 1;
  app.publicUrl = told("PUBLIC_URL");
  save();
  console.log("Visit your newly deployed app at https://" + name + ".fly.dev/");
} else if (is("status")) {
  console.log("App\n  Name     = " + name + "\n  Owner    = " + app.org + "\n\nMachines: " + app.machines);
} else if (is("machine", "list")) {
  console.log(JSON.stringify(Array.from({ length: app.machines }, (_, i) => ({ id: "148e" + i, state: "started" }))));
} else if (is("certs", "list")) {
  console.log("Host Name\n" + app.certs.join("\n"));
} else if (is("certs", "add")) {
  if (!app.certs.includes(args[2])) app.certs.push(args[2]);
  save();
  console.log("Certificate created for " + args[2]);
} else if (is("certs", "setup")) {
  console.log("Add a CNAME record for " + args[2] + " pointing at " + name + ".fly.dev");
} else if (is("certs", "check")) {
  console.log("The certificate for " + args[2] + " has not been issued yet.");
} else if (is("certs", "remove")) {
  app.certs = app.certs.filter((host) => host !== args[2]);
  save();
  console.log("Certificate " + args[2] + " deleted");
} else if (is("ips", "list")) {
  console.log("VERSION IP TYPE\nv6 2a09:8280:1::a:1 public\nv4 66.241.124.9 public (shared)");
} else if (is("ips")) {
  console.log("allocated " + args[1]);
} else if (is("volumes", "list")) {
  console.log(app.machines ? "ID STATE NAME SIZE\nvol_4y5k3v1n0m8qzx9r created gesserit_data 1GB" : "No volumes found");
} else if (is("volumes", "snapshots", "create")) {
  app.snapshots += 1;
  save();
  console.log("Scheduled to snapshot volume " + args[3]);
} else if (is("volumes", "snapshots", "list")) {
  console.log("Snapshots of " + args[3] + ": " + app.snapshots);
} else if (is("logs")) {
  console.log("2026-11-15T20:00:00Z app[148e0] ewr [info] Gesserit forum listening on http://0.0.0.0:8080");
} else if (is("apps", "restart")) {
  console.log(name + " is being restarted");
} else if (is("ssh", "console")) {
  if (!app.machines) fail("app " + name + " has no started VMs");
  const [program, ...rest] = after("-C").split(" ");
  if (program !== "/usr/local/bin/forum-admin") fail("exec: " + program + ": executable file not found in $PATH");
  // what the real one does inside the machine: the forum's own program, beside the forum's own database
  console.error("Connecting to fdaa:0:1::2... complete");
  process.stdout.write(
    execFileSync(process.execPath, ["bin/admin.mjs", ...rest], {
      cwd: FAKE_SERVER_ROOT,
      env: { ...process.env, DATA_DIR: FAKE_THERE, PUBLIC_URL: app.publicUrl },
      encoding: "utf8",
    })
  );
} else {
  fail("unknown command " + args.join(" "));
}
`;

writeFileSync(join(scratch, "fake-fly.mjs"), FAKE_FLY);
const FLY = join(scratch, "fly");
// a program of its own, as `fly` is: node is named in full, since it need not be on the PATH
writeFileSync(FLY, `#!/bin/sh\nexec "${process.execPath}" "${join(scratch, "fake-fly.mjs")}" "$@"\n`);
chmodSync(FLY, 0o755);
writeFileSync(STATE, JSON.stringify({ account: null, apps: {} }));
writeFileSync(CALLS, "");

// the repository's own fly.toml, so that what the portal edits is the real thing; only the address is one that cannot exist
const TOML_AT_FIRST = readFileSync(join(REPO_ROOT, "fly.toml"), "utf8").replace(/PUBLIC_URL = "[^"]*"/, 'PUBLIC_URL = "https://forum.gesserit.invalid"');
writeFileSync(TOML, TOML_AT_FIRST);
const APP_AT_FIRST = TOML_AT_FIRST.match(/^app = "([^"]+)"/m)[1];

const flyState = () => JSON.parse(readFileSync(STATE, "utf8"));
/** every command line `fly` has been handed so far */
const calls = () =>
  readFileSync(CALLS, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const called = (...words) => calls().filter(({ args }) => words.every((word, i) => args[i] === word));

/* ------------------------------------------------------------ the portal */

const freePort = () =>
  new Promise((done, fail) => {
    const probe = createProbe();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

let base;
let port;
let key;
let cookie;
let csrf;
let child;
let flyDev; // stands where <app>.fly.dev would: answers once the stand-in has "deployed"

before(async () => {
  flyDev = createServer((req, res) => {
    const deployed = Object.values(flyState().apps).some((app) => app.machines > 0);
    res.writeHead(deployed && req.url === "/login" ? 200 : 503, { "Content-Type": "text/html" });
    res.end(deployed ? "<title>Sign in · Gesserit</title>" : "");
  });
  await new Promise((ready) => flyDev.listen(0, "127.0.0.1", ready));

  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["portal/portal.mjs"], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      PORTAL_PORT: String(port),
      PORTAL_OPEN: "0",
      PORTAL_FLY_TOML: TOML,
      PORTAL_FLY_ADDRESS: `http://127.0.0.1:${flyDev.address().port}`,
      FLYCTL: FLY,
      DATA_DIR: HERE,
      // where the forum on this machine would be, were it running: nothing is
      PORT: String(await freePort()),
      HOST: "127.0.0.1",
      PUBLIC_URL: "",
      LATEX: "off",
      FAKE_STATE: STATE,
      FAKE_CALLS: CALLS,
      FAKE_THERE: THERE,
      FAKE_HOLD: HOLD,
      FAKE_SERVER_ROOT: SERVER_ROOT,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  key = await new Promise((ready, fail) => {
    let printed = "";
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`the portal stopped early (${code})`)));
    child.stdout.on("data", (chunk) => {
      printed += chunk;
      const found = printed.match(/\?key=([A-Za-z0-9_-]+)/);
      if (found) ready(found[1]);
    });
  });

  const opened = await fetch(`${base}/?key=${key}`, { redirect: "manual" });
  cookie = opened.headers.get("set-cookie").split(";")[0];
  csrf = (await read("/members/here")).match(/name="_csrf" value="([^"]+)"/)[1];
});

after(async () => {
  rmSync(HOLD, { force: true });
  if (child && child.exitCode === null) {
    const gone = new Promise((done) => child.once("exit", done));
    child.kill();
    await gone;
  }
  await new Promise((done) => flyDev.close(done));
  rmSync(scratch, { recursive: true, force: true });
});

/* ---------------------------------------------------------------- helpers */

const get = (path, headers = {}) => fetch(base + path, { redirect: "manual", headers: { Cookie: cookie, ...headers } });
const read = async (path) => (await get(path)).text();

/** posts a form as the portal's own pages do, unless told otherwise */
function post(path, fields = {}, { token = csrf, headers = {} } = {}) {
  const body = new URLSearchParams(fields);
  if (token) body.set("_csrf", token);
  return fetch(base + path, { method: "POST", redirect: "manual", headers: { Cookie: cookie, Origin: base, ...headers }, body });
}

function sentTo(response) {
  assert.equal(response.status, 303, `expected to be sent on, got ${response.status}`);
  return response.headers.get("location");
}

/** posts a form, follows where it leads, and gives back the page there */
const submit = async (path, fields) => read(sentTo(await post(path, fields)));

/** posts a form that starts a job, waits for the job to end, and gives back how it ended and what it printed */
async function run(path, fields) {
  const location = sentTo(await post(path, fields));
  assert.match(location, /^\/jobs\/\d+$/, `${path} should start a job, but led to ${location}`);
  for (let i = 0; i < 400; i++) {
    const progress = await (await get(`${location}/output?from=0`, { Accept: "application/json" })).json();
    if (progress.status !== "running") return { ...progress, location };
    await new Promise((wake) => setTimeout(wake, 25));
  }
  throw new Error(`${path} did not finish`);
}

/** how a step of the overview stands: done, next, wait, unsure or later */
function stepState(page, title) {
  const found = [...page.matchAll(/<li class="step step--([a-z]+)">[\s\S]*?<h2>([^<]+?)\s*(?:<|$)/g)].find(([, , name]) => name.trim() === title);
  assert.ok(found, `the overview has no step “${title}”`);
  return found[1];
}

/** a request with a Host of one's choosing, which fetch will not send */
const withHost = (host) =>
  new Promise((done, fail) => {
    const req = httpRequest({ host: "127.0.0.1", port, path: "/", headers: { Host: host, Cookie: cookie } }, (res) => {
      res.resume();
      res.on("end", () => done(res.statusCode));
    });
    req.on("error", fail);
    req.end();
  });

/* ------------------------------------------------------- who it answers */

test("the portal answers only to the browser that was opened with its key", async () => {
  for (const path of ["/", "/members/here", "/fly", "/static/portal.css", "/jobs/1/output", "/?key=not-the-key", "/?key="]) {
    const response = await fetch(base + path, { redirect: "manual" });
    assert.equal(response.status, 403, `${path} without the key`);
    const page = await response.text();
    assert.ok(!page.includes("_csrf") && !page.includes("portal.css"), "and nothing of the portal is sent");
  }
  assert.equal((await fetch(base + "/", { headers: { Cookie: "gesserit_portal=guess" } })).status, 403);

  // the key leaves the address as soon as it has been used, and the cookie is not one a script or another site can use
  const opened = await fetch(`${base}/members/here?key=${key}&x=1`, { redirect: "manual" });
  assert.equal(sentTo(opened), "/members/here?x=1");
  assert.match(opened.headers.get("set-cookie"), /^gesserit_portal=[A-Za-z0-9_-]+; Path=\/; HttpOnly; SameSite=Strict$/);

  assert.equal((await get("/")).status, 200);
  assert.equal((await get("/nowhere")).status, 404);
});

test("it answers at 127.0.0.1 and by no other name, so that no other name can be made to lead to it", async () => {
  assert.equal(await withHost(`127.0.0.1:${port}`), 200);
  assert.equal(await withHost(`localhost:${port}`), 200);
  for (const host of ["evil.example", `evil.example:${port}`, "127.0.0.1", `127.0.0.1:${port + 1}`])
    assert.equal(await withHost(host), 403, `asked for as ${host}`);
});

test("a form is taken only from the portal's own pages", async () => {
  const fields = { app: "taken-over", region: "lhr" };
  const refused = async (options, why) => {
    const response = await post("/fly/settings", fields, options);
    assert.equal(response.status, 403, why);
  };
  await refused({ token: "" }, "without the token");
  await refused({ token: "guess" }, "with a wrong token");
  await refused({ headers: { Origin: "https://evil.example" } }, "from another site");
  await refused({ headers: { Origin: `http://127.0.0.1:${port + 1}` } }, "from another program on this machine");
  await refused({ headers: { Origin: "null" } }, "from a page with no origin");
  await refused({ headers: { "Sec-Fetch-Site": "cross-site" } }, "said by the browser to be from another site");
  await refused({ headers: { "Sec-Fetch-Site": "same-site" } }, "or from another port");
  assert.equal(readFileSync(TOML, "utf8"), TOML_AT_FIRST, "and nothing was changed");

  // and with the key but no cookie, a form is not taken at all
  const response = await fetch(`${base}/fly/settings?key=${key}`, { method: "POST", redirect: "manual", headers: { Origin: base }, body: new URLSearchParams({ ...fields, _csrf: csrf }) });
  assert.equal(response.status, 403);
  assert.equal(readFileSync(TOML, "utf8"), TOML_AT_FIRST);
});

test("its pages load nothing from elsewhere and run no script but its own", async () => {
  const response = await get("/");
  const policy = response.headers.get("content-security-policy");
  assert.match(policy, /default-src 'self'/);
  assert.match(policy, /script-src 'self'/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const page = await response.text();
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(page), "no script is written into a page");
  for (const [, address] of page.matchAll(/(?:href|src)="(\/(?:static|assets)\/[^"]+)"/g))
    assert.equal((await get(address)).status, 200, `${address} is there`);
});

/* ------------------------------------------------- the forum on this machine */

test("before anything is done, the overview says what is first", async () => {
  const page = await read("/?fresh=1");
  assert.equal(stepState(page, "Install the fly program"), "done");
  assert.equal(stepState(page, "Sign in to Fly.io"), "next");
  assert.equal(stepState(page, "Create the app"), "later");
  assert.equal(stepState(page, "Connect the domain"), "later");
  assert.match(page, /action="\/fly\/login"/);
  assert.ok(!page.includes('action="/fly/deploy"'), "what cannot be done yet is not offered");
  assert.match(page, /The forum on this machine[\s\S]*No admin yet/);
  assert.match(page, /Not running/);
  // with nothing on Fly.io yet, members are those of the forum here
  assert.equal(sentTo(await get("/members")), "/members/here");
  assert.equal(sentTo(await get("/activity")), "/activity/here");
});

test("the forum on this machine is given its first admin, whose password is shown once", async () => {
  assert.match(await read("/members/here"), /Nobody is in this forum yet/);

  const location = sentTo(await post("/members/here/add", { name: "Zak Hurst", username: "zak", role: "admin" }));
  const page = await read(location);
  const password = page.match(/id="issued-password">([^<]+)</)?.[1];
  assert.ok(password, "the password is on the page the form led to");
  assert.match(page, /Added Zak Hurst/);
  assert.ok(!(await read(location)).includes("issued-password"), "and is not there when the page is opened again");

  const zak = users.byUsername("zak");
  assert.equal(zak.role, "admin");
  assert.ok(await auth.verifyPassword(password, zak.password_hash), "it is the password that signs in");

  // what could not be done is said, with what was typed still in the form
  const again = await submit("/members/here/add", { name: "Zak Again", username: "zak", role: "member" });
  assert.match(again, /class="notice notice--error"[^>]*>That screen name is taken\./);
  assert.match(again, /name="name" value="Zak Again"/);
});

test("members are made admins and sub-admins, signed out, removed and restored from the portal", async () => {
  const zak = users.byUsername("zak");
  await submit("/members/here/add", { name: "Mira Okafor", username: "mira", role: "member" });
  const mira = users.byUsername("mira");
  // whoever is added as a member is a sister, of the middle shell, and a sister is given nothing of the core's.
  // Which layer a member is of is said in the forum's Member Log, which is done here by hand
  assert.equal(shellOf(mira), "middle");
  assert.match(
    await read(sentTo(await fetch(`${base}/members/here/${mira.id}/permissions`, { method: "POST", redirect: "manual", headers: { Cookie: cookie, Origin: base }, body: new URLSearchParams([["_csrf", csrf], ["can", "edit"]]) }))),
    /notice--error[^>]*>A sister holds nothing in the core\. Bring them into the core first\./
  );
  assert.equal(users.byId(mira.id).permissions, "");
  users.setShell(mira.id, "core");

  // there is always an admin
  assert.match(await submit(`/members/here/${zak.id}/role`, { role: "member" }), /notice--error[^>]*>Zak Hurst is the only admin/);
  assert.equal(users.byId(zak.id).role, "admin");
  const offered = await read("/members/here");
  assert.ok(!offered.includes(`/members/here/${zak.id}/remove`), "and an admin is not offered for removal");
  assert.ok(!offered.includes(`/members/here/${zak.id}/role`), "nor the only admin to be made a member");
  assert.ok(offered.includes(`/members/here/${mira.id}/role`));

  // a sub-admin: the page lists what the forum can give, and what is ticked is what is held
  const choosing = await read(`/members/here/${mira.id}/permissions`);
  for (const can of ["write", "edit", "moderate", "members", "projects"]) assert.match(choosing, new RegExp(`name="can" value="${can}"`));
  const body = new URLSearchParams([["_csrf", csrf], ["can", "moderate"], ["can", "members"], ["can", "everything"]]);
  const saved = await fetch(`${base}/members/here/${mira.id}/permissions`, { method: "POST", redirect: "manual", headers: { Cookie: cookie, Origin: base }, body });
  assert.match(await read(sentTo(saved)), /Mira Okafor is now a sub-admin\./);
  assert.deepEqual(permissionKeys(users.byId(mira.id).permissions).sort(), ["members", "moderate"]);
  assert.match(await read("/members/here"), /tag--sub">Sub-admin</);
  assert.equal(sentTo(await get(`/members/here/${zak.id}/permissions`)).split("?")[0], "/members/here", "an admin has no permissions to choose");

  // made an admin and a member again
  assert.match(await submit(`/members/here/${mira.id}/role`, { role: "admin" }), /Mira Okafor is now an admin\./);
  assert.equal(users.byId(mira.id).role, "admin");
  assert.match(await submit(`/members/here/${mira.id}/role`, { role: "member" }), /Mira Okafor is a member again\./);

  // signed out, of one place from the activity page and of all from the members'
  auth.createSession(mira.id, "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0");
  auth.createSession(mira.id);
  const activity = await read(`/activity/here?member=${mira.id}`);
  const session = activity.match(/name="session" value="(\d+)"/)[1];
  const ended = await post(`/members/here/${mira.id}/sign-out`, { session, back: `/activity/here?member=${mira.id}` });
  assert.equal(sentTo(ended).split("&f=")[0], `/activity/here?member=${mira.id}`, "and one is sent back to where one was");
  assert.equal(auth.sessionsFor(mira.id).length, 1);
  // a form cannot send the browser anywhere but back into the portal
  for (const back of ["https://evil.example/", "//evil.example", "/fly/logout", "/members/here/../../fly"])
    assert.equal(sentTo(await post(`/members/here/${mira.id}/sign-out`, { back })).split("?")[0], "/members/here");
  assert.equal(auth.sessionsFor(mira.id).length, 0);

  // a new password
  const reissued = await submit(`/members/here/${mira.id}/password`);
  assert.match(reissued, /New password for Mira Okafor/);
  assert.ok(await auth.verifyPassword(reissued.match(/id="issued-password">([^<]+)</)[1], users.byId(mira.id).password_hash));

  // removed, and restored
  assert.match(await submit(`/members/here/${mira.id}/remove`), /Mira Okafor has been removed/);
  assert.equal(users.byId(mira.id).active, 0);
  assert.match(await read("/members/here"), /tag--removed">Removed</);
  assert.match(await submit(`/members/here/${mira.id}/restore`), /Mira Okafor has been restored/);
  assert.equal(users.byId(mira.id).active, 1);

  // and all of it is on the record, as done from the server
  const record = await read(`/activity/here?member=${mira.id}`);
  for (const said of ["added Mira Okafor", "made Mira Okafor a sub-admin: ", "made Mira Okafor an admin", "gave Mira Okafor a new password", "removed Mira Okafor", "restored Mira Okafor"])
    assert.ok(record.includes(said), `the record says “${said}”`);
  assert.match(record, /<em>From the server<\/em>/);

  assert.equal((await get("/members/elsewhere")).status, 404);
  assert.equal((await get("/members/here/99999/permissions")).status, 404);
  assert.match(await submit("/members/here/99999/remove"), /There is no such member\./);
});

/* ------------------------------------------------------------------ Fly.io */

test("signing in to Fly.io is left to fly, whose link the portal shows", async () => {
  // not signed in, the forum there cannot be asked, and the page says why
  assert.match(await read("/members/fly"), /You are not signed in to Fly\.io\./);

  const job = await run("/fly/login");
  assert.equal(job.status, "done");
  assert.match(job.text, /^\$ fly auth login\n/);
  assert.match(job.text, /https:\/\/fly\.io\/app\/auth\/cli\/0123456789abcdef/);
  assert.match(await read(job.location), /id="job-back" href="\/\?fresh=1"/);

  const page = await read("/?fresh=1");
  assert.equal(stepState(page, "Sign in to Fly.io"), "done");
  assert.match(page, /Signed in as zak@example\.org/);
  assert.equal(stepState(page, "Create the app"), "next");
  assert.equal(stepState(page, "Deploy the forum"), "later");
});

test("the app's name and region are changed in fly.toml and nowhere else, and only to what such things can be", async () => {
  for (const [app, region] of [["Bad Name", "ewr"], ["-leading", "ewr"], ["fine", "newark"], ["a;b", "ewr"], ['x"\ny = "z', "ewr"], ["", ""]])
    assert.match(await submit("/fly/settings", { app, region }), /notice--error/, `${JSON.stringify([app, region])} is refused`);
  assert.equal(readFileSync(TOML, "utf8"), TOML_AT_FIRST);

  assert.match(await submit("/fly/settings", { app: "gesserit-renamed", region: "lhr" }), /Saved to fly\.toml\./);
  const now = readFileSync(TOML, "utf8");
  assert.match(now, /^app = "gesserit-renamed"$/m);
  assert.match(now, /^primary_region = "lhr"$/m);
  assert.equal(
    now.replace('app = "gesserit-renamed"', `app = "${APP_AT_FIRST}"`).replace('primary_region = "lhr"', 'primary_region = "ewr"'),
    TOML_AT_FIRST,
    "every other line is as it was"
  );
  assert.match(await submit("/fly/settings", { app: "gesserit-renamed", region: "lhr" }), /Nothing was changed\./);
  assert.match(await read("/?fresh=1"), /It will be called <code>gesserit-renamed<\/code> and live in <code>lhr<\/code>/);
});

test("the app is created and deployed with the commands one would type, in the folder fly.toml is in", async () => {
  assert.match(await submit("/fly/create", { org: "my org; rm -rf ~" }), /notice--error/);
  assert.equal(called("apps", "create").length, 0, "what does not look like an organisation is not passed on");

  const created = await run("/fly/create", { org: "personal" });
  assert.equal(created.status, "done");
  assert.deepEqual(called("apps", "create").at(-1).args, ["apps", "create", "gesserit-renamed", "--org", "personal"]);

  let page = await read("/?fresh=1");
  assert.equal(stepState(page, "Create the app"), "done");
  assert.equal(stepState(page, "Deploy the forum"), "next");

  // a name already taken: fly says so, and so does the portal
  const taken = await run("/fly/create", { org: "personal" });
  assert.equal(taken.status, "failed");
  assert.match(taken.text, /Name has already been taken/);
  assert.match(await read(taken.location), /id="job-failed">/);

  const deployed = await run("/fly/deploy");
  assert.equal(deployed.status, "done");
  const { args, cwd } = called("deploy").at(-1);
  // one machine: a second would have a database of its own
  assert.deepEqual(args, ["deploy", "--ha=false", "--yes"]);
  assert.equal(cwd, FOLDER);
  assert.match(deployed.text, /^\$ fly deploy --ha=false --yes\n/);

  page = await read("/?fresh=1");
  assert.equal(stepState(page, "Deploy the forum"), "done");
  assert.equal(stepState(page, "The forum answers"), "done");
  assert.equal(stepState(page, "Make its first admin"), "next");
  assert.match(page, /href="\/members\/fly">Add the first admin</);
  // now that there is a forum on Fly.io, it is the one the members' page opens on
  assert.equal(sentTo(await get("/members")), "/members/fly");
});

test("the forum on Fly.io is managed through fly, and is not the forum on this machine", async () => {
  const earlier = called("ssh", "console").length;
  assert.match(await read("/members/fly"), /Nobody is in this forum yet/);
  const page = await submit("/members/fly/add", { name: "Ada Admin", username: "ada", role: "admin" });
  assert.match(page, /Added Ada Admin/);
  assert.match(page, /They sign in to the forum on Fly\.io with it/);

  // asked over `fly ssh console`: one command, whose only argument from the portal is one plain word
  const asked = called("ssh", "console").slice(earlier).map(({ args }) => {
    assert.deepEqual(args.slice(0, 6), ["ssh", "console", "-a", "gesserit-renamed", "-q", "-C"]);
    assert.match(args[6], /^\/usr\/local\/bin\/forum-admin [A-Za-z0-9_-]+$/);
    assert.equal(args.length, 7);
    return JSON.parse(Buffer.from(args[6].split(" ")[1], "base64url"));
  });
  assert.deepEqual(asked.find((request) => request.do === "add"), { do: "add", name: "Ada Admin", username: "ada", role: "admin" });

  const there = await read("/members/fly");
  assert.ok(there.includes("<strong>Ada Admin</strong>") && !there.includes("<strong>Mira Okafor</strong>"));
  const here = await read("/members/here");
  assert.ok(here.includes("<strong>Mira Okafor</strong>") && !here.includes("<strong>Ada Admin</strong>"));
  assert.equal(users.byUsername("ada"), undefined, "nothing was written to the database here");
  assert.ok(existsSync(join(THERE, "gesserit.db")));

  const overview = await read("/?fresh=1");
  assert.equal(stepState(overview, "Make its first admin"), "done");
  assert.equal(stepState(overview, "Connect the domain"), "next");
  assert.match(await read("/activity/fly"), /<em>From the server<\/em> added Ada Admin as an admin/);
});

test("the domain is told to Fly.io and to the forum, and only a domain is", async () => {
  for (const host of ["forum.example.org; rm -rf ~", "not a domain", "localhost", "-x.example.org", "forum.example.org --yes", "gesserit-renamed.fly.dev"])
    assert.match(await submit("/domain/connect", { host }), /notice--error/, `${host} is refused`);
  assert.equal(called("certs", "add").length, 0);
  assert.match(readFileSync(TOML, "utf8"), /PUBLIC_URL = "https:\/\/forum\.gesserit\.invalid"/);

  // typed as an address, it is still the name that is taken
  const job = await run("/domain/connect", { host: "https://Members.Gesserit.invalid/" });
  assert.equal(job.status, "done");
  assert.deepEqual(called("certs", "add").at(-1).args, ["certs", "add", "members.gesserit.invalid", "-a", "gesserit-renamed"]);
  assert.match(job.text, /\$ fly certs setup members\.gesserit\.invalid -a gesserit-renamed\n/);
  assert.match(job.text, /Add a CNAME record/);
  assert.match(readFileSync(TOML, "utf8"), /^\s*PUBLIC_URL = "https:\/\/members\.gesserit\.invalid"$/m);

  // the forum that is running was deployed with the old address, and takes forms only from its own: the page says to deploy
  const back = (await read(job.location)).match(/id="job-back" href="([^"]+)"/)[1].replaceAll("&amp;", "&");
  let page = await read(back);
  assert.match(page, /fly\.toml now says the forum is at https:\/\/members\.gesserit\.invalid/);
  assert.match(page, /Fly\.io has been told of it\./);
  assert.match(page, /It has no DNS record yet\./);
  assert.match(page, /was deployed with\s+<code>https:\/\/forum\.gesserit\.invalid<\/code>/);
  assert.match(page, /Add a CNAME record for members\.gesserit\.invalid pointing at gesserit-renamed\.fly\.dev/);
  assert.equal(stepState(await read("/"), "Connect the domain"), "wait");

  assert.equal((await run("/fly/deploy")).status, "done");
  page = await read("/domain?fresh=1");
  assert.ok(!page.includes("was deployed with"), "once deployed, the forum knows its address");

  const removed = await run("/domain/remove", { host: "members.gesserit.invalid" });
  assert.equal(removed.status, "done");
  assert.deepEqual(called("certs", "remove").at(-1).args, ["certs", "remove", "members.gesserit.invalid", "-a", "gesserit-renamed", "--yes"]);
  assert.match(await read("/domain?fresh=1"), /Fly\.io has not been told of it yet/);
});

test("the Fly.io page shows how the app stands and runs what its buttons say", async () => {
  const page = await read("/fly?fresh=1");
  assert.match(page, /Signed in as <strong>zak@example\.org<\/strong>/);
  assert.match(page, /Name {5}= gesserit-renamed/);
  assert.match(page, /66\.241\.124\.9/);
  assert.match(page, /name="volume" value="vol_4y5k3v1n0m8qzx9r"/);

  const expected = [
    ["/fly/logs", {}, ["logs", "-a", "gesserit-renamed", "--no-tail"]],
    ["/fly/restart", {}, ["apps", "restart", "gesserit-renamed"]],
    ["/fly/validate", {}, ["config", "validate", "--strict"]],
    ["/fly/ips", { kind: "v4" }, ["ips", "allocate-v4", "--shared", "-a", "gesserit-renamed", "--yes"]],
    ["/fly/ips", { kind: "v6" }, ["ips", "allocate-v6", "-a", "gesserit-renamed"]],
    ["/fly/snapshot", { volume: "vol_4y5k3v1n0m8qzx9r" }, ["volumes", "snapshots", "create", "vol_4y5k3v1n0m8qzx9r", "-a", "gesserit-renamed"]],
    ["/fly/snapshots", { volume: "vol_4y5k3v1n0m8qzx9r" }, ["volumes", "snapshots", "list", "vol_4y5k3v1n0m8qzx9r", "-a", "gesserit-renamed"]],
  ];
  for (const [path, fields, args] of expected) {
    const job = await run(path, fields);
    assert.equal(job.status, "done", `${path}: ${job.text}`);
    assert.deepEqual(calls().at(-1).args, args);
  }
  assert.match((await run("/fly/logs")).text, /Gesserit forum listening/);

  const before = calls().length;
  for (const volume of ["vol_x; rm -rf ~", "", "-a other-app"]) assert.equal((await post("/fly/snapshot", { volume })).status, 400);
  assert.equal(calls().length, before, "what is not a volume is not passed on");
});

test("there is one deploy at a time, and it can be stopped", async () => {
  writeFileSync(HOLD, "");
  try {
    const first = sentTo(await post("/fly/deploy"));
    assert.equal(sentTo(await post("/fly/deploy")), first, "a second press leads to the deploy already running");
    const watching = await read(first);
    assert.match(watching, /data-status="running"/);
    assert.match(watching, /id="job-back"[^>]* hidden/);

    assert.equal(sentTo(await post(`${first}/stop`)), first);
    let progress;
    for (let i = 0; i < 200; i++) {
      progress = await (await get(`${first}/output?from=0`)).json();
      if (progress.status !== "running") break;
      await new Promise((wake) => setTimeout(wake, 25));
    }
    assert.equal(progress.status, "failed");
    assert.match(progress.text, /Stopped\.\n$/);
    // only what is new is sent to a page that has the rest
    assert.equal((await (await get(`${first}/output?from=${progress.at}`)).json()).text, "");
  } finally {
    rmSync(HOLD, { force: true });
  }
  assert.match(await read("/"), /What the portal has run/);
  assert.equal((await get("/jobs/99999")).status, 404);
});

test("signed out of Fly.io, the forum on this machine is still managed", async () => {
  assert.equal((await run("/fly/logout")).status, "done");
  const page = await read("/?fresh=1");
  assert.equal(stepState(page, "Sign in to Fly.io"), "next");
  assert.equal(sentTo(await get("/members")), "/members/here");
  assert.match(await read("/members/here"), /Mira Okafor/);
});
