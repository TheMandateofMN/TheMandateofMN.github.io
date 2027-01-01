# Gesserit

Two things live in this repository and are published from it:

| Part | Files | Where it runs |
|---|---|---|
| **Landing page** | `index.html`, `styles.css`, `assets/` | GitHub Pages, at [www.gesserit.org](https://www.gesserit.org). Published by `git push`. |
| **Members' forum** | `server/` | A Node server at `forum.gesserit.org`: on [Fly.io](https://fly.io), published by `fly deploy`, or on a machine of your own. |

They share `assets/`: the typefaces (Cormorant Garamond for the landing page, EB Garamond for the forum) and the colour palette. The forum serves those files straight out of that folder, so **the forum needs the whole repository beside it, not only `server/`**.

## Run it on your own machine

You need [Node](https://nodejs.org) 24 or later (`brew install node`). There is nothing to build.

```sh
cd server
npm install     # once
npm start
```

The forum is then at <http://127.0.0.1:8787>. Stop it with Ctrl+C.

The first time, make yourself an admin. The password is printed once:

```sh
npm run add-user -- --admin keeper "Your Name"
```

Whoever is added after that without `--admin` is a **sister**, of the middle shell, who reads only what has been released to her; with `--core` they are a member of the hidden core, which is the forum as the rest of this page describes it. See [The layers](#the-layers-hidden-core-middle-shell-outer-site). Members are added with the same command, from the [admin portal](#the-admin-portal), which does that and more from one place, or by inviting them: the [Member Log](#member-log), a tab of the forum that admins have, lists who is a member and who has been invited. There an admin gives each a role, changes a name or a screen name, makes someone a sub-admin and chooses what they may do, gives a new password, and removes or restores someone.

| Command (in `server/`) | What it does |
|---|---|
| `npm start` | Runs the forum. |
| `npm run dev` | Runs it and restarts whenever a file changes. |
| `npm test` | Runs the tests, against a scratch database. |
| `npm run add-user -- --admin <screen name> "<Full Name>"` | Adds an admin. Without `--admin`, a sister, of the middle shell; with `--core` instead, a member of the hidden core. |
| `npm run add-user -- --reset <screen name>` | Gives someone a new password. |
| `npm run add-user -- --rename <screen name> "<New Name>"` | Changes the name someone is shown by. They sign in as before. |
| `npm run add-user -- --main <screen name>` | Names the main admin, whose writing is the canon. |
| `npm run add-user -- --mentat <screen name>` | Names the Mentat, by whose leave alone a piece is released to the next layer. There is one; whoever was is so no longer. |
| `npm run outer` | Shows what would be sent to the landing page, and sends nothing. See [From the forum to the landing page](#from-the-forum-to-the-landing-page). |
| `node bin/stream-import.mjs <file>` | Says what of a chat kept elsewhere would be brought into Stream, and keeps nothing; with `--write` it keeps it. See [Stream](#stream-one-box-for-both-chats). |
| `node bin/piece-import.mjs <piece.md>` | Says what piece a Markdown file and the pictures beside it would make, and keeps nothing; with `--write` it keeps it, and with `--reword` it gives a published piece a new wording and keeps the old as a version. See [A piece from a file](#a-piece-from-a-file). |

To look at the landing page, open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000     # then http://127.0.0.1:8000
```

The landing page opens on one page that needs no scrolling: the halo (`assets/ring.webp`, a picture drawn in wash with nothing behind it, so that the page is its paper) and, in it, the name of what is presented, "Losing the Plot", in italic, and nothing else (`.wordmark__says`, inside the `<h1>`, which is changed by hand; as large as the halo lets it be said in one line). The halo is `--halo` wide, in `styles.css`. (The word that stood there large is put away, not taken out: `styles.css` still sets `.initial`, `.wordmark__rest` and `.wordmark__under`, and the script still letters them where the page has them. The word is said now before section I, over what it was the title of: below.) Under it, on the same paper, is what is presented, **Losing the Plot**; then a dialogue; then the word, "Gesserit", over "Prelude to a Philosophy of the Future", with the figure standing whole behind them; then the manifesto, whose text is all in `index.html` too. **All of that before section I is by day** (`stop.day` in the script): the dialogue and the word are said on the stage as they always were, with the same animation, but in the page's ink on its paper (`.layer--opening`, `.layer--leading`), and **the night falls at section I**. The figure is put in the sky by the script (`.sky__figure`: her lines are `assets/figure-lines.webp`, drawn in `--figure`, and the touches of colour on her `assets/figure-hues.webp`) and shown while the word is said (`html.is-leading`). The word is the first line of the interlude before section I, which is in the draft: `styles.css` sets an interlude's first line so where the interlude is the first thing in the manifesto. The first page and Losing the Plot are read **by day, as one page, scrolled as any page is**; from the dialogue on, where `assets/manifesto.js` runs, the rest is read a scroll at a time, and from section I on by night: black (`--night`, `#0b0a08`) with a faint warm light behind the text (`--night-light`: the gold at six parts in a hundred where the text is centred, gone to the night by seven tenths of the way out), what is read in gold (`--night-gold`, `#d4a23c`) and the margin notes in copper (`--night-float`, `#c08a58`). The heading of the section being read, over what is read, begins out to the left of it by a little over an inch where the window has the room (`.stage__head`). What is read is centred a little above the middle of the window, at about 46% of its height from the top (`CENTRE` in the script; a scroll with more to say than leaves that room has the room there is). **Within a section everything fades. Between one section and the next the page is lettered**, as the cover's own word is when it is left and come back to: what is left is taken apart letter by letter, and what the next section says first is put together so. (Of the page that is scrolled freely, what is in the window is taken apart so when it is left for another section; come to, it fades in. **What a reader asks for by name**, in the contents at the right-hand edge, with Home or End, or by its address, **is there at once**: what was there goes in 0.38s, carried a very little (16 pixels, `GLIDE`) the way the page would have scrolled, up for a place further on and down for one before, and what is asked for comes in about half a second from the other side; a reader who has asked for stillness has the fade alone.) **A scroll left by a step**, of the wheel or a key, **stays where it was read while it fades**, even in the middle of what it was saying: only a finger's scrolling carries it. How long things take is set in one place, at the top of `styles.css`, and the script reads it from there: a fade in and a fade out are 1.8s each (`--fade-in`, `--fade-out`), a thing stays 3.5s (`--stay`), or as long as it takes to read where that is longer (42ms a letter, `READ` in the script, so a paragraph is not gone before it is read), half a second passes between one thing going and the next coming (`--gap`: a reader left looking at an empty window takes the page to be waiting for them), a blink is 1.3s (`--blink`), and where lines pop up one at a time they are 0.7s apart (`--pop`); in section I's unit of two sides they are 1s apart and the second side takes 2.3s to fade in (`--pop-unit`, `--unit-fade`); the points about a line take 0.9s each to come, the next beginning 0.65s after the one before (`--point`, `--point-apart`). That pace is for what the page says by itself. **A reader who scrolls on is not kept waiting**: what they leave goes in half a second (`STEP`) and what they have come to begins to come as soon as it has gone.

**Losing the Plot** is the first thing under the first page (`section.prelude`, `#losing-the-plot`, with the first page in `div.day`). It is one page of writing in the page's ink on its paper, with the script or without it, **set as the sheet it is copied from is**: in that sheet's face (EB Garamond, `assets/fonts/eb-garamond.css`; everything else on the page is in Cormorant Garamond), to its measure (`33.5em`, which breaks its lines where the sheet's break on a wide window), with the sheet's margin over the title, and with **as much of the sheet left empty under the last line as is empty there** (the padding of `.prelude__text`, in parts of the measure: the sheet is 1.69 times as tall as its measure is wide; what the sheet has at its foot, the name of the school, is not here, being at the foot of the whole page). The title is in italic, in the middle; what it says is written from the left, each paragraph begun a little in. A paragraph written from the edge itself is `<p class="flush">`, one said from across the page (what he says next, and how the last sentence ends) is `<p class="across">`, at the right, and one with a line's room over it is `<p class="apart">`. Where the script runs, the first page and this are the first stop, as tall as they are and **scrolled freely**, by a wheel, a finger or the keys (the arrow keys go most of a window at a time). **The first page is left for it by a step**, as the page's foot is left for the dialogue: a turn of the wheel, a key, the arrow or a finger drawn up the glass scrolls the first page away, and the writing fades in where it lies (`html.is-presented`); a step back from its head comes to the first page again (`fore` in the script). **While a page is read where it lies the browser is not asked to hold the scrolling at stops** (`html.is-free`: a phone's browser may otherwise not let a page taller than the window be read); the script brings the scrolling to rest itself, at the page's foot or at the next stop, when it is left between them (`repose`). The paper's warmth toward the foot of the window is the first page's, is plain while the writing is read, and comes again at its foot, where the arrow is again. **Going on from its foot, the page scrolls to the dialogue**, which is by day too; going back up from the dialogue comes to its foot again. The contents have a dark mark for it, and the address says `#losing-the-plot` while it is read. **It is outside the `draft:` marks**, so the forum's draft of the page does not hold it: it is changed in `index.html`, by hand.

Under it, and the first scroll of the night, is the **dialogue** (`.opening` in `index.html`, `#opening`), alone in the window: a quotation (`<blockquote class="epigraph">`, the last man, with no name under it: a `<footer>` in it would say whose it is). A line that answers it (`<p class="retort">`) may be written after it and is then said last, in the middle, the largest thing there; none is now. It is said on that one scroll with nobody scrolling: the quotation's first paragraph alone, in the middle; then each thing that is said with who says it, as a **stack** (a paragraph that opens with `‘` begins one, and what is said runs to the paragraph that closes with `’`): what is said at the left, who says it at the right, each line fading in under the one before it when that one has begun, the whole stack staying and going together, but the last, which stays. The words "blink" and "blinks" blink once, when their line is whole; no other word does. Going on while it is still being said (the wheel, a key, the arrow) goes to what it says next (where it has an answer, to the answer, so that it is not missed); left and come back to, the dialogue is said again from the first, as every scroll is. A reader who has asked for stillness, and the page without the script, have the whole dialogue together.

**Before section I** there is an interlude of one thing, the two lines "Prelude to a" and "Philosophy of the Future": what the manifesto is the text of. It is in the draft, as every interlude is; being the interlude before the first section, it is set as a title (`.layer--leading`, which the script says of it): alone in the window, in italic, at about the size of a section's name on its title, put together letter by letter after the dialogue. Each `.chapter` is a section, and there are three kinds. A **section** has a roman numeral (its place among the numbered sections, which `outer-page.mjs` writes; the address stays `#section-3`) and a name, and is read **a scroll at a time**. Its **title** is a scroll of its own before its first: the numeral, large, over the name (as it is written, in capitals and small letters, and smaller than the numeral), held until the reader scrolls on; after it the numeral and the name are a small heading over each scroll. (Where a section's first lines begin with its name, as "Hestia!" does, that line is the title and stands over the rest of them, all there from the start, and there is no scroll before it.) An **interlude** (`chapter--interlude`, its head an `<hr class="chapter__head" />`) stands between sections with no numeral and no heading, on a darker ground and in a cooler ink, and the numbering passes over it; between two sections it is read a scroll at a time too. An **essay** (`chapter--essay`) keeps its numeral and its name but is read as a page is: it opens on its title as every section does (the numeral over the name, alone, with a window's height of the page to itself, put together letter by letter when it is scrolled to), and its numbered heading is over what it says after that. **Essays, with any interlude that stands next to one, are together one page**, scrolled as any page is, with no stops in it: writing at the left of a column in the middle (an essay's long paragraph to a wider measure, opening on a large capital), each paragraph fading in as it is scrolled to. In that page what stands between two separations is one part: a line alone has a window's height to itself; several things are said in one place, one at a time, from when they are scrolled to (each fades in, stays and fades out, and the last stays), and begin again when they are come back to. Such a part and the short paragraphs next to it are a **run**: one close under another, in one window's height together, coming in the order they are written, each when the one before it has been said (a reader who scrolls on past one is not kept waiting for it). An interlude that begins on a line said over and over (`step--refrain`) is the **closing screen**. The line is a **wheel**, as it was when it was first made to move: a window in the middle, at the size of a title, with one saying in it; every 2.3s (`NOTCH_TIME` in the script) the wheel turns a notch, which takes 1.5s, bringing the next saying up into the window while the one before rolls away over the top, dimmer; and it stops on the last, which is then alone there. What is written after that line, where anything is (nothing is now), is said when the line has gone, in capitals let out, on one line where the window is wide enough, and stays. Going on while the wheel is turning stops it on its last saying, and going on again goes on from there. Coming to the closing screen, what was in the window is taken apart letter by letter, as between any two sections, and the wheel fades in. What is written there after a separation is the **page's foot**, the last scroll, which is **by day again**: the night lifts to the first page's paper and it is in the page's ink (`.layer--foot`, which the script says of it), so that the wheel and what it comes to are the last of the black and gold. It says the name, what it is ("School for Performing Arts") under it, and under that, apart, in the middle, what it leaves the reader with ("Beautiful ideas always win"). (For a reader who has asked for stillness, and on the page without the script, there is no wheel: the line's sayings are one under another, each fainter than the one before, all ending at one edge so that the word they share stands one under another.) In what is read as a page the arrow keys, which everywhere else go a scroll on, move the page by most of a window, as the arrow at the foot of the window does.

A **separation** (`<hr class="step step--break" />`, on a line of its own between two steps) ends one scroll and begins the next, so what stands between two separations is one scroll: it takes a window's height of scrolling to come to, and stays until the reader scrolls on. Coming to a scroll, what was there goes quickly and the scroll begins to fade in at once (quicker still for a reader passing through several). A scroll that says one thing is a **beat**. One that says several **says them one at a time**, with nobody scrolling: each fades in, stays (the longer for having more to read) and fades out, the gap passes, and the next fades in; the last stays until the reader scrolls on, which is what the copy calls a held beat. **When what a scroll comes to rest on is whole, a small arrow pops up at the foot of the window**, and is gone when the reader scrolls; while things are still taking their turns there is none, which is how a reader knows whether to wait or to scroll. (It comes with the held beat itself, and does not wait for a margin note or for the points about a line, which go on coming.) The lines a scroll comes to rest on have a glow about them (`--held-glow`, two layers of the gold). (On the page that is scrolled freely the arrow is there whenever nothing in the window is still taking its turn.) Going on while a scroll still has something to say (the wheel, a key, the arrow) shows what it says next, at once; but going on while a thing is still fading in shows that thing whole, and going on again goes on from it, so that nothing is passed over by a reader who took the page to be waiting for them. A finger on glass goes to the next scroll, as it always does. **A scroll left and come back to is said again from its first thing**, from whichever side it is come to. Within one thing, what is written in several groups (the groups of a lines block, the paragraphs of a passage) comes a group at a time, each under the one before it, and all of them stay; the lines of one group come together. So a blank line inside a block is "then this appears beneath, and both stay", and a new block is "this fades out, and then that fades in".

A paragraph is set at the size of the text, in the middle; one that runs to more than two lines of the window is written from the left, in its column (a quotation stays in the middle); a passage of several paragraphs is written at the left, every paragraph from the same edge and to the same measure. What is said a line at a time (`step--lines`) is large and bright, the last of its lines in gold where it has more than one; where it is one word to a line it is a **column**, larger, a little in from the left and a little above where a line would stand, and what is in `<em>` there is bold as well as italic. One whose first line is a term alone (`<dfn>acceleration</dfn>`) has the term as a small **label** over it, at the left; there are no boxes, and nothing is underlined. What stands under a term **pops up a line at a time**, the term first; a column of single words under one ("where did everyone go … ?") is adrift, each word a little off the one before it and swaying slowly. Lines with more than one such term in them (`madness` over the noise, `degradation` over "the Life, it's dying…") are one **unit**: a side to each term, side by side, the first popping up a line at a time and the next fading in whole beside it, about level with its middle (one under the other on a narrow window). A line of signs with no letter keeps changing, and a line said again straight under itself (`nonsense!`) swells and trembles like a bubble, the last saying of it bursting. Every scroll of a section is set a little smaller where the window has not the room for it, so that it is read without moving it. A **margin note** (`<aside class="step step--note">`, with `step--full` to be at the size of the text) is a note to what is written before it on its scroll: it fades in once that is whole and the gap has passed, in the right margin where the window has one (1240px and wider) and under it otherwise, and stays for as long as that does. A note whose lines each begin with a point (`•`) is not for the margin: its lines are the **points** of what it follows, small and in gold, set about that line (above it at the left, above it at the right, below it at the left, below it at the right, and under it in the middle), each fading in quickly after the one before (all five are there in about four seconds); when all are there they stay, then go together, and the line itself stays. Where things cannot take turns they are all there at once, one under another: for a reader who has asked for stillness, and on a scroll that holds something back under a fold. A **fold** (`<hr class="step step--fold" />`) holds back what follows it on its scroll until the reader presses for it: a small arrow under what is shown, that line itself, or Enter. Scrolling does not open it, and once opened it stays open. In what a fold opens, a phrase picked out (`<strong>`) is lit in teal green (`--night-sage`: the one colour lit beside the gold, which everything else by night is in, brighter or dimmer); a paragraph a passage turns on (`turn`) is larger and in the brightest the night has; a term where it is defined is in gold; a quotation is in italic and cool; the dictionary's terms are small gold capitals, each over what it means; and a paragraph of plain words too long to be a statement (260 letters and more) is shown a sentence at a time, though it is still one paragraph in `index.html`. Nothing but the text stands on a scroll: no large numeral behind it and no seal beside its heading.

So the page is as long as its scrolls are many: to have fewer or more, move a separation, take one out or write one in, there or in the forum's draft. Without the script everything is simply said, in the order written. Each `.step` in a section is one thing said, set according to what it is: a paragraph or a passage of several (a paragraph marked `turn` is set apart from the rest), what is said a line at a time (`step--lines`, each `<span>` in it a line of its own), a quotation (`step--quote`), one of the three tenets with roman numerals, terms and what they mean as the entries of a dictionary (`step--lexicon`), a paragraph with what it quotes set apart under it (`step--cited`), or a line said over and over (`step--refrain`). A section's page is text and nothing else: the ring is on the first page only, and the signs that once stood over some steps are put away (nothing in `index.html` is a `.sign` now; their face, `assets/fonts/signs.css` with `assets/fonts/Signs.txt`, and their rules in `styles.css` are kept, so one can be set over a step again by linking that stylesheet and writing the sign as the first thing in its step). Change the text there, or in the forum's draft of it, which is written back between the `draft:` marks in `index.html` ([Drafting the landing page in the forum](#drafting-the-landing-page-in-the-forum)). `assets/manifesto.js` reads it from the page and shows it a scroll at a time over the cover, with the contents down the right-hand edge: the G, a numeral to each section that is read a scroll at a time, a lozenge with no numeral to what is presented under the first page, a small tick to the dialogue, to each later scroll of a section and to each scroll of an interlude that is read so, and one unlabelled dark mark for the page that is scrolled freely (an essay has none of its own). The address follows what is read (`#losing-the-plot`, `#opening`, `#section-3`; in that page, the essay that is at the middle of the window). A scroll longer than the window, which is to say one that is open on a long text, is read by scrolling on: its page moves up under its heading until its foot, and the next scroll after that turns to the next; the arrow at the foot of the window leafs down it in the same way. Where that script does not run, the same page is read by scrolling, with a short rule where each separation is.

### Where the forum keeps things

Everything members write, their password hashes, their pictures (`media/`) and the PDFs sent up for works of the Foundations (`papers/`) are in `server/data/`. Git ignores that folder; it never leaves the machine the forum runs on. The database brings itself up to date when the forum starts after an update.

**An update never erases what the forum holds.** A step that brings the database up to date only adds to it or rewords it, a part of the forum that is retired is put away behind a setting with everything that was in it kept, and nothing is tried out on the real data: `npm test` and any experiment use a scratch folder (`DATA_DIR`). That is a standing rule for whoever changes this repository, a person or an agent: `AGENTS.md` states it and `.cursor/rules/preserve-site-data.mdc` sets it out in full. `server/test/migrate.test.mjs` holds the latest step to it.

Three folders beside the database belong to [Stream](#stream-one-box-for-both-chats): `signal/` and `whatsapp/` hold the keys that make the forum a device of the main admin's accounts there, and `outbox/` holds files on their way to the chats, deleted once they have gone. Treat the two key folders as you would the telephone they were linked from.

### Settings

None are needed on your own machine. On Fly.io they are already set, in `fly.toml`. On a server of your own they go in `server/.env`, which git also ignores; copy `server/.env.example` and take the `#` off what you want.

| Setting | Default | What it is |
|---|---|---|
| `PUBLIC_URL` | none | Where members reach the forum, e.g. `https://gesserit-forum.fly.dev`. The links the forum hands out (an invitation's) are made with it, so it must be an address that answers. Set it on the server; leave it out locally. |
| `TRUST_PROXY` | off | How the forum learns a visitor's address behind a proxy, for the limit on wrong passwords. `1` behind Caddy or nginx; `Fly-Client-IP` on Fly.io. |
| `PORT`, `HOST` | `8787`, `127.0.0.1` | Where it listens. |
| `DATA_DIR` | `server/data` | Where the database, pictures and PDFs are kept. |
| `LANDING_URL` | `https://gesserit.org/` | Where "gesserit.org" at the foot of each page leads. |
| `LATEX`, `DVISVGM` | found on the PATH | The programs that draw diagrams. `off` leaves diagrams undrawn; without LaTeX installed that happens by itself. |
| `PUSH_CONTACT` | `LANDING_URL` | An address (`mailto:` or `https:`) that a notification service can write to about what the forum sends through it. |
| `PUSH_HOSTS` | none | Further notification services to send through, as host names separated by commas. Apple's, Google's, Mozilla's and Microsoft's are already allowed, and nothing is sent anywhere else. |
| `PUSH_DELAY_MS` | `5000` | How long the forum waits before notifying of a message, so that whoever is reading the conversation is not told of it. |
| `NUMBERS_KEY` | none | The secret that telephone numbers and email addresses are sealed with in the database: any 32 characters or more. Without it neither can be kept. See the [Member Log](#member-log). |
| `TEXTS` | off | `on` brings back the texts the forum sends from a number of its own: the Texts page, texting someone their link, and the text about a piece. They are put away, not removed. While it is off an admin sends each link by hand, and the three settings below do nothing. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | none | The [Twilio](https://www.twilio.com) account that texts are sent through. Without them numbers can be kept and nothing can be sent. |
| `TWILIO_FROM` | none | What texts are sent from: a number of that account's, as `+14155550100`, or one of its messaging services, as `MG…`. |
| `TEXT_GAP_MS` | `1100` | How long the forum leaves between one text and the next when it sends many, in thousandths of a second. |
| `SIGNAL_CLI` | found on the PATH | The `signal-cli` program, if it is somewhere unusual. See [Stream](#stream-one-box-for-both-chats). |
| `PACE` | on | `off` stops the forum refusing a member who asks for pages faster than anyone reads. |
| `MESSAGES` | off | `on` brings back the conversations between members. They are put away, not removed: what was said is kept. |
| `PROJECTS` | off | `on` brings back the projects, put away in the same way. |
| `NOTIFICATIONS` | off | `on` brings back the notifications sent to members' devices. While it is off no device is taken on and none is told anything. |
| `VERSIONS` | off | `on` brings back the pages a piece's earlier wordings are read, compared and put back from. The wordings are kept either way. |
| `OUTER_REPO`, `OUTER_BRANCH`, `OUTER_PATH`, `OUTER_TOKEN` | none, `main`, `missionaria`, none | Where pieces marked Missionaria are to be sent on the landing page's repository. Groundwork only: nothing is sent, whatever is set. See [From the forum to the landing page](#from-the-forum-to-the-landing-page). |
| `OUTER_DESIGN` | `members` | Who has **Outer Site**, the page the landing page's text is drafted on. `members`: every member reads it, comments and suggests, and those who edit change it. `keepers`: only those who write for the corpus or edit it have it at all. `off` puts it away; the draft, its versions and what was said of it are kept either way. See [Drafting the landing page in the forum](#drafting-the-landing-page-in-the-forum). |
| `OUTER_PAGE` | `index.html` beside `server/`, or `LANDING_URL` where there is none | Where **Bring in the landing page** reads the landing page from: a file, or an address. On Fly.io the forum has no copy of `index.html`, so it reads the published page. |
| `MARGINS` | off | `on` brings back the margins of what is written here: the notes members made in them, the replies to those, and the commentaries that answer a piece. What was written in them is kept either way. |
| `LEDGER_NOTES` | off | `on` brings back the **Note** column of the Foundations table in Editorial: a few words typed beside each foundation. It is put away because what is said of a foundation is now said in its comments. What was noted is kept either way. |
| `HOUSE` | on | `off` puts away **House Management**, the admins' calendar, bulletin board, task log and map of the house. What was kept in it stays in the database either way. |
| `CANON` | off | `on` brings back the page of the canon (`/canon`, everything the main admin has published) and the **Canon** tag that leads to it. With it off the address leads to the corpus. What is canon is marked in the database either way. |
| `HOUSE_TZ` | `America/Los_Angeles` | The time zone the house is in, by name (`Europe/London`), which says what day "today" is on its calendar. |
| `DROPCAPS` | off | `on` brings back the large capital a piece's first paragraph opened on. |
| `CONTENTS` | on | `off` takes away the contents that a piece with sections has down the right-hand edge of its page. |
| `BOOKS` | `mark` | How a whole book is drawn among the Foundations: `mark` sets a small open book over its title; `territory` draws it as it once was, a soft-bordered region about the title. |
| `EDITOR_TOOLS` | off | `on` brings back the row over the page a piece is written on that puts something into it (Link, Article, Picture, Formula, Diagram) and the list of ways the editor can show the page. What is in a piece already is kept and shown either way. |

### The layers: hidden core, middle shell, outer site

There are three layers, and nothing passes from one to the next by itself.

- **The hidden core** is the forum as the rest of this page describes it: every piece, published or not, the members, the house, the stream, the draft of the landing page. Everyone who was a member when the layers were made is of the core, and so is every admin. Those of the core who can sign in are the **inner circle**.
- **The middle shell** stands between the core and the outer site. Its members are the **sisters**. A sister has one room, **Apocrypha** (`/apocrypha`): the pieces of the Apocrypha that have been released to the middle shell, each as it was worded when it was released, and under each what the sisters have said of it, where she may say something too (and take back what she said). She has her **Preferences** (lighting, screen name, password) and the way out. That is all: to her no other page of the forum exists, the calendar and the rest of the house among them. Her pages have their own face: the mark over the middle, a star on the rules, the forum's sigil behind the text.
- **The outer site** is the landing page, which anyone reads.

**What a sister cannot reach.** Every page and every address of the forum is shut to a sister unless it is on a short list of those that are open to her (`SISTERS_MAY`, in `server/src/shells.mjs`): a page added to the forum later is the core's, and shut to her, until someone adds it to that list on purpose. What is shut answers as a page that is not there. She is sent a picture or a drawing only if a wording released to the middle shell has it. In what she reads, a link to a piece that is released leads to it in her room; a link to anything else of the core is plain words, the name of a piece that is not released is plain words too, and nobody is tagged. Who wrote a piece is not shown. A sister holds nothing a sub-admin holds, is not offered when the core tags someone, and is told of nothing.

**Releases.** A piece reaches the next layer only by being released to it, on the core's **Releases** tab:

1. *It must be fit to go.* To the middle shell: a piece written here, of the Apocrypha, published in the core. To the outer site: such a piece that also stands released to the middle shell and is marked Missionaria. (Nothing goes from the core to the outer site without going through the middle shell.)
2. *It is proposed*, by someone of the core who edits. The wording is fixed then: what is released is the title and text as they were when it was proposed, and a later change in the core is not read beyond it until that is proposed and released in its turn. What is proposed for the outer site is the wording that stands in the middle shell.
3. *It is let through*, in one of two ways, and no other: by **the Mentat's leave**, or by **the consent of everyone in the inner circle**. Each of the circle answers Consent or Object on the release's page (the tab carries the number of those waiting for your answer); whoever proposes consents by proposing. One objection, or one answer wanting, and it is not released by consent.

A release that is open is withdrawn by whoever proposed it, or refused by the Mentat. One that stands is taken back by the Mentat or by anyone of the inner circle, and a piece taken back from the middle shell is taken back from the outer site with it. A piece unpublished in the core, or moved out of the Apocrypha, is read nowhere beyond the core while that lasts. Every release is kept, with who proposed it, who answered what, and how it was decided, and each step is in the record admins read.

**The Mentat.** There is one, or none. It is not a role from the list of roles, which gives nobody anything: it is said on the page a member is edited on (Member Log, **Edit**), or from the server (`npm run add-user -- --mentat <screen name>`). While there is a Mentat the place is theirs to hand on or lay down, and nobody takes it from them in the forum, the main admin included; when there is none, the main admin names one. The Mentat is one of the core. Nobody is the Mentat until someone is named: the code names no one.

**Who is of which layer** is an admin's to say, on the same page: **Bring into core** for a sister, **Make sister** for one of the core (who then holds nothing a sub-admin held, and is not the Mentat). An admin is always of the core. Whoever is invited comes in as a sister unless the invitation says **Hidden core** under **Layer**.

What is *not* behind a release: the draft of the landing page's own text (Outer Site), which is written into `index.html` by hand from the owner's machine (below), and what the main admin sends from Stream to their own group chats.

### Who does what

The tabs across the top are **Editorial**, **Corpus**, **Member Log**, **House Management**, **Stream**, **Outer Site** and **Releases**, and after them, as a wheel beside the way out, **Preferences**. A member of the core has the Corpus, Stream, Outer Site, Releases and Preferences; the rest are for those who keep the forum, each as said below. (A sister has none of them: see [The layers](#the-layers-hidden-core-middle-shell-outer-site).) The mark at the left of them is the illuminated G, which leads home. (The landing page and the page one signs in at keep the plain capital.)

- **Editorial** is the tab the corpus is kept from, and only those who write for it or edit it have it: admins, and sub-admins given *Write* or *Edit what is written*. It lists every piece in three tables: **Claims**, which is one row (the piece that is pinned); the **Apocrypha** (what is written here); and the **Foundations** (the works it descends from). Each row is the piece's title, a **Published** box, a **Missionaria** box, and the way to edit it; the Claims and the Apocrypha have a **Status** besides. A foundation has after its title the last name of its first author (the first alone, for now, however many it has) and its type; one with no author or no type says so softly there (*No author*, *No type*), and is on the corpus all the same. A piece with no title yet is listed as *[Untitled]*. No date is shown for any piece, anywhere. Every row is the same height: a title too long for its line is cut short with an ellipsis, and pointing at it shows the whole. On a wide window the tables are drawn in a little, so that a row begins further from the left and is shorter to read across.
- **Category and Move to Foundations.** A piece written here is of the Apocrypha. Each row of the Apocrypha has **Move to Foundations**, for those who edit, and it is one way: the piece becomes a Foundation, at the end of that table, with its author, type, notes, links and PDF blank, to be said from **Edit**. Foundations hold a PDF or a link and no text, so the move leaves the piece's text and its superscript behind, and where it has either it is asked about first (and only then). Nothing is erased by it: the text is kept in the database (`posts.text_before`), with when the piece was moved, and so is the superscript; neither is shown anywhere, and every wording the piece had is still among its versions. The Claims piece and a commentary are not moved. **Category**, beside the title on the form a piece is written with (it was called Layer), says Foundation or Apocrypha: choosing Foundation on an existing piece saves what was typed and then asks about the move in the same way; on **New Piece**, before anything is saved, it goes straight to **Add a Foundation** with the title that was typed. Changing the category never clears anything else that is kept. (A piece that had joined the Foundations as it was, before there was any moving, is still drawn among them as a piece, and can still be said to be of the Apocrypha again.)
- **A piece's status** is one of Not Started, In Progress, Drafted, Needs Review and Completed, chosen in its row. It says how far along the piece is and nothing else. (A piece that needs review is kept as drafted, with a mark beside it that it waits to be read.) Choosing **Needs Review** brings up a small box beside it for the name of whoever is to review it: it is typed, kept with the piece and shown there while it waits, and leads nowhere. The dropdown is as wide as the status it shows, with its caret close after the word. The Foundations have no such column: the **Note** they had in that place is put away (`LEDGER_NOTES=on` brings it back, with what was noted), and what is said of a foundation is said in its comments. How far along a piece there was said to be is kept.
- **Marking a title.** Pointing at a row brings up three small marks after its title, for those who edit. The first two are **Strike through**, for something that may be cut or is put off for now, and **Highlight**; the third is the chatbox (next). Each is pressed again to take it off, and a title can have both. It is said in Editorial and nowhere else, and changes nothing of the piece.
- **The chatbox.** The third and last mark after every title, in all three tables, is a small chatbox. It carries a number when something has been said of the piece that is not yet resolved, and pressing it opens a card (about 300px wide) with the thread: the comments one under another in the order they were made, each with the first name of whoever made it and no date. Under them is one line to write in, which grows when it is come to and shows the word **Comment** only then (Enter sends, Shift Enter makes a new line). The check at the top right of the card **resolves** the thread; pointing at a comment shows three dots, under which are **Edit** (for whoever made it) and **Delete** (for them or an admin). A resolved thread is one row at the top of the card, the first name of whoever began it and the beginning of what they said; pressing the row opens the whole thread again, with **Reopen**. Nothing is lost by any of it: a resolved thread is kept, a deleted comment is hidden and kept, and what a comment said before it was edited is kept with it (`post_comments.said_before`). These are the piece's **Comments** (below), made from here: a foundation, which has no page they are read on, has them here alone.
- **Published** is the box beside it. Ticked, the piece is on the corpus and members can read it; unticked, it is taken back. Publishing a piece from the form it is written on ticks the box and marks it Completed.
- **Missionaria** marks a piece as meant for those outside. It is said here, in the list, by those who edit. Ticking it sends nothing and tells nobody: it only marks the piece as one that may be proposed for the outer site, once it stands released to the middle shell ([Releases](#the-layers-hidden-core-middle-shell-outer-site)). The push to the landing page ([below](#from-the-forum-to-the-landing-page)) is not built yet.
- **Claims.** One piece is pinned, and it is the **Claims**: it has a table of its own at the top of Editorial, one row under the heading Claims, with a pin where the other rows have a handle (it is not dragged, and there is no Unpin) and everything else a row of the Apocrypha has: status, the three marks, Published, Missionaria and Edit. Its form and its page are as any piece's are, with no box of claims: **the claims are the bullets in its text**, and are edited there (or in place on the corpus, in Editor Mode). It is also the piece the corpus is drawn around. (What was kept in the Claims box the piece once had is still in the database, `posts.annotation`; while the text has no bullets of its own the corpus shows those instead, and Editor Mode offers to save them into the text.) With none pinned there is no Claims table, the corpus is drawn around the earliest piece of the canon, and that one row has **Pin**. A work made elsewhere cannot be pinned.
- **Order.** Nothing is sorted by status: those who edit drag the rows of each table into the order they want, by the handle at the start of a row or, with a mouse, by the row itself (or move a row with the arrow keys), and a new piece, or a new work of the Foundations, comes in at the foot of its table.
- **Only those who keep the corpus add to it**: **New Piece** and **Add Foundation**, each at the right of the line its own table is headed by on Editorial (and, for the admins, in its own section of the Corpus in Editor Mode), are theirs alone, and they publish what they add themselves. There is nothing to review, and a member sends nothing in. Everyone else comes to the **Corpus** first, and reads.
- **A piece's page** is set as the documents the pieces were first written in are: the same cream (`#efe3cc`), the same line length and spacing, a blank line between paragraphs. Its title stands at the head of the text, in bold at the size of the text; where the text itself opens with the title, the title is not shown a second time. A link is in red, and the numbers of a numbered list are in the colour of the text.
- **A picture** in a piece is sized as it is in a document: point at it in the editor, or press it once, and drag one of the handles at its corners; pressing a handle twice lets it go back to the width of the column. A picture that has been pressed can be dragged to the left or the right of the column, or back to the middle, and the three buttons in the bar (left, centre, right) do the same; they place pictures only. Pressing the picture twice asks for its **Caption (optional)**, with **Delete** under it. The size and the side are kept with the picture's address in the text (`#w=40` is 40% of the column, `#left` and `#right` a side, `#w=40,left` both). The bar also has the buttons that make a link, open the comments and add a picture.
- **A piece's contents**: a piece whose text has two headings or more has its contents down the right-hand edge of its page, made as the landing page's are for the manifesto: a line with a lozenge and a numeral where each section begins (the largest headings in the piece; a smaller heading under one is a longer tick), a tick for each paragraph, and as much of the line lit as has been read, with the section being read in the colour links have. Pointing at the contents shows each section's name beside its numeral, and pressing any mark goes there. The address names the section being read (`#section-2`), so a section can be sent to someone and the piece opens at it. Reading is left as it is: the wheel and the keys scroll the page as they do anywhere, and the contents only follow. In a window too short for all of it the paragraphs' ticks are left out first; on a telephone it is the line and its marks alone, in the margin. It is made on the page by `server/public/contents.js` from the headings as they stand, so nothing is asked of whoever writes the piece and nothing is kept for it; a piece without sections has none. A work of the Foundations that keeps its text here has its contents in the same way. Coming down into a section, what it begins with (its heading and the two things after it) rises a little into place as each comes into the window; coming back up into a section, the last two things it ends with come down into place. That is so each time, whichever way the reader goes, and however often: a thing is held back only while it is wholly out of the window on the side it will be come to from, and anything in sight when the reader stops is shown at once. Not where the reader's machine asks for reduced motion.
- **A text's own title**: a heading at the head of a text that ends in `{.title}`, as in `# Of Gardens {.title}`, is set as its title: large, at the middle of the column, over a short rule with a lozenge on it. The page's own small title is then not shown (it is kept for a page that is read aloud), and the contents do not count the title as a section. It can ask for a drop capital as well, `{.title .dropcap}`, and the text then opens on one, a picture under the title or not. It is for a work of the Foundations that keeps its text here, and does the same on a piece.
- **A picture made of squares**: a picture kept here whose address ends in `#grid=8x7` (so many squares across, so many down; from two to twenty-four either way, after `w=` and the side where those are said: `#w=60,left,grid=8x7`) is laid over with its own squares on the page, which go on being rearranged: two or three changes at a time, far from one another, two squares changing places or one turning a quarter round, slowly. It is for a painting that was cut up and pieced together again. The picture sent up is not changed and nothing is kept: every visit begins from it as it is. It rests while it is out of the window, and where the reader's machine asks for reduced motion, or in print, the picture is simply shown. `server/public/mosaic.js` does it; the editor keeps the mark when a picture is sized or put to a side, and `bin/piece-import.mjs` takes it after a file's name.
- **A map that folds**: a picture kept here whose address ends in `#fold=dymaxion` (after `w=` and the side where those are said) is taken to be the world on Buckminster Fuller's icosahedron laid flat, drawn to the net `server/public/fold.js` keeps: twenty-two pieces, being the solid's twenty faces with two of them cut in two where no land is. The pieces are drawn over the picture (on one canvas, the furthest first, each showing its own part of the picture and darker the less it is turned to the light; they are not set out as elements cut to shape and turned in space, which browsers do not agree about). When the picture is come to they gather from a little apart into the map; then, slowly and for as long as it is looked at, the map folds up along its edges into the solid, which turns once about and opens out flat again, and after a rest the pieces draw apart and are pieced together again. The picture sent up is not changed and nothing is kept. It rests while it is out of the window, and where the reader's machine asks for reduced motion, or in print, the picture is simply shown. The script folds only a net it knows, by name (`render.mjs` keeps the names too): a picture drawn to any other layout would be folded wrongly, so the picture and the net are made together, by the generator kept with the piece the picture heads (outside this repository, with the other pieces' sources).
- **Space that folds**: a picture kept here whose address ends in `#fold=space` has a sheet of space drawn over it by the same `server/public/fold.js`, and not cut from it: some hundred and seventy points joined by lines, lying flat and seen from a little above, in graphite. A way is traced in gold along the lines from one point to another far from it, the long way; the far half of the sheet is then turned up and over the near one, about a line midway between the two, until the one point hangs over the other with almost nothing between; what was to travel (a red dot) crosses there; and the sheet is laid flat again with the traveller at the far end of the way it did not go. Then again, from where it stands to another far point, for as long as it is looked at. The picture under it should be a still of the same (it is what is shown where stillness is asked for, in print, and until the page's script has run), and its own words say what is seen, for whoever has the page read aloud. Nothing is fetched and nothing kept.
- **A section without a heading**: a heading that ends in `{.unseen}`, as in `# The Sharer {.unseen}`, is not shown on the page. It is still a heading: the contents list it and lead to where it stands, and a page that is read aloud says it. That is how a piece written as one run of paragraphs is given sections without a word being added to what is read. It can be said together with a drop capital, `{.unseen .dropcap}`, and is left out of excerpts.
- **A section's drop capital**: a heading that ends in `{.dropcap}`, as in `## Of Gardens {.dropcap}`, has the paragraph its section begins with open on a large ornamented capital, four lines deep: an old German initial from Yinit (Yannis Haralambous, public domain; `assets/fonts/Yinit.woff2`), which has the whole alphabet. A picture or a diagram may stand between the heading and that paragraph. The words in braces are shown nowhere but on the page a piece is edited on, where they are typed and taken away as any others are; a section whose first paragraph does not begin with a capital letter opens as any other does. This is asked heading by heading and has nothing to do with `DROPCAPS`, which is the capital a whole piece opened on.
- **A link** is made as it is in a document: select the words and press the chain in the bar over the text (or Ctrl/⌘ K), type or paste the address, and **Apply**. With nothing selected, the box also asks for the words. Putting the caret in a link shows its address, with **Copy**, **Edit** and **Remove**.
- **Comments** are what those who edit say to one another about a piece, on the page it is edited on, and are internal only: the speech bubble in the bar (or Ctrl/⌘ Alt M) opens them at the side of the page, with the words that were selected attached to the comment. Each says who made it by their first name. A comment can be resolved, reopened, edited from Editorial by whoever made it, and deleted (by whoever made it, or an admin; a deleted comment is hidden and kept). They are for admins and for sub-admins given *Edit what is written*; no member reads them, and nothing of them is on the piece's own page. **Edit** and **Find in Corpus** stand at the right of its title, and **Return to Editorial**, for those who have that tab, at the foot on the right. A piece opens on no capital larger than the rest (`DROPCAPS=on` brings that back). A piece shorter than the window stands in the middle of it, level with the vines beside it. **Find in Corpus** leads to the piece's place on the corpus: its row in the list of the Apocrypha, which is lit, or for a foundation its title on the drawing with its panel open, ringed for a moment so that it is seen; for the Claims piece, the claims at the head of the page. The vines in the margins end where the text does.
- **The corpus** is one scrolling page titled **Corpus**, with the same head on every view of it, and three sections one under the other, each named in the same style and all starting at the same left edge: that of one column down the middle of the page, no wider than the claims are read at, so that on a wide window nothing begins hard against the left. **Claims** first: the bullets of the Claims piece's text as a plain list (no links, notes or carets), and **Read the full text** under it, which leads to that piece. Then **Foundations**, drawn as a survey map in teal and turquoise: contour lines behind the titles, a book's title in capitals and over a whole book's a small open book drawn in line (nothing is drawn about a title and nothing filled; `BOOKS=territory` draws whole books as they once were, each a soft-bordered region), each title with its type under it and, only where the work has notes, the word **Notes** with a caret. A work with no type is drawn as its title alone. Choosing a title lights it and opens its panel at the foot of the drawing, on the right: its title, whose it is and what it is, its notes folded under **Notes**, and **Read piece**, which leads to its page. The map is zoomed by pinching, or by scrolling with Ctrl or ⌘ held, and moved by dragging; there are no zoom buttons. Last, the **Apocrypha**, which are not drawn but listed: one row to each piece that is published, in the order Editorial keeps, each its title and under it, in softer ink, the first sentence of its text, with (…) after it where the text goes on. Superscripts and unpublished pieces are never shown on the corpus as everyone reads it. There is no Show filter and no tagline. What surrounds one piece (`/corpus?around=`) is still drawn, with a thin line wherever one piece links to another. (The forum is still for members: someone who is not signed in is sent to the sign-in page and shown no menu.)
- **Editor Mode** is a switch at the top right of the Corpus that only the admins have (`/corpus?edit=1`); without it their Corpus is exactly what everyone reads, and nobody else is shown the switch or anything it brings. With it on: the **claims** are typed over in place, as the bullets they are in the Claims piece's text (a line beginning with a dash is a claim; two spaces before the dash puts it under the one above), and **Save claims** changes those lines of the text and no others; **Add Foundation** and **New Piece** stand at the right of their sections; works that are not published are drawn too, faintly; and each title can be dragged to where it belongs. A title stays where it was put, and one that has not been put anywhere is found a place about the centre. Clicking titles selects them, and so does holding Shift and dragging across several; dragging one of them, or the arrow keys, then moves them all. A selected title has a handle at its right edge: dragging it (or pressing `[` and `]`) sets how many letters go to a line of that title, and pressing the handle twice lets it go back to how it would be broken by itself. Nothing of the layout is kept until **Save**, at the foot of the map: until then the corpus everyone reads keeps the last saved layout. **Reset all** forgets every place and every shape that was ever saved, and asks first. Clicking a title without dragging it opens its **panel** as a form: **Title**, **Type**, **Published** and **Notes**, with **Save** (which changes the work then and there, and nothing else of it) and **More**, which leads to its whole form.
- **A work of the Foundations** is added on **Add a Foundation**: a title, its author or authors, a type (Book (whole), Book (part), Essay, Paper, Passage, Poem, Speech, Site, Film, Video or Image), a link and its notes. **Add author** gives each further author a box of their own (up to twelve; without the page's script they are typed in the one box with a semicolon between them). The work's own page and the corpus name them all; Editorial names the first. **Add another link**, under the link, gives a line to each further place the work is to be found (twelve besides the first): the title leads to the first, and with more than one they are all listed under the notes. The notes are written as they will look, with **B** and **I** over it for bold and italic (kept as `**bold**` and `*italic*`, which is what is typed where there is no script). **Upload PDF**, at the end of the link's line, sends up a PDF to stand in place of a link, and so does dropping the file on that line (up to 50 MB; it is kept in `papers/` in the data folder and listed in the `documents` table). The PDF then stands where the link was, with the **name others see** to be typed over: that name is what the browser's tab and a saved copy are called, and left empty it is the work's title; what the file was called on the device it came from is never shown. The work's page has its title upright, as the title of a piece written here is, with whose it is and its type across from it and **Edit** and **Find in Corpus** under those. Where the work has no text of its own, it shows the PDF under the notes, with no pane of its pages beside it, and **Open the PDF** for reading it alone; which program that opens in is the reader's own browser's to say. A work with no PDF and no text of its own has a faint dashed box there instead, lower than a PDF would be, which holds its place and is the way to add one for those who may. The notes stand in the body of the work's page, not folded away. The type can be left as **None**. **Text**, under the notes, is the box a piece is written in, for a work that is kept here whole, such as an essay; it is shown on the work's page as a piece is, but for two things. Its pictures have no captions under them: a caption that a picture was given stays in the text, and is not shown. And a work that has a text does not show its PDF under it as well, which would be the same thing twice: the title still leads to the PDF, and it is shown again if the text is ever emptied. A PDF is for members' eyes like everything else, and deleting a work leaves its PDF where it is. The form also asks whether the work is Show and Tell and whether it is Missionaria.
- **A founding text**: the form of a work has a box, **Foundational**, for those who keep the corpus (beside Show and Tell and Missionaria). A work it is ticked for is one of the texts the rest stand on, and where the foundations are drawn its title stands in a lit frame, a fine gilt line with a light of its own, under an eight-pointed star set on the middle of the frame's upper edge; whoever has the page read aloud is told it is a founding text. It is kept in `posts.foundational` (nothing is foundational until it is said), and a form that does not ask, such as the panel a work is changed with in Editor Mode, leaves it as it is.
- **The founding texts about the middle, in the order they are read in**: on the Foundations' own sheet the founding texts stand in a ring about the middle, with the other works in a round beyond them. Under Foundational the work's form has a field, **Reading order**: 1 for the text that is read first, a number up to 99, or empty for a text with no place in the order. The ring begins just past the top and goes round as a clock does in that order (those with no place after those that have one), so the top is left open for the head of the figure behind; and the place is written before the title as a Roman numeral, `I.`, `II.`, `III.`, which is also said to whoever has the page read aloud. A founding text that has been dragged somewhere in Editor Mode stays where it was put. The place is kept in `posts.reading` (empty until it is typed; a work that stops being foundational keeps it and is drawn without it), and a form that does not ask leaves it as it is.
- **Only works made elsewhere have notes.** A piece written here has none: its form asks for its title, the letter set after it (**Superscript**: b, c) for a piece that is another's, its category and its text, and the Claims piece's form asks the same. The superscript is shown to those who edit, in Editorial and on the piece's page, and to nobody else. What was said of a piece before its form stopped asking (an annotation, the Claims box, Show and Tell) is kept in the database and not shown; a piece marked Show and Tell then still has its title in the lighter green where it is drawn.
- **A member's page** (`/m/` and their screen name) is their name, how they are tagged, and the pieces they wrote here, in the order Editorial keeps them: no role, no foundations. **In the corpus** on it leads to the corpus as it is, with what they wrote lit (`/corpus?by=` and their screen name), at the list of the Apocrypha.
- **Admins** have the [Member Log](#member-log), where the members are listed and someone is added, and [House Management](#house-management). A sub-admin given *Manage members* has the tab too, for the list of members alone: to give a new password (from the member's row), and to remove or restore a member.
- **Stream** is the main admin's stream of thought. Every member reads it and may reply under a thought; she alone writes in it, and what she writes can go to her group chats on Signal and WhatsApp as well. The chats and their accounts are hers alone: to everyone else, other admins included, those pages do not exist.
- **Outer Site** is where the landing page's text is drafted: its quotations, lines and paragraphs as blocks in order. Every member reads it, comments on any part of it and suggests other words; those who edit put it in order, reword it, and take a suggestion up or turn it down. Every change is kept as a version. Nothing on it reaches the landing page by itself. It is described [below](#drafting-the-landing-page-in-the-forum).
- **Preferences**, the wheel at the end of the menu, has the lighting of the pages (**Light** or **Night**), the screen name, the password, and **Notifications (TBD)**: two boxes, *New Pieces* and *All additions, including Foundations*, which are kept for when there is something to send.
- **Margin notes and commentaries** are put away: a piece's page is the piece. `MARGINS=on` brings them back, with everything that was written in them.

### A piece from a file

A piece that was written and illustrated somewhere else can be brought in whole, instead of being pasted into **New Piece** and its pictures added one at a time:

```sh
cd server
node bin/piece-import.mjs /path/to/piece.md                     # says what would be kept, and keeps nothing
node bin/piece-import.mjs /path/to/piece.md --write             # keeps it, not published
node bin/piece-import.mjs /path/to/piece.md --write --publish   # keeps it and publishes it
```

The file is the text as the forum keeps it: a blank line between paragraphs, `## ` before a heading, `*…*` about what is italic. Its first line is its title, as `# The Title`. A picture that lies in the same folder is named where it is to stand, alone on a line, as `![What it shows](plate-1.svg "Its caption")`; `sketch.png#w=40` after the name sets it 40 hundredths of the column wide. Each picture is kept among the forum's own, as one added by hand is, and its address is put in the text. A diagram is written in the text as it is in the forum, a block marked `tikz` with its caption after that word, and is kept as written: the forum draws it with its own LaTeX when the piece is first opened.

Kept without `--publish`, the piece is in Editorial as Drafted, for whoever edits to read over and tick **Published**. It is the main admin's unless `--by <screen name>` says whose, and `--comment "<words>"` leaves a comment with it for those who edit. It only adds: a piece whose title is here already is left as it is and nothing is kept, so running it twice keeps the piece once. A picture that is here already, the same file under the same name, is not kept again either.

A changed wording is brought in with `--reword`, which does what saving the piece on **Edit** does and nothing more:

```sh
node bin/piece-import.mjs /path/to/piece.md --reword                                # says what would change, and changes nothing
node bin/piece-import.mjs /path/to/piece.md --reword --write --summary "What changed"
```

The piece of that title is given the file's wording, and the wording it had stays among its versions, as it does when a piece is saved in the forum; its title, whose it is and when it was published stay as they are. It does this only for a published piece whose present wording is among its versions, since those are what keep it. One that is not published has none, and is changed in the forum.

It reads `DATA_DIR` as the forum does: try it on a copy first, and back the data up before keeping anything in the forum's own (on Fly.io, after a snapshot of the volume, put each file on the machine with `fly ssh sftp put <file> /tmp/piece/<file>` and run `fly ssh console -C "as-forum node /app/server/bin/piece-import.mjs /tmp/piece/piece.md --write"`). The files themselves are what members write, and are not for git: keep them outside this folder.

### Member Log

The **Member Log** is an admin's tab, and needs nothing set up. It is the record of who is here and who has been asked: two tables, the members, and under them those who have been invited and have not yet come. Each row is a **name**, a **screen name**, a **phone number** (shown by its last four digits) and a **role**. (Its pages are still at `/invitations`, which is what the tab was called.)

**Their order.** The main admin stands first, pinned there as the pinned piece is in Editorial; whoever holds that place is the one who stands there. It is not handed on from the log: that is done from the server, with `npm run add-user -- --main <screen name>`. The rest are in the order an admin drags them into, as the rows of Editorial are, and someone new comes in at the foot.

**The members.** A **role** is chosen from a list, which began as Reverend Mother, Sister (QUB) and Outer Party. **New role…** at the foot of that list makes another by typing it, and **Edit roles…** under it (or **Roles**, at the foot of the page) leads to the page the list is kept on: there a role is renamed by typing over it, which renames it for everyone who has it, a new one is added by its **Role name**, the roles are put in order by dragging them (the order they are offered in), and one is deleted, which leaves whoever had it with no role and is asked about first. A role is a word beside a name and nothing more: what someone may do is still said by whether they are an admin, a sub-admin or a member.

A **screen name** and a **phone number** are changed where they stand in the log, as a cell of a spreadsheet is: click it (or press Enter on it), type, and press Enter or click away to keep it, Escape to leave it as it was. They look like any other words until the pointer is over them, when a box shows; anywhere under **Phone** in a member's row is the cell, whether there is a number yet or not. A number is shown by its end; the whole of it is fetched when its cell is opened. The name is not changed this way. **Edit**, on every member's row, opens the page with all of it: their name, screen name, phone number and role, and **Notes**, a box for whatever the admins want to keep about them, which only admins see. **New password**, at the foot of that page, gives the member a new one, shown once in the log; nobody gives one to themselves there, or to the main admin. An admin can change any member's, the main admin's among them. A member who came by an invitation keeps the number they were invited by, and one who did not can be given one there. A number can only be kept once `NUMBERS_KEY` is set (see [Settings](#settings)); until then the cell and the page say so when one is typed, and save nothing until it is taken out again.

**How it is used for now.** An admin puts someone down with a screen name made for them, presses **Add Member**, and is shown a link that is theirs alone; she texts it to them from her own telephone. Nothing is sent by the forum.

**Layers.** Whoever is put down comes in as a **sister**, of the middle shell, unless **Layer** on the form says **Hidden core**; the table of those invited says which. In the table of members a sister is marked *Sister* and the Mentat *Mentat*, and the page a member is edited on says which layer they are of and is where an admin changes it. See [The layers](#the-layers-hidden-core-middle-shell-outer-site).

**Adding someone.** **Add Member**, at the foot of the page, asks for their name, a screen name proposed for them, a phone number or an email address (either, both or neither; these two are asked for only once `NUMBERS_KEY` is set) and their role. **Add Member** then makes a link that is theirs alone and shows it, to copy and send them however you reach them. Following it, they keep the screen name proposed or choose another, set a password, and that makes their account, with the role they were given; they arrive at the essay at the centre of the corpus.

- **The link is shown once.** Only what it comes to is kept, so it cannot be shown again; **New link** on their row makes another, and ends the one before. A link is good for 90 days. After that it is void, no account was ever made, and they are invited again or not at all.
- **The list of those invited** is everyone who has been put down, in order, with their role, how they can be reached, and where each stands: not invited yet, given a link, texted, taken up. A name on it can be changed, moved, or taken off.
- **Who did what is on the record**: the admin portal's Activity says which admin put someone down, made their link or texted them, by name and never by number or address.
- **Only admins invite.** To a member the page does not exist, and a sub-admin who manages members sees the list of members and nothing of who is invited.

**A screen name** is what a member signs in with and is tagged by: 2 to 32 letters, digits, dots, dashes or underscores. Each member changes their own under **Preferences**.

**Texts sent by the forum are put away.** Someone put down with a telephone number could also be texted their link by the forum, from a page called Texts, and a published piece could be texted about. That part is switched off, with what it kept still kept: the Texts page, **Text them** and **Text it** are not shown, and their addresses are not there. `TEXTS=on` brings it back as it was, and what follows is how it works then. It also needs the setting up below.

- **The announcement** is texted, when an admin presses for it, to everyone on the list with a number who has not been invited, in the order of the list. Someone who holds a link an admin made for them is passed over, and can be texted by themselves.
- **Once more**, at a later milestone, to those who were texted and did not come. Nobody is texted a third time about an account, and nobody who has answered STOP is texted at all. A link made by hand is not counted: that limit is on texts.
- **Texts about a piece** are the main admin's alone to send, from **Text it** on a published piece, and go to those who asked. Under **Preferences**, **Notifications (TBD)** has two boxes: *New Pieces*, which is ticked for everyone to begin with, and *All additions, including Foundations*. A new piece goes to whoever has either ticked, and a work added to the Foundations to those who ticked the second. What a member chooses is kept whether or not there is a number for them here; a text can only go to those who have one.
- What each text says is written on the Texts page, which also sends the announcement to a number of your own to see how it reads.

How the numbers and addresses are kept:

- Each is sealed in the database with a key the database does not hold, `NUMBERS_KEY`. The database alone, or a backup or snapshot of it, gives up none of them.
- No page shows a number or an address to anyone but an admin, and to an admin only its last four digits, or the address with its name covered, except on the page where it is changed. Sub-admins, members, the admin portal and the record of what was done never see one. Neither is written to what the forum logs.
- Removing someone from the list deletes both, and so does emptying either where it is changed. A member's account does not hold them.
- **Keep a copy of `NUMBERS_KEY` somewhere that is not the server**, a password manager for instance. If it is lost or changed, every number and address kept so far is unreadable and has to be put in again.

To set up texting, with `TEXTS=on`:

1. Make the key, and give it to the forum. On Fly.io: `fly secrets set NUMBERS_KEY="$(openssl rand -base64 48)"`. On a server of your own, the same value goes in `server/.env`. Read it back from where you made it and keep the copy; Fly does not show a secret again.
2. Open a Twilio account and buy a number (a new one, apart from anyone's own, costs about a dollar a month). Then `fly secrets set TWILIO_ACCOUNT_SID=… TWILIO_AUTH_TOKEN=… TWILIO_FROM=+1…`.
3. **Register the number before the launch.** American carriers do not deliver texts from an ordinary number that has not been registered for it (Twilio calls this A2P 10DLC, and walks you through it in its console). Approval takes from a few days to a few weeks, so begin well ahead. A toll-free number is verified in a similar way.
4. On the Texts page, send the announcement to your own number first.

Each text costs about a cent, and a long one is charged as several; the Texts page says how many parts each will be. The forum knows that Twilio took a text, not that the telephone received it: Twilio's own console shows that.

### House Management

**House Management** is an admin's tab, between the Member Log and Stream, and needs nothing set up. To a member, and to a sub-admin whatever they have been given, it is not there. Nothing is in it until an admin types it in: no room, no name and no sum is written in the code or put in the database by the forum.

- **The calendar**, on the left, is a month at a time, every entry in the colour of its type. **Create event**, over it, or pressing a day (which fills that day in), opens a box over the calendar. An entry has a **Title**, a **Day**, a **Start** and an **End** if it has them, a **Type**, whether it **Repeats** (every week, every two weeks, every month, or **Custom**: every so many days, weeks or months) and until when, a **Link** (the sign-up page for outer layer events) and a **Description**. Pressing an entry opens a small card beside it, as a calendar's does: what it is, when, its type, how it repeats, its description and its sign-up page, with **Edit**, which leads to the page it is changed or deleted on (where there is no script, pressing it leads straight there). **Dragging an entry to another day** moves it there; something that repeats goes whole, every time it comes round as many days on (and its last day with them).

  | Type | Colour |
  |---|---|
  | Event (BG) | `#7A1F2B` |
  | Event (Other) | `#2F6B5E` |
  | Cleaning, Trash, Maintenance, Other | `#A8863F` |

  (The colours are `--event-bg`, `--event-other` and `--event-house` in `server/public/forum.css`. An entry made when the types were Event, Cleaning, Trash, Outage and Other is kept as it was: an outage is shown as Maintenance. Whom an entry was for, the house or a layer, is no longer asked or shown, and is kept with it.)
- **The bulletin board**, in the right-hand third, has three parts, each entry in a box of its own. **Pinned**, at the top, is a message everyone should know just now, until it is **Cleared**; each is filled in the colour of a cork board. **Mail** logs a parcel or a letter with its **Recipient**, a resident (their names are offered from the House Map) or any other name, and a **Description** if there is one; each says the day it came, can be **Edit**ed once it is logged, and is **Deleted** or **Collected**. **Tasks** lists what is being fixed or is meant to be done, each with its floor, until it is **Deleted** or **Fixed**. Mail that was collected and messages that were cleared are kept behind their part of the board, where they can be put back or deleted.
- **The Task Log** (`/house/tasks`), under the tasks, keeps every task that was marked **Fixed**: a section to each month, the latest month first, and in each the tasks of that month from its first day to its last, with the day each was fixed. A task can be put back on the board from there, or deleted. With nothing in it yet it says so, small and at the left, and **Return to House Management** stands at the foot of the page on the right.
- **The House Map** (`/house/map`; `/house/overview` still leads there), behind the house at the foot of the board, is the rooms floor by floor (Upper, Main, Lower, Basement): each room's name, who lives in it (empty for a room that is open), a **Guest** box to tick where whoever is in it is a guest, what it pays a month in rent and in utilities (left empty for a room that pays neither), and notes. Whatever is typed over is saved as it is typed, with nothing to press; the page says *Saved* beside the row, or why it could not be. **Break even**, in a box of its own under the floors, takes two totals: **Total rent, monthly** and **Total utilities, monthly**. Under each is the **Current amount**, which is what the rooms there are come to between them, and, once the total is said, how far short of it or over it that is.

`HOUSE=off` puts the tab and its pages away and keeps what was typed; `HOUSE_TZ` says which time zone "today" is reckoned in (see [Settings](#settings)).

### Stream: one box for both chats

**Stream** is a tab every member has, after the Member Log (and, for an admin, House Management): the main admin's stream of thought, read over a painting that stays where it is behind the page (*The Court of Gayumars*, from the Shahnameh of Shah Tahmasp, in the public domain; `server/public/gayumars.webp`).

**Writing in it** is the main admin's alone. She has a box for a thought, with pictures and files added by choosing, pasting or dropping them. Each chat it can reach has a checkbox, all of them checked to begin with, and what is sent goes to every one that is checked and is kept in the stream. With none checked, or before any chat is set up, what is written is only kept in the stream, so the stream can be used with no chat at all; a file has to have a chat to go to, since files are not kept.

Below the box is the **stream of thought**: everything written there, kept in the forum newest first, thirty at a time with *Earlier* under them. **Every member reads all of it**, each thought with when it was written and its words, and may **Reply** under it; a reply is removed by whoever wrote it, or by the main admin. Replies stay in the forum and go to no chat. The main admin sees besides the names of a thought's files and the chats it was for, and for the last 50, how each went to each chat, with a way to send again what did not go. Files go to the chats and are not kept, only their names. A thought leaves the stream only when she presses *Forget* on it, which takes the replies under it with it and takes nothing back from the chats.

**Bringing a chat over.** What was written in a chat before the stream was there can be brought into it, each thought at the time it was written, marked *from Signal*:

```sh
cd server
node bin/stream-import.mjs chat.md            # says what would be kept, and keeps nothing
node bin/stream-import.mjs chat.md --write    # keeps it
```

The file is a chat as [signal-export](https://github.com/carderne/signal-export) writes it (its `chat.md`), or JSON, an array of messages each with when it was sent, who sent it and its words. Only the messages of the account the export was made from become thoughts ("Me" in the export; `--from "Name"` says otherwise, `--all` takes everyone's, each begun with who said it). Pictures and files are not brought over, only their names, and what is brought twice is kept once. Times in a `chat.md` are read in the time zone of the machine it is run on. It only adds, and it reads `DATA_DIR` as the forum does: try it on a copy first, and back the data up before keeping anything in the forum's own (on Fly.io, `fly ssh console -C "as-forum node /app/server/bin/stream-import.mjs /path/to/chat.md"` after a snapshot of the volume). It has been tried on files made for the tests, not yet on a real export.

Neither Signal nor WhatsApp offers a way for a program to write to a group as a person. What they do offer is to make a program one of the account's own devices, as a laptop running the app is, and that is what this does:

- **Signal** through [signal-cli](https://github.com/AsamK/signal-cli), a program the forum runs. The container image includes it. On a server of your own, install it and see that `signal-cli --version` answers for the forum's user.
- **WhatsApp** through [Baileys](https://github.com/WhiskeySockets/Baileys), a library that `npm install` brings.

To set it up, on **Stream**, then **The chats and their accounts**:

1. Link each account. The page shows a code; on the telephone that has the account, open *Linked devices* in Signal's or WhatsApp's settings and scan it. Have the page open on a screen other than that telephone. (WhatsApp can also be linked by a code typed into the telephone.)
2. Once linked, the page lists the account's groups. Choose the chat and add it. More chats, or other services, can be added later in the same way.

What to know about it:

- **The forum becomes a device on those accounts.** Like any linked device it is sent everything the account is sent. The forum reads none of it and keeps none of it, but whoever can get into the server could. The keys are in `signal/` and `whatsapp/` in the data folder.
- **WhatsApp does not permit clients other than its own**, and has restricted accounts that use them. Sending a few messages a day to a group one is already in is at the mild end of that, but it is a risk to the account, not only to the feature.
- **Either can stop working without warning** when Signal or WhatsApp changes something, until the program is updated. Signal turns away versions of signal-cli a few months old: raise `SIGNAL_CLI_VERSION` and its sum in the `Dockerfile` every couple of months and deploy. If an account stops being linked, the Stream page says so, and it is linked again in the same way.
- **To undo it**, press *Unlink* on the chats page, and remove "Gesserit" under *Linked devices* on the telephone.

### Notifications

These are the notifications a browser or telephone shows of itself, apart from the texts that **Notifications** under Preferences is about (for those, see the [Member Log](#member-log)). They are put away for now: nothing in the forum turns them on, and nothing is sent unless `NOTIFICATIONS=on`. What follows is how they work when they are on. Nothing has to be set up for it: there is no account with Apple or Google, and no key to make. The forum makes its own key pair the first time it starts and keeps it in the database, and encrypts each notification to the browser it is for, so the service that carries it cannot read it.

Three things to know when running it:

- **It needs https**, which `forum.gesserit.org` has. On your own machine it works at `http://127.0.0.1:8787` in a browser that has a notification service (Chrome, Firefox, Edge, Safari).
- **The forum must be able to reach out** to the notification services over https (port 443). On Fly.io it can.
- **On an iPhone or iPad** the member first adds the forum to the Home Screen (Share, then “Add to Home Screen”); Apple allows notifications only to a site added in that way.

If the database is lost or replaced by an empty one, the key goes with it and every member turns notifications on again.

### Marks of who is reading

Nothing shown on a screen can be kept from being photographed or copied, so the forum makes what leaves it traceable instead. No page of the forum tells members so any more (the guide that did is gone), so it is for whoever invites a member to say:

- Every signed-in page is laid over with the reader's screen name, the day and the number of their sign-in, one step of brightness away from the page: too faint to be seen. A screenshot of any part of a page carries it. To read it off a screenshot, raise the contrast as far as it goes in any picture editor (or use Threshold, set just below the page's colour). It is lost in a photograph of a screen, and in a copy that has been compressed, as most pictures sent through a messaging app are.
- A picture fetched from the forum has `Gesserit: fetched by <name> on <day> (sign-in <number>)` written into the file's details (PNG, JPEG, GIF, SVG; not WebP or AVIF). The picture itself is unchanged.
- A member whose sign-in asks for more than 150 pages in a minute or 1500 in an hour is refused until the minute or hour is out, and it is noted under **Activity** in the admin portal.

## The admin portal

One command, from the top of the repository:

```sh
./portal
```

It opens in your browser, and does from there what the rest of this page does by hand:

| Page | What it is for |
|---|---|
| **Overview** | The steps from nothing to a forum at its own address, each with a button when it is the one to do: install `fly`, sign in to Fly.io (where you make the account and give it a card), create the app, deploy, add the first admin, connect the domain. Both forums at a glance. |
| **Fly.io** | The app's name and region, how it stands, deploy, restart, what it logged, its addresses, its volume and snapshots. |
| **Domain** | Tells Fly.io the forum's name, shows the DNS record to add where the domain is kept, and says when the name leads to the forum and the certificate is ready. |
| **Members** | Add someone, give a new password, make an admin or a member again, make a sub-admin and choose what they may do, name the main admin, sign someone out, remove and restore. |
| **Activity** | Who is signed in and from what browser; what members published, noted and said (titles, never the text); and the record of what was done to members, and by whom. |

Members and Activity are for either forum: **Fly.io**, once it is deployed, or **This machine** (`server/data/`). The portal manages the forum on this machine whether or not it is running.

It needs Node 24 or later (`brew install node`), and for Fly.io the `fly` program, which the Overview installs with Homebrew. `npm run portal` in `server/` starts it too. Ctrl+C in the terminal closes it.

What to know about it:

- **It runs only on your machine.** It listens on `127.0.0.1`, and answers only a browser opened with the link it prints, which carries a key made afresh each time it starts. It is not part of the forum and is not deployed with it.
- **It holds no secrets.** On Fly.io it runs `fly` exactly as you would at a terminal and shows each command and what it printed; `fly` keeps its own sign-in. For members it asks the forum (`server/bin/admin.mjs`, on Fly.io over `fly ssh console`). A password it issues is shown once and kept nowhere.
- **It changes two things on this machine**: `fly.toml` (the app's name, region and address, when you set them) and, when you manage the forum here, `server/data/`. Deploying publishes what is in the folder.
- **What it does to members is on the record** beside what admins do in the forum, as done "from the server".

| Setting | Default | What it is |
|---|---|---|
| `PORTAL_PORT` | `8790`, or the next free | Where the portal listens. |
| `PORTAL_OPEN` | on | `0` not to open the browser; the link is printed either way. |
| `FLYCTL` | found on the PATH | The `fly` program, if it is somewhere unusual. |

## Publish

### To git, which publishes the landing page

```sh
git add -A
git commit -m "What changed"
git push
```

GitHub Pages rebuilds www.gesserit.org within a minute or two. `_config.yml` keeps `server/`, `tools/` and the portal off that website, and `.gitignore` keeps the database, `.env` and `node_modules` out of git altogether.

### Keeping names out of what is public

The repository is public, and so is everything git keeps with it: every file, every earlier state of every file, what each commit says, and the name and address each commit is signed with. None of it may name anyone: not a member, not whoever keeps the forum, not a screen name, not a private chat.

- **Sign commits as the repository, not as yourself.** Set this once in each working copy (without `--global`, so that it is for this repository only). The address is the one GitHub gives the repository's own account under Settings, Emails, "Keep my email addresses private":

  ```sh
  git config user.name "TheMandateofMN"
  git config user.email "<number>+TheMandateofMN@users.noreply.github.com"
  ```

  A pull request, a merge made on GitHub and a push each also show the GitHub account they were made from, whatever the commit is signed with, and a merge made on GitHub is itself a commit signed with that account's name. Make them from the repository's own account. Until `gh` is signed in as that account, make no pull request and no merge on GitHub: push the commit straight to `main` (`git push origin HEAD:main`).

- **Write the names down, where git cannot see them.** `server/private-names.txt` is a list, one to a line, of every name that must never be published: members' names and screen names, your own, the names of chats. Git ignores it, so it exists only on your machine. Add to it whenever someone joins.

- **Switch on the check before a push**, once in each working copy:

  ```sh
  git config core.hooksPath .githooks
  ```

  From then on `git push` looks through everything it is about to send (who signed each commit, what each says, every line each adds, the name of the branch) for the names on the list, and refuses to push if one is there. It says which commit, never the name.

- **`npm test`** in `server/` looks for the same names in every tracked file, in the history behind the working copy and in the name the next commit would be signed with (`server/test/private.test.mjs`).

- **In the code, nobody has a name.** Tests and examples use invented people. Who anyone is (the main admin, the Mentat) is said from the forum or with `add-user` on the server, and is kept in the database, which is never in git.

What has once been pushed cannot be called back by a later commit: the earlier state stays in the history, and on GitHub in every pull request that carried it. If a name does get out, the history has to be made again without it and the repository begun afresh from that.

The history up to the commit written in `.githooks/since` was made before any of this and carries names. It is still public: beginning the repository afresh has been put off, so as not to disturb the site while it is linked to its domain. The check before a push and the test look at what comes after that commit. When the repository is begun afresh, take `.githooks/since` out, and both look at everything.

### Drafting the landing page in the forum

The landing page's text can be worked on in the forum, on the **Outer Site** tab (`/outer`), and written back into `index.html` from there. The forum holds the draft, with everything said of it and every version it has had; the landing page is still published from git, by whoever commits `index.html`. Nothing the forum does reaches gesserit.org by itself.

**What the draft is.** The opening (the dialogue on the landing page: a quotation, and a line that answers it where there is one) and the sections (what is presented before the dialogue, Losing the Plot, is outside the draft, and is changed in `index.html` by hand), each a list of **blocks** in the order they are said in. A section is read in one of three ways, chosen under **Section** at its foot: as a numbered **section** a scroll at a time, as an **interlude** (no number, no heading; a name given to it is not shown) or as an **essay** (numbered and headed, one page, outside the contents). A block is of a kind, and its words are typed plainly:

| Kind | How its words are typed |
| --- | --- |
| Paragraph | Paragraphs, with an empty line between. One that begins `> ` is the turn of the passage, set apart. |
| Lines | One line to a line; an empty line begins another group. |
| Quote | The quotation, then whose it is on a last line that begins with a dash: `— Paul Atreides`. |
| Tenet | Its numeral and name on the first line (`I. HESTIA!`), then the lines of its charge. |
| Terms | For each term, the term with its gloss in brackets (`Biopolitics (population-level regulation):`), what it means on the line under it, and an empty line before the next. |
| Refrain | Each saying of the line on a line of its own. |
| Margin note | Lines, as of Lines. It stands small in the margin beside what its scroll says; begin its first line with `> ` to set it at the size of the text. |
| Separation | No words. What follows it, as far as the next, is a scroll of its own on the landing page, which stays until the reader scrolls on. |
| Fold | No words. What follows it on its scroll is held back until the reader presses for it. |

In the words, `*so*` is emphasis, `**so**` is strong, and `_so_` marks a term where it is first said what it means. The opening holds quotes and lines only, and is one scroll. A separation stands between two blocks of a section: one who edits puts one in with **Separate after this**, under a block's Edit, and moves it or takes it out like any block, which is how a section is given more scrolls or fewer. A fold is put in the same way, with **Fold after this**: what stands before it on the scroll is what is seen, and the rest opens when it is pressed. Anything on the page that is of none of these kinds is kept as the HTML it is, and can be moved but not reworded here.

**To begin**, one who edits presses **Bring in the landing page**: the forum reads the page (`index.html` beside it, or the published page where it has none, as on Fly.io; `OUTER_PAGE` says otherwise) and keeps what it says as version 1. The forum never does this on its own: until someone presses it there is no draft. Pressed again later (**Bring in the landing page again**, at the foot), it takes in what was changed on the page by hand as the next version; a line reworded on the page is still the same block, with what was said of it.

**Who does what.**

- **Every member** reads the draft and its versions, **comments** on a block, a section, the opening or the whole, and **suggests**: other words for a block, or a block to add at a place. To have something moved or taken out, say so in a comment.
- **Those who edit** (admins, and sub-admins given *Edit what is written*) also **reword** a block or make it another kind, **move** it (by the handle at its left, with a mouse or a finger, into any section; with the arrow keys while the handle has the keyboard; or with Move up and Move down under Edit), **add** a block, **take one out**, and add, name, move and take out sections (a section only once it is empty). They **take up** a suggestion, which makes the change it proposes, or **turn it down**; a comment is **resolved** by whoever made it or by one who edits. Whoever said something, or an admin, can delete it.
- Two people changing the same block are not written over one another: the second is told that the block has changed, with what they typed still in the form.

**Versions.** Every change is the next version: the whole draft as it then stood, with a sentence saying what was done (and why, where a reason was given), who did it and when. **Versions** lists them all; each has a page that shows what it changed from the one before, block by block, and the whole draft as it was. **Go back to this version** makes what it said the next version, so the ones between are kept too. No version is ever changed or removed, a block taken out is still in every version before, and something said that is deleted is hidden and kept. A block keeps one key for good (`b12`), which is what a comment, a suggestion or a later version knows it by; a key is never used for another block.

**Revising it elsewhere, by a person or a program.** At the head of the page, **As a brief** (`/outer/brief.md`) is the draft written out for whoever is to revise it: how it is written, every block with its key, what has been said of each and not yet dealt with, what has changed since the landing page was last written, and the versions. **As data** (`/outer/draft.json`) is the same as JSON; its `doc` is the document. A revision comes back through **Bring in a revision written elsewhere**, at the foot of the page: paste the data with its `doc` changed, say in a sentence what was done, and it is kept as the next version. A block that keeps its key is the same block; one with no key is new. A revision made from a version that is no longer the latest is refused, unless it is said to keep it all the same, so that nothing changed in the meantime is undone without anyone meaning it.

**Writing it into the landing page** is done where the repository is, with a command, by whoever publishes:

```sh
cd server
node --env-file-if-exists=.env bin/outer-site.mjs                      # the brief, from this machine's forum
node --env-file-if-exists=.env bin/outer-site.mjs --json               # the same as data
node --env-file-if-exists=.env bin/outer-site.mjs check draft.json     # what writing it would change in index.html; writes nothing
node --env-file-if-exists=.env bin/outer-site.mjs apply draft.json     # writes it into ../index.html
```

`draft.json` is what **As data** gave (saved from the forum that is live), or what `--json` printed; with no file, `check` and `apply` take the latest version from this machine's own forum, or `--version 12` for an earlier one. With a file they do not open a database at all. `apply` replaces only what stands between the marks in `index.html` (`<!-- draft:opening -->` and `<!-- draft:sections version 12 -->`, and their closing marks) and not a character besides; it says first what of the page's words will change. Then look at the page, and commit `index.html` as any change to the landing page ([above](#to-git-which-publishes-the-landing-page)). Once it is merged, press **The landing page shows this version** on that version's page, so that the brief can say what has changed since.

The other commands are for the forum on the same machine: `take` brings `index.html` into the draft (`--page` names another file), `revise draft.json --summary "What was done"` keeps a revised document as the next version (`-` reads it from standard input), and `published 12` notes what the landing page shows. `--by` and a username does it for that member; `--as "a name"` says who did it when it was not a member. If the page was changed by hand and says something no version says, `apply` stops rather than write over it: `take` first, so that the hand's words are a version too.

What the command prints calls members `member 4` and never by name, and a version's own sentence names nobody. Even so a brief or a `draft.json` holds what members wrote in their comments: **do not commit one**. Only `index.html` goes to git.

The text can still be changed straight in `index.html`, as before. Bring the page in afterwards (or before the draft is next written out), so the draft knows.

### From the forum to the landing page

The landing page (the outer site) is published from git; the forum (the inner site) holds what is written. Pieces marked **Missionaria** are the ones meant to go from the one to the other. **Only the groundwork for that is built.** Nothing is sent yet, and no page of the forum leads to it.

What is there, in `server/src/outer.mjs`:

- **What would go.** Every piece that stands [released](#the-layers-hidden-core-middle-shell-outer-site) to the outer site, as it was worded when it was released, in the order of the Editorial list. A piece that is published and has Missionaria ticked, and has not been released, is listed by the command as not going.
- **As what.** One file for each piece (`piece-<its number>.json`, with its title and its text as HTML) and a list of them (`index.json`), all under one folder of the landing page's repository: `missionaria/` unless `OUTER_PATH` says otherwise.
- **What a push would do.** It works out which files are new, which have changed and which are the same, by the hashes git knows them by. It only ever adds or updates its own files in its own folder. It deletes nothing, on either side, and stops rather than write over a file it did not put there.
- **A command that shows all of it and sends nothing:**

```sh
cd server
npm run outer                      # what would go, and what is set
npm run outer -- --out /tmp/outer  # also writes the files there, to look at
```

The settings it will use are `OUTER_REPO` (as `owner/name`), `OUTER_BRANCH`, `OUTER_PATH` and `OUTER_TOKEN`, a fine-grained GitHub token that may write the contents of that one repository and nothing else. Setting them changes nothing yet.

What is left for whoever finishes it is listed at the head of `server/src/outer.mjs`: the sending itself (one commit through GitHub's API), which is to take only what stands released to the outer site (that step is built: a box ticked by accident publishes nothing), who may press for it and from where, how `index.html` shows what it is sent, and what to do about a piece's pictures and its links to other pieces, which lead into the forum and will not work outside it.

### The forum, on Fly.io

[Fly.io](https://fly.io) runs the forum straight from this folder: there is no machine to look after, it serves HTTPS by itself, and it photographs the database daily. Everything it needs to be told is in `fly.toml` and the `Dockerfile`. It costs a few dollars a month.

The [admin portal](#the-admin-portal) does all of the following with buttons. By hand, the first time:

```sh
brew install flyctl
fly auth login                    # opens your browser; Fly asks for a card
fly apps create gesserit-forum    # name taken? pick another, and put it in fly.toml as `app` too
fly deploy --ha=false
fly ssh console -C 'add-user --admin keeper "Your Name"'  # prints your password, once
```

The forum is then at <https://gesserit-forum.fly.dev>, and members can sign in there. To give it its own name:

```sh
fly certs add forum.gesserit.org
```

That prints the DNS record to add wherever gesserit.org's DNS is kept (a `CNAME` from `forum` to `gesserit-forum.fly.dev`). `fly certs check forum.gesserit.org` says when the certificate is ready. Both addresses work from then on.

`PUBLIC_URL` in `fly.toml` is the address the forum makes its links with, an invitation's link among them, so it must be one that answers: it is `https://gesserit-forum.fly.dev` now. Change it to `https://forum.gesserit.org` only once that certificate is ready, and deploy; set before then, every invitation handed out leads nowhere.

Each update:

```sh
fly deploy
```

Fly deploys what is in the folder, whether or not it has been pushed to git. The forum is away for a few seconds while it restarts; nothing members have written is touched, because that lives on a volume (`gesserit_data`) and not in what is deployed.

| Command | What it does |
|---|---|
| `fly logs` | What the forum says while it runs. |
| `fly status` | Whether it is up. |
| `fly ssh console -C 'add-user --reset <screen name>'` | A new password for someone, when no admin can sign in to give one. |
| `fly ssh console -C 'add-user --rename <screen name> "<New Name>"'` | Changes the name someone is shown by. |
| `fly ssh console -C 'add-user --mentat <screen name>'` | Names the Mentat, whoever was. |
| `fly volumes list`, then `fly volumes snapshots list <volume id>` | The daily snapshots, kept 14 days. `fly volumes create gesserit_data --snapshot-id <id>` makes a volume from one. |

If the first deploy leaves the address unanswered, see that it was given one: `fly ips list`, and if that is empty, `fly ips allocate-v6` and `fly ips allocate-v4 --shared`.

Diagrams are drawn there: the image includes LaTeX, which is most of its size. `fly deploy --build-arg DIAGRAMS=0` leaves it out. It includes signal-cli too, for [Stream](#stream-one-box-for-both-chats), which is another 400 MB; `--build-arg SIGNAL=0` leaves that out.

What must not be read by anyone is not in `fly.toml` but given to Fly as a secret, which restarts the forum with it set:

```sh
fly secrets set NUMBERS_KEY="$(openssl rand -base64 48)"
fly secrets set TWILIO_ACCOUNT_SID=… TWILIO_AUTH_TOKEN=… TWILIO_FROM=+1…
```

The [Member Log](#member-log) says what these are, and why to keep a copy of the first.

### The forum, on a server of your own: the first time

On a Linux machine with Node 24 or later, git and [Caddy](https://caddyserver.com), and with the DNS name `forum.gesserit.org` pointing at it:

```sh
sudo useradd --system --create-home --home-dir /srv/gesserit gesserit
sudo -u gesserit -H bash      # the lines down to `exit` are run as the forum's own user
cd ~
git clone https://github.com/TheMandateofMN/TheMandateofMN.github.io.git site
cd site/server
npm ci --omit=dev
cp .env.example .env
nano .env                     # take the # off PUBLIC_URL and TRUST_PROXY
npm run add-user -- --admin keeper "Your Name"
exit
```

Then have it kept running, and put it on the web:

```sh
cd /srv/gesserit/site/server
sudo cp deploy/gesserit-forum.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gesserit-forum
```

Add what is in `deploy/Caddyfile` to `/etc/caddy/Caddyfile` and run `sudo systemctl reload caddy`. Caddy gets the certificate by itself.

To bring across what is already on your own machine instead of starting empty, stop both forums and copy your `server/data/` folder to `/srv/gesserit/site/server/data/` on the server, owned by `gesserit`.

### The forum, on a server of your own: each update

After a `git push`, on the server:

```sh
cd /srv/gesserit/site
sudo -u gesserit -H git pull
sudo -u gesserit -H npm --prefix server ci --omit=dev
sudo systemctl restart gesserit-forum
```

`journalctl -u gesserit-forum -f` shows what it says while it runs.

### Backups, on a server of your own

Everything worth keeping is the one folder. Stop the forum so the copy is whole:

```sh
sudo systemctl stop gesserit-forum
sudo cp -a /srv/gesserit/site/server/data /srv/gesserit/data-$(date +%F)
sudo systemctl start gesserit-forum
```

## How the two parts stay in step

- **Colours.** `assets/palette.css` is the one place they are named; `styles.css` and `server/public/forum.css` say what each is used for. The vines in the margins are SVGs and cannot read it, so after changing a colour copy it into the list at the head of `tools/build-ornament.mjs` and run `node tools/build-ornament.mjs`.
- **Links.** The landing page's "Sign in" goes to the forum's address on Fly.io, `https://gesserit-forum.fly.dev/` (in `index.html`), which is where the forum answers now; the forum leads back through `LANDING_URL`. Once `forum.gesserit.org` points at the forum, change the link to that. Have the forum answering before you push a landing page that points at it.
- **Fresh files.** `index.html` and `styles.css` load their files with a stamp, like `styles.css?v=44` or `assets/manifesto.js?v=6`. Raise the number when you change the file, so browsers fetch it again. The forum stamps its own.
- **Checked for you.** `npm test` includes `server/test/site.test.mjs`, which fails if either page reads a colour the palette lacks, if the vines are out of date, if a shared file has gone missing, if the database is no longer kept out of git and out of the image sent to Fly.io, or if `fly.toml` and the `Dockerfile` stop agreeing about the port and where the data is.
