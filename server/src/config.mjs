/*
 * Everything the server reads from its environment.
 *
 *   PORT         port to listen on                         (default 8787)
 *   HOST         address to bind                           (default 127.0.0.1)
 *   PUBLIC_URL   where members reach the forum, e.g.
 *                https://forum.gesserit.org. An https URL
 *                turns on Secure cookies and pins the
 *                origin that forms may be posted from.
 *                (On Fly.io the app's fly.dev address is
 *                the default, and is always allowed too.)
 *   DATA_DIR     where the SQLite database lives           (default server/data)
 *   LANDING_URL  the public landing page                   (default https://gesserit.org/)
 *   TRUST_PROXY  set behind a reverse proxy, so the sign-in
 *                limiter sees the visitor's address and not
 *                the proxy's. Either 1, for a proxy that adds
 *                the address to X-Forwarded-For (Caddy, nginx),
 *                or the name of the header the proxy puts it
 *                in, e.g. Fly-Client-IP on Fly.io.
 *   PUSH_CONTACT who a push service can write to about the
 *                notifications the forum sends: an https
 *                address or a mailto: one             (default LANDING_URL)
 *   PUSH_HOSTS   push services to send notifications through
 *                besides those of Chrome, Firefox, Edge and
 *                Safari, as host names with commas between
 *   PUSH_DELAY_MS how long to wait before notifying of a
 *                message, so that whoever is reading the
 *                conversation is not told of it          (default 5000)
 *   PACE         "off" to stop counting how fast members
 *                read (see src/pace.mjs); for tests
 *   MESSAGES     "on" to bring back the conversations
 *                between members, which are put away      (default off)
 *   PROJECTS     "on" to bring back the projects, which
 *                are put away with them                    (default off)
 *   NOTIFICATIONS "on" to bring back the notifications a
 *                member's devices were sent, which are
 *                put away too: nothing is sent, and no
 *                device is taken on                        (default off)
 *   VERSIONS     "on" to bring back the pages of a piece's
 *                earlier wordings. Each is still kept; with
 *                this off none is shown or put back        (default off)
 *   MARGINS      "on" to bring back the margin notes and the
 *                commentaries under what is written here.
 *                What was said in them is kept              (default off)
 *   EDITOR_TOOLS "on" to bring back the buttons over the page a
 *                piece is written on that put something into
 *                it (a link, an article, a picture, a formula,
 *                a diagram) and the list of what the editor
 *                shows (the page, plain text, a preview). What
 *                they made is still read and drawn             (default off)
 *   CANON        "on" to bring back the page that lists what the
 *                main admin has published, and the mark under
 *                such a piece that leads to it. What is written
 *                is where it was, and is read as before        (default off)
 *   LEDGER_NOTES "on" to bring back the column of notes beside the
 *                foundations in Editorial, where a few words
 *                were typed of each. What was typed is kept;
 *                what is said of a piece is said in comments  (default off)
 *   OUTER_DESIGN who has the page the landing page is drafted
 *                on: "members" (everyone reads it, comments and
 *                suggests; those who edit change it), "keepers"
 *                (only those who keep the corpus), or "off" to
 *                put it away. What it holds is kept     (default members)
 *   OUTER_PAGE   where the landing page is read from when it is
 *                brought into the draft: a file or an https
 *                address    (default ../index.html, else LANDING_URL)
 *   TEXTS        "on" to bring back the texts the forum
 *                sends from a number of its own: the page
 *                they are written and sent from, and the
 *                text about a piece. With it off, whoever
 *                is invited is given a link, which an
 *                admin sends them by hand                 (default off)
 *   NUMBERS_KEY  the secret that the telephone numbers of
 *                those who are invited are sealed with in
 *                the database: any 32 characters or more,
 *                kept apart from the database. Without it
 *                no number can be kept. Lose it and the
 *                numbers cannot be read again; change it
 *                and the same.
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN
 *                the account that texts are sent through
 *   TWILIO_FROM  what they are sent from: a number of that
 *                account's, as +14155550100, or one of its
 *                messaging services, as MG…
 *   TWILIO_API   where that account is reached           (default https://api.twilio.com)
 *   TEXT_GAP_MS  how long to leave between one text and
 *                the next when many are sent             (default 1100)
 *   OUTER_REPO   the repository the landing page is published
 *                from, as owner/name. With OUTER_TOKEN it is
 *                where pieces marked Missionaria are to be
 *                sent (src/outer.mjs); the sending is not
 *                built yet, and nothing is sent whatever is set
 *   OUTER_BRANCH the branch of it that is published        (default main)
 *   OUTER_PATH   the folder of it the pieces go under, which
 *                is the only one ever written to           (default missionaria)
 *   OUTER_TOKEN  a token that may write that repository's
 *                contents and nothing else. Never logged.
 *   OUTER_API    where GitHub is reached                    (default https://api.github.com)
 *   SIGNAL_CLI   the signal-cli program, by which the main
 *                admin's Signal account is linked and sent
 *                through                                   (default signal-cli, on the PATH)
 *   WHATSAPP_CLIENT the package that does the same for
 *                WhatsApp                                  (default baileys)
 *   LATEX        the latex program that draws diagrams     (default: looked for on the PATH
 *   DVISVGM      and the dvisvgm that makes them SVG        and where TeX is usually installed)
 *                Set either to "off" to leave diagrams undrawn.
 */

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export const SERVER_ROOT = resolve(HERE, "..");
export const REPO_ROOT = resolve(SERVER_ROOT, "..");

/* On Fly.io an app also answers at <its name>.fly.dev, before it is given a name of its own and after.
   Fly sets FLY_APP_NAME on every machine, so there the forum knows that address without being told. */
const flyUrl = process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : "";

const publicUrl = (process.env.PUBLIC_URL || flyUrl).replace(/\/+$/, "");

/** the hosts of these addresses, leaving out any that are empty: "https://forum.gesserit.org" is "forum.gesserit.org" */
export const hostsOf = (...urls) => [...new Set(urls.filter(Boolean).map((url) => new URL(url).host))];

/**
 * The request header a proxy in front is trusted to give the visitor's
 * address in, from what TRUST_PROXY is set to; "" where there is no proxy.
 * A setting that cannot be understood stops the server rather than leaving
 * it to count every visitor as the proxy.
 */
export function proxyHeader(setting = "") {
  const said = setting.trim().toLowerCase();
  if (["", "0", "off", "false", "no"].includes(said)) return "";
  if (["1", "on", "true", "yes"].includes(said)) return "x-forwarded-for";
  if (/^[a-z][a-z0-9-]*$/.test(said)) return said;
  throw new Error(`TRUST_PROXY is ${JSON.stringify(setting)}: set it to 1, or to the name of a header such as Fly-Client-IP.`);
}

export const config = {
  port: Number(process.env.PORT) || 8787,
  host: process.env.HOST || "127.0.0.1",
  publicUrl,
  // the hosts forms may be posted from; none are named on your own machine, where it is whichever the request came to
  ownHosts: hostsOf(publicUrl, flyUrl),
  secureCookies: publicUrl.startsWith("https://"),
  dataDir: resolve(process.env.DATA_DIR || resolve(SERVER_ROOT, "data")),
  landingUrl: process.env.LANDING_URL || "https://gesserit.org/",
  trustProxy: proxyHeader(process.env.TRUST_PROXY),
  pushContact: process.env.PUSH_CONTACT || process.env.LANDING_URL || "https://gesserit.org/",
  pushHosts: (process.env.PUSH_HOSTS || "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
  // how long after something is said before devices are told of it: whoever was looking has read it by then
  pushDelayMs: /^\d+$/.test(process.env.PUSH_DELAY_MS || "") ? Number(process.env.PUSH_DELAY_MS) : 5000,
  // whether reading faster than anyone reads is refused
  pace: (process.env.PACE || "").toLowerCase() !== "off",
  // Two parts of the forum that are put away for now. Each is all still here, and what was said and
  // written in it is kept; switched on, it is back as it was.
  messages: (process.env.MESSAGES || "").toLowerCase() === "on",
  projects: (process.env.PROJECTS || "").toLowerCase() === "on",
  // The notifications sent to a member's devices are put away as well: Preferences has no place to turn them
  // on or off, so until it has, no device is taken on and none is told anything.
  notifications: (process.env.NOTIFICATIONS || "").toLowerCase() === "on",
  // The earlier wordings of a piece are still kept, each as a version, but the pages they were read,
  // compared and put back from are put away: for now a piece is what it says, and nothing is said of what it said.
  versions: (process.env.VERSIONS || "").toLowerCase() === "on",
  // And so are the margins of what is written here: the notes members made in them, the replies to
  // those, and the commentaries that answered a piece. For now a piece's page is the piece.
  margins: (process.env.MARGINS || "").toLowerCase() === "on",
  // And the texts the forum sends from a number of its own: the page their words are kept on and they
  // are sent to many from, the texting of one person, and the text about a piece. Whoever is invited
  // is handed a link by an admin, who texts it from their own telephone. What was sent is still kept.
  texts: (process.env.TEXTS || "").toLowerCase() === "on",
  // And the buttons of the editor that put something into a piece, with the list of the ways the editor can
  // show it: a piece is written on the page as it will look, with its headings, its lists and its emphasis.
  editorTools: (process.env.EDITOR_TOOLS || "").toLowerCase() === "on",
  // The page of the canon, which lists what the main admin has published, is put away, with the mark under
  // such a piece that led to it: the corpus is where a piece is found. CANON=on brings both back.
  canon: (process.env.CANON || "").toLowerCase() === "on",
  // The few words that were noted of each of the foundations in Editorial, in a column of their own, are put away:
  // what those who edit say of a piece they say in its comments. Every note is still kept (posts.note).
  ledgerNotes: (process.env.LEDGER_NOTES || "").toLowerCase() === "on",
  // The contents of a piece that has sections, down the right-hand edge of its page, which follow the reading and
  // lead to each section. They are there unless they are switched off (CONTENTS=off).
  contents: (process.env.CONTENTS || "").toLowerCase() !== "off",
  // How a whole book is drawn among the foundations: its title under a small open book ("mark"), or, as it was before,
  // as a territory with a soft border about its title (BOOKS=territory).
  books: (process.env.BOOKS || "").toLowerCase() === "territory" ? "territory" : "mark",
  // whether a piece opens with a drop capital: put away, and set again with DROPCAPS=on
  dropcaps: (process.env.DROPCAPS || "").toLowerCase() === "on",
  // The house: the calendar of what happens there, the board beside it and the map of its rooms, which the
  // admins keep. It is there unless it is switched off (HOUSE=off), when what was kept in it stays as it is.
  house: (process.env.HOUSE || "").toLowerCase() !== "off",
  // The page the landing page is drafted on (src/routes-outer.mjs): its words put in order and reworded by those
  // who edit, with what is said and suggested of them. It is every member's to read, comment on and suggest for
  // ("members"), or only theirs who keep the corpus (OUTER_DESIGN=keepers), or put away (OUTER_DESIGN=off), when
  // every version and everything said of the draft stays as it is.
  outerDesign: ["keepers", "off"].includes((process.env.OUTER_DESIGN || "").toLowerCase()) ? (process.env.OUTER_DESIGN || "").toLowerCase() : "members",
  // Where the landing page is read from when it is brought into the draft: a file, or an address. Unless it is
  // said (OUTER_PAGE), that is index.html beside the forum where the whole repository is there, as it is on a
  // machine of one's own, and otherwise the landing page itself, as anyone is sent it.
  outerPage: (process.env.OUTER_PAGE || "").trim(),
  // where the house is, for what day it is there: the name of a time zone, as "Europe/London" is one
  houseZone: process.env.HOUSE_TZ || "America/Los_Angeles",
  // what the numbers of those who are invited are sealed with; and the account that texts them
  numbersKey: process.env.NUMBERS_KEY || "",
  sms: {
    sid: process.env.TWILIO_ACCOUNT_SID || "",
    token: process.env.TWILIO_AUTH_TOKEN || "",
    from: process.env.TWILIO_FROM || "",
    api: (process.env.TWILIO_API || "https://api.twilio.com").replace(/\/+$/, ""),
  },
  // Where the landing page is published from, for sending it the pieces marked Missionaria (src/outer.mjs).
  // Only the groundwork is there: with all of this set, still nothing is sent.
  outer: {
    repo: (process.env.OUTER_REPO || "").trim(),
    branch: (process.env.OUTER_BRANCH || "main").trim(),
    path: process.env.OUTER_PATH || "missionaria",
    token: process.env.OUTER_TOKEN || "",
    api: (process.env.OUTER_API || "https://api.github.com").replace(/\/+$/, ""),
  },
  // how long to leave between one text and the next when many are sent: a carrier takes about one a second
  textGapMs: /^\d+$/.test(process.env.TEXT_GAP_MS || "") ? Number(process.env.TEXT_GAP_MS) : 1100,
  // how long an account that was made for someone waits for them to take it up
  inviteDays: 90,
  // and how many times, at most, someone who has not taken theirs up is written to about it
  mostTellings: 2,
  // The group chats elsewhere that the main admin sends to from here. signal-cli is the program that
  // speaks to Signal; the WhatsApp client is a package, named here so that a test can put its own in its place.
  signalCli: process.env.SIGNAL_CLI || "signal-cli",
  whatsappClient: process.env.WHATSAPP_CLIENT || "baileys",
  // how large a file sent to those chats can be
  maxSendBytes: 50 * 1024 * 1024,
  // how many files go with one thing sent, and how many things sent are remembered
  maxSendFiles: 10,
  sendsKept: 50,
  maxSendLength: 4000,
  latex: process.env.LATEX || "",
  dvisvgm: process.env.DVISVGM || "",

  sessionDays: 60,
  postsPerPage: 20,
  maxBodyBytes: 1024 * 1024,
  maxNoteLength: 5000,
  maxQuoteLength: 600,
  maxUploadBytes: 10 * 1024 * 1024,
  // how large a PDF sent up to stand in place of a work's link can be
  maxPaperBytes: 50 * 1024 * 1024,
  maxDiagramLength: 20_000,
  // how many diagrams one text may have drawn, and how long LaTeX is given for each
  maxDiagrams: 12,
  diagramSeconds: 20,
  maxMessageLength: 4000,
  // how many messages a conversation shows at first; the ones before are a link away
  messagesShown: 60,
  minPasswordLength: 10,
  // how much can be typed into a search
  maxSearchLength: 100,
};
