/*
 * The database: one SQLite file, opened with Node's built-in driver.
 *
 * Schema changes are appended to MIGRATIONS and never edited in place; the
 * file records how many it has applied in PRAGMA user_version.
 */

import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.mjs";

/*
 * The id of the main admin, as SQL: the admin who has been named as such, or
 * until one is (or if that one is an admin no longer) the admin who has been
 * here longest. What the main admin publishes is the canon.
 */
const MAIN_ADMIN = `COALESCE(
  (SELECT named.id FROM settings JOIN users AS named ON named.id = CAST(settings.value AS INTEGER)
    WHERE settings.key = 'main_admin' AND named.role = 'admin' AND named.active = 1),
  (SELECT first.id FROM users AS first WHERE first.role = 'admin' AND first.active = 1 ORDER BY first.id LIMIT 1)
)`;

/*
 * What the essay at the centre of the corpus claims, as it was first set out. It is put there
 * once, by the seventeenth step below, if nothing has been said of that essay yet; from then on
 * it is its keeper's to reword, from the form the essay is edited with.
 */
const FIRST_CLAIMS = `- The ultimate basis for value is sentience, primarily human subjective experience and the
- Most of human history, especially after the conquest of earth, has been the fight to co-opt generative human activity
  - This is concealed using ideology: culture is the..
- The female is, for the forseeable future, defined by anisogamy, the asymmetrical cost of her gamete
- Thus, her childrearing burden makes control over her sexaul and reproductive activity paramount for the reproduction of specific men through the family and their societies
- Post-industrial technocapital has primarily increased the constraints of women rather than decreased (edit, *for women trying to reproduce*, inherently child centric)
- In fact, the whole system has become suicidal, as modernity broke down and neoclassical econ failed to include intergenerational accounting
- Simultaneously, we have tech revolution. Some AI, have potential but mostly inhuman outroll. Digital destroyed.
- Natural and sexual selection have stalled, we are going thru evo bottleneck
- Women who seek to have children, tho this has been the historical source of burden, can transmutate this responsibility into power to shape the future
- By coordinating, innovating with reproductive technologies, experimenting with new ways of life, this sisterhood can create better worlds for children. Help each other of all ages survive and reproduce in this shakeup, and we will make the world in our image.
  - replace sisterhood and this can be gender neutral`;

/* each step is SQL, or where SQL alone will not do, a function that is handed the database */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    csrf       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions (user_id);

  -- a post without a title is a short text; with one, an article
  CREATE TABLE posts (
    id           INTEGER PRIMARY KEY,
    author_id    INTEGER NOT NULL REFERENCES users (id),
    title        TEXT,
    body         TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
    created_at   TEXT NOT NULL,
    published_at TEXT,
    updated_at   TEXT NOT NULL
  );
  CREATE INDEX posts_feed ON posts (status, published_at);

  -- quote is the passage a note refers to; quote_pos is how many non-space
  -- characters into the post it began, to tell repeated phrases apart
  CREATE TABLE notes (
    id         INTEGER PRIMARY KEY,
    post_id    INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users (id),
    body       TEXT NOT NULL,
    quote      TEXT,
    quote_pos  INTEGER,
    created_at TEXT NOT NULL,
    removed_at TEXT,
    removed_by INTEGER REFERENCES users (id)
  );
  CREATE INDEX notes_post ON notes (post_id, created_at);
  `,
  `
  -- a reply hangs from the note that opened its thread; threads are one level deep
  ALTER TABLE notes ADD COLUMN parent_id INTEGER REFERENCES notes (id) ON DELETE CASCADE;
  CREATE INDEX notes_parent ON notes (parent_id);
  `,
  `
  -- a commentary is a post written in answer to another. If that one is
  -- deleted, the commentary is kept and stands by itself.
  ALTER TABLE posts ADD COLUMN parent_id INTEGER REFERENCES posts (id) ON DELETE SET NULL;
  CREATE INDEX posts_parent ON posts (parent_id);

  -- which post links to which in its text; rebuilt from the posts themselves
  CREATE TABLE links (
    from_post INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    to_post   INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    PRIMARY KEY (from_post, to_post)
  ) WITHOUT ROWID;
  CREATE INDEX links_to ON links (to_post);

  -- who was tagged, by whom, and where: in a post's own text (note_id is
  -- null) or in a margin note or reply on it
  CREATE TABLE mentions (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    by_user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    post_id    INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    note_id    INTEGER REFERENCES notes (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );
  CREATE INDEX mentions_user ON mentions (user_id, created_at);
  CREATE INDEX mentions_post ON mentions (post_id);

  -- when a member last looked at where they were tagged
  ALTER TABLE users ADD COLUMN mentions_seen_at TEXT;
  `,
  `
  -- every wording a post has been published with, numbered from 1; posts
  -- holds the current one. added and removed count the words that changed
  -- since the version before.
  CREATE TABLE revisions (
    id         INTEGER PRIMARY KEY,
    post_id    INTEGER NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
    n          INTEGER NOT NULL,
    title      TEXT,
    body       TEXT NOT NULL,
    summary    TEXT,
    user_id    INTEGER NOT NULL REFERENCES users (id),
    added      INTEGER,
    removed    INTEGER,
    created_at TEXT NOT NULL,
    UNIQUE (post_id, n)
  );
  -- what was published before versions were kept begins at version 1, as it stands
  INSERT INTO revisions (post_id, n, title, body, user_id, created_at)
    SELECT id, 1, title, body, author_id, updated_at FROM posts WHERE status = 'published';

  -- the version of the post a note was made on, so a passage that has since
  -- been rewritten can still be found where it stood
  ALTER TABLE notes ADD COLUMN version INTEGER;
  UPDATE notes SET version = 1 WHERE post_id IN (SELECT post_id FROM revisions);

  -- a note can be reworded by its author; what it said before is kept, with
  -- when each wording was written
  ALTER TABLE notes ADD COLUMN edited_at TEXT;
  CREATE TABLE note_revisions (
    id         INTEGER PRIMARY KEY,
    note_id    INTEGER NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX note_revisions_note ON note_revisions (note_id);

  -- pictures members have uploaded; the files themselves are in the media folder
  CREATE TABLE media (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    user_id    INTEGER NOT NULL REFERENCES users (id),
    type       TEXT NOT NULL,
    bytes      INTEGER NOT NULL,
    original   TEXT,
    created_at TEXT NOT NULL
  );

  -- LaTeX diagrams, drawn once and kept under a hash of their source: either
  -- the drawing, or what went wrong when it was attempted
  CREATE TABLE drawings (
    hash       TEXT PRIMARY KEY,
    svg        TEXT,
    width      REAL,
    height     REAL,
    error      TEXT,
    created_at TEXT NOT NULL
  ) WITHOUT ROWID;
  `,
  `
  -- a project is a set of pages written together by its owner and the
  -- members the owner has chosen. With open = 1 every member may read it and
  -- suggest changes; otherwise only those working on it see it.
  CREATE TABLE projects (
    id         INTEGER PRIMARY KEY,
    owner_id   INTEGER NOT NULL REFERENCES users (id),
    title      TEXT NOT NULL,
    about      TEXT,
    open       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE project_members (
    project_id INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users (id),
    added_by   INTEGER REFERENCES users (id),
    created_at TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX project_members_user ON project_members (user_id);

  -- a project's pages hold their current wording; a page taken out of the
  -- project is kept, with removed_at set, so that it can be put back
  CREATE TABLE pages (
    id         INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    version    INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER NOT NULL REFERENCES users (id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    removed_at TEXT,
    removed_by INTEGER REFERENCES users (id)
  );
  CREATE INDEX pages_project ON pages (project_id);

  -- a suggestion is a wording of a page offered by someone for those working
  -- on the project to take or leave; base is the version it was written from
  CREATE TABLE proposals (
    id         INTEGER PRIMARY KEY,
    page_id    INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users (id),
    base       INTEGER NOT NULL,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    summary    TEXT,
    status     TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'withdrawn')),
    decided_by INTEGER REFERENCES users (id),
    decided_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX proposals_page ON proposals (page_id);

  -- every saving of a page, numbered from 1. user_id is whose words they
  -- are; via is who took them in, for a suggestion that was accepted; merged
  -- is set when the save was joined with one somebody else made meanwhile.
  CREATE TABLE page_versions (
    id          INTEGER PRIMARY KEY,
    page_id     INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    n           INTEGER NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT NOT NULL,
    summary     TEXT,
    user_id     INTEGER NOT NULL REFERENCES users (id),
    via         INTEGER REFERENCES users (id),
    proposal_id INTEGER REFERENCES proposals (id) ON DELETE SET NULL,
    merged      INTEGER NOT NULL DEFAULT 0,
    added       INTEGER,
    removed     INTEGER,
    created_at  TEXT NOT NULL,
    UNIQUE (page_id, n)
  );

  -- places to talk: the one room everybody is in, conversations between the
  -- members who were chosen for them (key is their ids in order, so the same
  -- people always find the same conversation), and one room for each project
  CREATE TABLE rooms (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('common', 'direct', 'project')),
    key        TEXT UNIQUE,
    project_id INTEGER UNIQUE REFERENCES projects (id) ON DELETE CASCADE,
    created_by INTEGER REFERENCES users (id),
    created_at TEXT NOT NULL
  );
  INSERT INTO rooms (kind, key, created_at) VALUES ('common', 'common', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  CREATE TABLE room_members (
    room_id INTEGER NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users (id),
    PRIMARY KEY (room_id, user_id)
  ) WITHOUT ROWID;
  CREATE INDEX room_members_user ON room_members (user_id);

  -- what was said. kind 'event' is the forum's own word of something done in
  -- a project (someone added, a change suggested), with where it leads.
  CREATE TABLE messages (
    id         INTEGER PRIMARY KEY,
    room_id    INTEGER NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users (id),
    kind       TEXT NOT NULL DEFAULT 'said' CHECK (kind IN ('said', 'event')),
    body       TEXT NOT NULL,
    link       TEXT,
    removed_at TEXT,
    removed_by INTEGER REFERENCES users (id),
    created_at TEXT NOT NULL
  );
  CREATE INDEX messages_room ON messages (room_id, id);

  -- how far each member has read in each room
  CREATE TABLE room_reads (
    room_id INTEGER NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users (id),
    last_id INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  ) WITHOUT ROWID;
  `,

  // 6: things about the forum as a whole that can be set, such as who its main admin is
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID;
  `,

  // 7: how each member has the pages look, and what lets them and the admins see where they are signed in
  `
  -- 'night' is the dark page, 'paper' the light one
  ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'night' CHECK (theme IN ('night', 'paper'));
  ALTER TABLE users ADD COLUMN signed_in_at TEXT;

  -- when a session was last used, and what kind of browser it is in
  ALTER TABLE sessions ADD COLUMN seen_at TEXT;
  ALTER TABLE sessions ADD COLUMN agent TEXT;

  -- what is known of the sessions there already: when each began, which is the latest its member signed in
  UPDATE sessions SET seen_at = created_at;
  UPDATE users SET signed_in_at = (SELECT MAX(created_at) FROM sessions WHERE sessions.user_id = users.id);
  `,

  // 8: sub-admins, who are members an admin has given some of what an admin may do
  `
  -- the permissions a member holds, as their keys with spaces between (see
  -- src/permissions.mjs); a member with any is a sub-admin. An admin needs
  -- none, and what is here is not looked at for one.
  ALTER TABLE users ADD COLUMN permissions TEXT NOT NULL DEFAULT '';
  `,

  // 9: a record of what was done to members, and by whom
  `
  -- each thing an admin or a sub-admin did to a member: added, given a new
  -- password, removed, restored, made or unmade an admin or sub-admin. by_id
  -- is who did it, and is null for what was done from the server itself, by
  -- the admin portal or the command line. No password is ever written here.
  CREATE TABLE admin_log (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL,
    by_id     INTEGER REFERENCES users (id),
    action    TEXT NOT NULL,
    member_id INTEGER REFERENCES users (id),
    detail    TEXT
  );
  `,

  // 10: notifications on a member's own devices
  `
  -- what a member has chosen to be told of, as keys with spaces between (see src/push.mjs)
  ALTER TABLE users ADD COLUMN notify TEXT NOT NULL DEFAULT 'direct project tags words';

  -- What a browser subscribed with: its address at a push service, and the keys what is sent
  -- there is encrypted to. It belongs to the session it was made in, and goes when that ends.
  CREATE TABLE push_subscriptions (
    id           INTEGER PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    session_hash TEXT NOT NULL REFERENCES sessions (token_hash) ON DELETE CASCADE,
    endpoint     TEXT NOT NULL UNIQUE,
    p256dh       TEXT NOT NULL,
    auth         TEXT NOT NULL,
    failures     INTEGER NOT NULL DEFAULT 0,
    told_at      TEXT,
    created_at   TEXT NOT NULL
  );
  CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);
  CREATE INDEX push_subscriptions_session ON push_subscriptions (session_hash);
  `,

  // 11: the corpus has two layers, and paper is the page everyone begins on
  `
  -- A post is a piece of 'writing', or a 'work': a book, a film, anything made elsewhere that
  -- the writing here descends from. A work is a post like any other, with notes in its margin
  -- and commentaries on it. Its title is the work's and its text is what is said for it; these
  -- say whose it is, what kind of thing, when it was made, where it is to be found, and the
  -- lineage it is set in.
  ALTER TABLE posts ADD COLUMN kind TEXT NOT NULL DEFAULT 'writing' CHECK (kind IN ('writing', 'work'));
  ALTER TABLE posts ADD COLUMN creator TEXT;
  ALTER TABLE posts ADD COLUMN medium TEXT;
  ALTER TABLE posts ADD COLUMN year TEXT;
  ALTER TABLE posts ADD COLUMN link TEXT;
  ALTER TABLE posts ADD COLUMN lineage TEXT COLLATE NOCASE;
  CREATE INDEX posts_lineage ON posts (kind, lineage);

  -- Paper is what a member reads on unless they choose night. Night was what everyone was given
  -- before, so its being on an account says nothing of that member having chosen it.
  UPDATE users SET theme = 'paper';
  `,

  // 12: what the corpus says of a piece besides its words
  `
  -- A few words on a piece, kept folded away on the corpus until its title is chosen: for a work,
  -- where it is strong and where it falls short; for the essay at the centre, its claims as a list.
  ALTER TABLE posts ADD COLUMN annotation TEXT;
  -- a work that both shows and tells: marked on the corpus only when that is asked for
  ALTER TABLE posts ADD COLUMN show_tell INTEGER NOT NULL DEFAULT 0;
  -- a piece meant for the wider public as well as for those who sign in
  ALTER TABLE posts ADD COLUMN missionaria INTEGER NOT NULL DEFAULT 0;
  -- How a piece written here is coloured on the corpus, where it is not the green they all are:
  -- 'light' is the lighter green, 'graft' the brown and green of one grafted onto an earlier work.
  ALTER TABLE posts ADD COLUMN tone TEXT NOT NULL DEFAULT '' CHECK (tone IN ('', 'light', 'graft'));
  -- a letter set above the end of a title to say whose a piece is, where no author is named
  ALTER TABLE posts ADD COLUMN hand TEXT;
  `,

  // 13: those who are invited by a text to their telephone, and what they are sent
  `
  -- Someone the main admin means to invite, in the order they were put down. The number is kept
  -- sealed (see numbers.mjs), and beside it a keyed mark of it, by which the same number is known
  -- again without being read. user_id is their account, once they have taken it up.
  CREATE TABLE contacts (
    id          INTEGER PRIMARY KEY,
    position    INTEGER NOT NULL,
    name        TEXT NOT NULL,
    number      TEXT NOT NULL,
    number_mark TEXT NOT NULL UNIQUE,
    user_id     INTEGER REFERENCES users (id) ON DELETE SET NULL,
    -- how many times they have been written to about the account that waits for them, and when last
    told        INTEGER NOT NULL DEFAULT 0,
    told_at     TEXT,
    -- when they took the account up by choosing a password
    accepted_at TEXT,
    -- when the time they were given to take it up ran out
    lapsed_at   TEXT,
    -- when the carrier said they have asked to be sent nothing more
    stopped_at  TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX contacts_by_position ON contacts (position, id);
  CREATE INDEX contacts_by_user ON contacts (user_id);

  -- The link someone is sent, by which they take up the account that waits for them. Only a hash
  -- of it is kept. The account itself is made when they take it up: until then there is nothing
  -- of theirs among the members, and when the link runs out there is nothing to delete but this.
  CREATE TABLE invitations (
    token_hash TEXT PRIMARY KEY,
    contact_id INTEGER NOT NULL REFERENCES contacts (id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX invitations_by_contact ON invitations (contact_id);

  -- Every text that was sent or could not be: to whom, about what, and how it went. Neither the
  -- number nor the words are kept here.
  CREATE TABLE texts (
    id         INTEGER PRIMARY KEY,
    contact_id INTEGER NOT NULL REFERENCES contacts (id) ON DELETE CASCADE,
    kind       TEXT NOT NULL CHECK (kind IN ('invite', 'piece')),
    post_id    INTEGER REFERENCES posts (id) ON DELETE SET NULL,
    ok         INTEGER NOT NULL,
    detail     TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX texts_by_contact ON texts (contact_id, id);
  CREATE INDEX texts_by_post ON texts (post_id, contact_id);

  -- which texts a member has asked for about what is published: 'all', 'some', both or neither
  ALTER TABLE users ADD COLUMN texts TEXT NOT NULL DEFAULT '';
  `,

  // 14: what the main admin sends from here to group chats kept elsewhere, on Signal and WhatsApp
  `
  -- A group chat on another service that what is sent from here can go to. The account it is
  -- reached through is linked to this server as one more of its owner's devices, and what that
  -- takes is kept beside the database, not in it. 'address' is what the service calls the group.
  CREATE TABLE outside_chats (
    id         INTEGER PRIMARY KEY,
    platform   TEXT NOT NULL,
    address    TEXT NOT NULL,
    name       TEXT NOT NULL,
    position   INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (platform, address)
  );

  -- Something sent: its words, and below, its files and where it was to go.
  CREATE TABLE dispatches (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  -- A file to be sent. It is taken before what it goes with is sent, so until then it belongs
  -- to nothing. 'folder' is where it stands under the outbox; once everything it was for has
  -- gone it is deleted from there, and 'removed_at' says when.
  CREATE TABLE dispatch_files (
    id          INTEGER PRIMARY KEY,
    dispatch_id INTEGER REFERENCES dispatches(id) ON DELETE CASCADE,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    folder      TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL,
    bytes       INTEGER NOT NULL,
    created_at  TEXT NOT NULL,
    removed_at  TEXT
  );
  CREATE INDEX dispatch_files_by_dispatch ON dispatch_files (dispatch_id, id);

  -- One thing sent to one chat, and how that went. The chat's name is kept as it was, for
  -- when the chat itself has been taken off the list.
  CREATE TABLE deliveries (
    id          INTEGER PRIMARY KEY,
    dispatch_id INTEGER NOT NULL REFERENCES dispatches(id) ON DELETE CASCADE,
    chat_id     INTEGER REFERENCES outside_chats(id) ON DELETE SET NULL,
    chat_name   TEXT NOT NULL,
    platform    TEXT NOT NULL,
    state       TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'sent', 'failed')),
    detail      TEXT,
    updated_at  TEXT NOT NULL
  );
  CREATE INDEX deliveries_by_dispatch ON deliveries (dispatch_id, id);
  `,

  // 15: someone can be invited by a link handed to them, with no number kept of them
  `
  -- The list of those invited is made again so that a number is no longer required: SQLite
  -- cannot loosen a column where it stands. Dropping the old list would take with it the
  -- links and the record of texts that hang from it, so those are set aside and put back.
  CREATE TABLE contacts_remade (
    id          INTEGER PRIMARY KEY,
    position    INTEGER NOT NULL,
    name        TEXT NOT NULL,
    -- sealed, with the keyed mark by which the same number is known again; both absent for
    -- someone who is to be handed a link and never texted
    number      TEXT,
    number_mark TEXT UNIQUE,
    user_id     INTEGER REFERENCES users (id) ON DELETE SET NULL,
    told        INTEGER NOT NULL DEFAULT 0,
    told_at     TEXT,
    accepted_at TEXT,
    lapsed_at   TEXT,
    stopped_at  TEXT,
    created_at  TEXT NOT NULL,
    -- when an admin last made a link for them to pass on by hand
    linked_at   TEXT
  );
  INSERT INTO contacts_remade (id, position, name, number, number_mark, user_id, told, told_at, accepted_at, lapsed_at, stopped_at, created_at)
    SELECT id, position, name, number, number_mark, user_id, told, told_at, accepted_at, lapsed_at, stopped_at, created_at FROM contacts;
  CREATE TEMP TABLE invitations_aside AS SELECT * FROM invitations;
  CREATE TEMP TABLE texts_aside AS SELECT * FROM texts;
  DROP TABLE contacts;
  ALTER TABLE contacts_remade RENAME TO contacts;
  CREATE INDEX contacts_by_position ON contacts (position, id);
  CREATE INDEX contacts_by_user ON contacts (user_id);
  INSERT INTO invitations (token_hash, contact_id, expires_at) SELECT token_hash, contact_id, expires_at FROM invitations_aside;
  INSERT INTO texts (id, contact_id, kind, post_id, ok, detail, created_at)
    SELECT id, contact_id, kind, post_id, ok, detail, created_at FROM texts_aside;
  DROP TABLE invitations_aside;
  DROP TABLE texts_aside;
  `,

  // 16: how far along a piece is, the order its keeper lists it in, and where it stands on the corpus
  `
  -- A piece that is not published is somewhere on the way to it, and its keeper says where. What
  -- was under review had been written; what is published was finished, should it ever be taken back.
  ALTER TABLE posts ADD COLUMN stage TEXT NOT NULL DEFAULT 'in-progress'
    CHECK (stage IN ('not-started', 'in-progress', 'drafted', 'finished'));
  UPDATE posts SET stage = CASE status WHEN 'draft' THEN 'drafted' ELSE 'finished' END;

  -- The pieces are listed in the order their keeper puts them in, the lowest first. A new one
  -- goes to the head of the list, which is where the latest were until now.
  ALTER TABLE posts ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
  UPDATE posts SET position = -id;

  -- Where a piece's title stands on the corpus, once its keeper has dragged it there: so far
  -- right of the essay in the middle, and so far below it. Until then it is found a place.
  ALTER TABLE posts ADD COLUMN corpus_x REAL;
  ALTER TABLE posts ADD COLUMN corpus_y REAL;

  -- What a work can be said to be was chosen again: a book is the whole of one or a part of it,
  -- and whatever is watched is a video.
  UPDATE posts SET medium = 'Book (whole)' WHERE kind = 'work' AND medium = 'Book';
  UPDATE posts SET medium = 'Video' WHERE kind = 'work' AND medium IN ('Film', 'Series');

  -- A work has one thing said of it now, its annotations, which are its text. What was kept
  -- apart, to open under its title on the corpus, joins what was said for it.
  UPDATE posts
    SET body = CASE WHEN trim(body) = '' THEN annotation ELSE body || char(10) || char(10) || annotation END,
        annotation = NULL
    WHERE kind = 'work' AND annotation IS NOT NULL AND trim(annotation) <> '';
  `,

  // 17: three statuses, roles, those invited by a screen name and an address, and what members are told of
  (db) => {
    db.exec(`
      -- A piece is not started, in progress or published, and nothing between: what was drafted
      -- or finished and is not published is in progress.
      UPDATE posts SET stage = 'in-progress' WHERE stage IN ('drafted', 'finished');

      -- What someone is here, in the words its keeper has for it: Reverend Mother, Sister (QUB),
      -- Outer Party, or whatever else is typed. It says nothing of what they may do, which is
      -- still their being an admin or a member, and their permissions.
      ALTER TABLE users ADD COLUMN title TEXT;

      -- Someone who is invited is put down with the screen name proposed for them, which they
      -- may keep or change as they come in; with the role they are to have; and with an address
      -- for letters, sealed as their number is.
      ALTER TABLE contacts ADD COLUMN screen_name TEXT;
      ALTER TABLE contacts ADD COLUMN title TEXT;
      ALTER TABLE contacts ADD COLUMN email TEXT;

      -- What a member is told of is chosen again: 'pieces', every new piece, which everyone is
      -- told of unless they say otherwise; and 'corpus', every change to the corpus, an
      -- antecedent added among them. Whoever asked for a text about every post is told of every
      -- new piece. Whoever was invited by a number and did not ask is told nothing until they do.
      UPDATE users SET texts = CASE
        WHEN (' ' || texts || ' ') LIKE '% all %' THEN 'pieces'
        WHEN id IN (SELECT user_id FROM contacts WHERE user_id IS NOT NULL) THEN ''
        ELSE 'pieces' END;

      -- Lily is called Lillian. Her screen name is hers to change, under Preferences.
      UPDATE users SET name = 'Lillian' WHERE username = 'lily' AND name = 'Lily';
    `);
    // the claims of the essay at the centre, where it has been given none
    const centre = db
      .prepare(
        `SELECT posts.id FROM posts
         WHERE posts.status = 'published' AND posts.kind = 'writing' AND posts.title IS NOT NULL
         ORDER BY posts.id = COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'corpus_centre'), 0) DESC,
                  posts.parent_id IS NOT NULL, posts.author_id = ${MAIN_ADMIN} DESC, posts.published_at, posts.id
         LIMIT 1`
      )
      .get();
    if (centre)
      db.prepare("UPDATE posts SET annotation = ? WHERE id = ? AND (annotation IS NULL OR trim(annotation) = '')").run(FIRST_CLAIMS, centre.id);
  },

  // 18: four stages again, with whether a piece is published said apart from them; and the piece that is pinned
  (db) => {
    db.exec(`
      -- A piece is not started, in progress, drafted or completed, and whether it is published is
      -- said beside that. What is published was said to be nothing else until now, and is taken
      -- to be completed: its keeper says otherwise where it is not. Nothing unpublished changes.
      UPDATE posts SET stage = 'finished' WHERE status = 'published' AND stage = 'in-progress';
    `);
    // The piece that is pinned to the head of the succession is the one the corpus is drawn around:
    // the two are one thing, kept under 'corpus_centre'. Where nothing was chosen, the corpus was
    // drawn around the earliest article of the canon; that one is written down as chosen, so that
    // it is pinned and the corpus stays as it is. Something already chosen is left alone.
    const chosen = db.prepare("SELECT value FROM settings WHERE key = 'corpus_centre'").get();
    const stands = chosen && db.prepare("SELECT 1 FROM posts WHERE id = CAST(? AS INTEGER) AND kind = 'writing'").get(chosen.value);
    if (!stands) {
      const centre = db
        .prepare(
          `SELECT posts.id FROM posts
           WHERE posts.status = 'published' AND posts.kind = 'writing' AND posts.title IS NOT NULL
           ORDER BY posts.parent_id IS NOT NULL, posts.author_id = ${MAIN_ADMIN} DESC, posts.published_at, posts.id
           LIMIT 1`
        )
        .get();
      if (centre)
        db.prepare("INSERT INTO settings (key, value) VALUES ('corpus_centre', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(
          String(centre.id)
        );
    }
  },

  // 19: the two layers are named again, and a piece written here can be of either; the shape of a title on the corpus; the order of the members
  `
  -- The corpus has two layers: the foundations, which were the antecedents, and the apocrypha,
  -- which were the succession. A work made elsewhere is of the foundations. What is written here
  -- is of the apocrypha until its keeper says it is of the foundations: every piece stays in the
  -- table and on the side of the corpus it was in.
  ALTER TABLE posts ADD COLUMN layer TEXT NOT NULL DEFAULT 'apocrypha' CHECK (layer IN ('foundations', 'apocrypha'));
  UPDATE posts SET layer = 'foundations' WHERE kind = 'work';

  -- How many letters to the line a title is set with on the corpus, once its keeper has shaped
  -- it there. Until then it is broken as every title is.
  ALTER TABLE posts ADD COLUMN corpus_w INTEGER;

  -- The members are listed in the order their keeper puts them in, the lowest first. They begin
  -- in the order they were listed in until now: those who can sign in before those removed, by name.
  ALTER TABLE users ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET position = (
    SELECT ranked.place FROM (
      SELECT id, ROW_NUMBER() OVER (ORDER BY active DESC, name COLLATE NOCASE, id) AS place FROM users
    ) AS ranked WHERE ranked.id = users.id
  );
  `,

  // 20: the stream of thought: what is written on Stream is kept, whether or not it went to a chat
  `
  -- Something the main admin wrote on Stream: its words, the names of the files that went with
  -- it, and the chats it was sent to, as a list of each chat's name and service. All of that is
  -- kept as it was at the time, since how a thing went to each chat is remembered only for a
  -- while (dispatches, of which 'dispatch_id' names the one this was while that lasts) and the
  -- files themselves only until they have gone. One sent to no chat was written to be kept here.
  CREATE TABLE thoughts (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body        TEXT NOT NULL,
    files       TEXT NOT NULL DEFAULT '[]',
    sent_to     TEXT NOT NULL DEFAULT '[]',
    dispatch_id INTEGER,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX thoughts_by_dispatch ON thoughts (dispatch_id);

  -- What is remembered of what was sent before now begins the stream, the oldest first.
  INSERT INTO thoughts (user_id, body, files, sent_to, dispatch_id, created_at)
  SELECT
    sent.user_id,
    sent.body,
    (SELECT json_group_array(name) FROM (SELECT name FROM dispatch_files WHERE dispatch_id = sent.id ORDER BY id)),
    (SELECT json_group_array(json_object('name', chat_name, 'platform', platform))
       FROM (SELECT chat_name, platform FROM deliveries WHERE dispatch_id = sent.id ORDER BY id)),
    sent.id,
    sent.created_at
  FROM dispatches AS sent
  ORDER BY sent.id;
  `,

  // 21: the roles as a list that is kept, so that one can be renamed or deleted; and what is noted of a member
  `
  -- The roles there are: until now the three the forum began with and whatever anyone had been
  -- given. They are kept as a list from here on, in the order they are offered in, so that a
  -- role can be renamed, or deleted, where the members are kept. The list begins as it was
  -- offered until now: the three, and after them every other that someone has, by the alphabet.
  -- What anyone's role is stays where it was, in users.title and contacts.title, untouched.
  CREATE TABLE roles (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    position   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  INSERT INTO roles (name, position, created_at) VALUES
    ('Reverend Mother', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ('Sister (QUB)', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ('Outer Party', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  INSERT OR IGNORE INTO roles (name, position, created_at)
  SELECT title, 3 + ROW_NUMBER() OVER (ORDER BY title COLLATE NOCASE), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM (
    SELECT title FROM users WHERE title IS NOT NULL AND trim(title) <> ''
    UNION
    SELECT title FROM contacts WHERE title IS NOT NULL AND trim(title) <> ''
  );

  -- What the admins have noted of a member, where their line in the log is changed. It is kept
  -- apart from the member, so that it goes nowhere a member's name and screen name go.
  CREATE TABLE member_notes (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    body       TEXT NOT NULL DEFAULT '',
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
  );
  `,

  // 22: Stream is read by every member, who may answer a thought; and a thought can have come from elsewhere
  `
  -- What a member says under a thought on Stream. It is its author's to take away, or the main
  -- admin's, one at a time; and it goes with the thought it is under, if that is forgotten.
  CREATE TABLE thought_replies (
    id         INTEGER PRIMARY KEY,
    thought_id INTEGER NOT NULL REFERENCES thoughts(id) ON DELETE CASCADE,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX thought_replies_by_thought ON thought_replies (thought_id, id);

  -- Where a thought came from, when it was not written here: 'signal' for one brought over from
  -- a chat kept there (bin/stream-import.mjs). Nothing is said of those written on Stream.
  ALTER TABLE thoughts ADD COLUMN origin TEXT;
  `,

  // 23: a piece that needs review
  `
  -- A piece that was drafted and waits to be read by someone else is said to need review. The
  -- column how far along a piece is was made to hold four stages and no other, and a table that
  -- so much else points at is not made again for the sake of a fifth: such a piece is kept as
  -- drafted, which it is, with this beside it to say that it waits. Nothing that is there changes.
  ALTER TABLE posts ADD COLUMN review INTEGER NOT NULL DEFAULT 0 CHECK (review IN (0, 1));
  `,

  // 24: what those who edit say to one another about a piece
  `
  -- A comment on a piece, made where it is edited and seen only there, by those who edit: about
  -- the whole of it, or about the words that were selected when it was made. It can be marked as
  -- dealt with, and taken away by whoever made it or by an admin, one at a time; one taken away
  -- is kept, as a margin note is, with who took it away and when.
  CREATE TABLE post_comments (
    id          INTEGER PRIMARY KEY,
    post_id     INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    quote       TEXT,
    body        TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    resolved_at TEXT,
    resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    removed_at  TEXT,
    removed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX post_comments_by_post ON post_comments (post_id, id);
  `,

  // 25: the house: its calendar, the board beside it, and its rooms
  `
  -- What happens at the house, and when: an event, or one of the plain occasions of a household
  -- (a cleaning, the day the bins go out, the water being off). It is on a day, at a time if it
  -- has one, and may come round again every week, every two, or every month, until a last day
  -- if it has one. An event may be for one of the two layers; of an outer-layer event the page
  -- people sign up on may be kept too.
  CREATE TABLE house_events (
    id         INTEGER PRIMARY KEY,
    day        TEXT NOT NULL,
    time       TEXT,
    title      TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'event',
    layer      TEXT,
    repeats    TEXT,
    until      TEXT,
    link       TEXT,
    note       TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX house_events_by_day ON house_events (day);

  -- The board beside the calendar: the post that has come ('mail', with whom it is for), what is
  -- being mended or is meant to be ('task', with the floor it is on), and what is to be known
  -- just now ('alert'). One that is done with (collected, mended, over) is kept behind the board.
  CREATE TABLE house_board (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('mail', 'task', 'alert')),
    body       TEXT NOT NULL DEFAULT '',
    tag        TEXT,
    done_at    TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX house_board_by_kind ON house_board (kind, done_at, id);

  -- The rooms of the house, floor by floor: who lives in each, as it is typed, what they pay a
  -- month towards the rent and towards the bills, in cents, and what is noted of it. No room is
  -- put here by the forum: each is added where the map is kept.
  CREATE TABLE house_rooms (
    id         INTEGER PRIMARY KEY,
    floor      TEXT NOT NULL,
    name       TEXT NOT NULL,
    residents  TEXT NOT NULL DEFAULT '',
    rent       INTEGER,
    utilities  INTEGER,
    notes      TEXT NOT NULL DEFAULT '',
    position   INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
  `,

  // 26: who is to review a piece, a work's own text and its file, and more of the house
  `
  -- Who a piece that needs review is waiting for: a name as it was typed, which leads nowhere.
  ALTER TABLE posts ADD COLUMN reviewer TEXT;

  -- The text of a work of the foundations, where it is kept here and not only pointed to: an
  -- essay typed in, beside the annotation (which is the work's body, as it always was).
  ALTER TABLE posts ADD COLUMN work_text TEXT;

  -- A document sent up to stand where a work's link would: a PDF, kept in the data folder under
  -- a random name, as a picture is. Which work points at it is said by that work's link.
  CREATE TABLE documents (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    bytes      INTEGER NOT NULL,
    original   TEXT,
    created_at TEXT NOT NULL
  );

  -- An entry of the house's calendar may end at a time as well as begin at one, and may come
  -- round again every so many days, weeks or months ('custom', with how many and of which).
  ALTER TABLE house_events ADD COLUMN end_time TEXT;
  ALTER TABLE house_events ADD COLUMN repeat_every INTEGER;
  ALTER TABLE house_events ADD COLUMN repeat_unit TEXT;

  -- Whether whoever is in a room is a guest there: a box that is ticked or not.
  ALTER TABLE house_rooms ADD COLUMN guest INTEGER NOT NULL DEFAULT 0 CHECK (guest IN (0, 1));
  `,
  // 27
  `
  -- What a document is called for those who open it: the name its tab and a saved copy carry.
  -- It is given where the work is changed; while none is given the document goes by its
  -- work's title, and never by what the file was called on the device it was sent up from.
  ALTER TABLE documents ADD COLUMN title TEXT;
  `,

  // 28: what its keeper marks a piece with in Editorial, and the further links of a work
  `
  -- In the list of every piece a title can be struck through, as one that may be cut or is put
  -- off for now, and it can be highlighted. Both are said there and seen there, and nowhere else.
  ALTER TABLE posts ADD COLUMN struck INTEGER NOT NULL DEFAULT 0 CHECK (struck IN (0, 1));
  ALTER TABLE posts ADD COLUMN highlit INTEGER NOT NULL DEFAULT 0 CHECK (highlit IN (0, 1));

  -- A few words its keeper notes of a piece in that list, where one of the apocrypha has its
  -- status: typed as they are, and read only there.
  ALTER TABLE posts ADD COLUMN note TEXT;

  -- Where else a work is to be found, besides its link: further addresses, one to a line. The
  -- link a work has stays where it is, in posts.link, and is the first of them.
  ALTER TABLE posts ADD COLUMN more_links TEXT;
  `,

  // 29: a piece of the apocrypha moved to the foundations, and a comment reworded
  `
  -- A piece written here that is moved to the foundations becomes a work there, which holds a
  -- PDF or a link and no text of its own. When it was moved, and the text it had until then:
  -- that text is shown nowhere any more, and is kept here all the same, as it was written.
  ALTER TABLE posts ADD COLUMN moved_at TEXT;
  ALTER TABLE posts ADD COLUMN text_before TEXT;

  -- When whoever made an internal comment last reworded it; never, for one that says what it first said.
  ALTER TABLE post_comments ADD COLUMN edited_at TEXT;
  `,

  // 30: what a comment said before it was reworded
  `
  -- Every wording an internal comment had before the one it has now, oldest first, as a JSON
  -- list of {"body", "at"}: what it said, and when it was given that wording. Nothing, for a
  -- comment that says what it first said. It is shown nowhere, and is kept so that rewording a
  -- comment loses nothing.
  ALTER TABLE post_comments ADD COLUMN said_before TEXT;
  `,

  // 31: the works of the foundations that are founding texts
  `
  -- A work of the foundations can be said to be foundational: one of the texts the rest stand
  -- on. Where the foundations are drawn, such a work's title stands in a lit frame with a star
  -- over it. Those who keep the corpus say it, where a work is changed; no work is, until it
  -- is said of it.
  ALTER TABLE posts ADD COLUMN foundational INTEGER NOT NULL DEFAULT 0 CHECK (foundational IN (0, 1));
  `,

  // 32: the order the founding texts are read in
  `
  -- The founding texts are read in an order, which those who keep the corpus say where a work
  -- is changed: this is the first of them, this the second. Where the foundations are drawn,
  -- the place a founding text has in that order stands before its title as a Roman numeral,
  -- and they stand about the middle in that order. No work has a place in it until it is
  -- given one.
  ALTER TABLE posts ADD COLUMN reading INTEGER CHECK (reading IS NULL OR reading BETWEEN 1 AND 99);
  `,

  // 33: the outer site as it is drafted here, every version of it, and what is said of it
  `
  -- The landing page's words as a draft that the forum keeps (src/outer-draft.mjs): the first
  -- page and the sections, each a list of blocks in order. Every change to it is a version, and
  -- a version is the whole draft as it then stood, as JSON, with what was changed in a sentence,
  -- who changed it (or what did, where it was a command and not a member at the page) and which
  -- version it was made from. Versions are only ever added: none is changed or taken away, so
  -- any of them can be read again and gone back to. published_at says a version was said to be
  -- what the landing page shows, and when; the latest so marked is the one it shows.
  CREATE TABLE outer_versions (
    id           INTEGER PRIMARY KEY,
    n            INTEGER NOT NULL UNIQUE,
    doc          TEXT NOT NULL,
    summary      TEXT NOT NULL,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    made_by      TEXT,
    base         INTEGER,
    created_at   TEXT NOT NULL,
    published_at TEXT,
    published_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );

  -- What is said of the draft: a comment, or a suggestion, which proposes words. It is about a
  -- block or a section, named by its key in the draft, or about the whole where block_key is
  -- null. A suggestion either rewords the block it is about (action 'reword') or adds a block
  -- after it (action 'add', of the kind proposed_kind); body is then why, and may be empty.
  -- quoted is what the block said when this was made, and version the version it was made on,
  -- so that it can still be understood after the block has changed or gone. It is dealt with by
  -- being resolved, or, a suggestion, taken up or turned down (outcome), and settled_version is
  -- the version that taking it up made. One taken away is kept, with who took it away and when.
  CREATE TABLE outer_notes (
    id              INTEGER PRIMARY KEY,
    block_key       TEXT,
    kind            TEXT NOT NULL CHECK (kind IN ('comment', 'suggestion')),
    action          TEXT CHECK (action IS NULL OR action IN ('reword', 'add')),
    body            TEXT NOT NULL,
    proposed        TEXT,
    proposed_kind   TEXT,
    quoted          TEXT,
    version         INTEGER,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at      TEXT NOT NULL,
    settled_at      TEXT,
    settled_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    outcome         TEXT CHECK (outcome IS NULL OR outcome IN ('resolved', 'accepted', 'declined')),
    settled_version INTEGER,
    removed_at      TEXT,
    removed_by      INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX outer_notes_open ON outer_notes (removed_at, settled_at, id);
  `,

  // 34: the two layers of the inner site, the Mentat, what is released from one layer to the next, and what is said in the middle shell
  `
  -- The inner site has two layers (src/shells.mjs). The hidden core is the forum as it was. The
  -- middle shell stands between it and the outer site: its members, the sisters, read what of
  -- the Apocrypha has been released to them, say what they have to say of it, and have nothing
  -- else. shell says which of the two a member is of. Everyone who is a member as this step runs
  -- is of the core, and stays there; whoever is added afterwards is of the middle shell unless
  -- it is said that they are of the core, which is why that is what the column says by itself.
  -- An admin is of the core whatever it says.
  ALTER TABLE users ADD COLUMN shell TEXT NOT NULL DEFAULT 'middle' CHECK (shell IN ('core', 'middle'));
  UPDATE users SET shell = 'core';

  -- The Mentat, by whose permission alone a piece may pass from one layer to the next. It is
  -- not a title, which any admin gives. There is one Mentat or none. The place is the Mentat's
  -- to hand on or lay down; when there is none the main admin names one, and the server's own
  -- tools name one whatever stands (bin/add-user.mjs --mentat).
  ALTER TABLE users ADD COLUMN mentat INTEGER NOT NULL DEFAULT 0;
  -- The owner's word as the layers were made: zan is the Mentat. So the member of that screen
  -- name, where there is one, is the Mentat from this step on, and the log says so. (Where
  -- there is none, nobody is, and nothing is released but by everyone's consent.)
  UPDATE users SET mentat = 1 WHERE username = 'zan' AND active = 1;
  INSERT INTO admin_log (at, by_id, action, member_id, detail)
    SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL, 'mentat', id, 'named, as the layers were made' FROM users WHERE mentat = 1;

  -- And which of the two someone invited is to be of when they come: the middle shell, unless
  -- an admin says the core. It says nothing of those who have come already.
  ALTER TABLE contacts ADD COLUMN shell TEXT NOT NULL DEFAULT 'middle' CHECK (shell IN ('core', 'middle'));

  -- What is released from one layer to the next: a piece of the Apocrypha from the core to the
  -- middle shell (target 'middle'), and one that stands released there from the middle shell
  -- to the outer site (target 'outer'). title and body are the wording that was proposed, kept
  -- here whole: it is what is consented to, what is released and what is read, whatever the
  -- piece says in the core afterwards. It begins open; it is released by the Mentat's
  -- permission or by the consent of everyone in the inner circle (decided_how), and that is
  -- the only way its state becomes 'released'. Refused, taken back or replaced by a later
  -- release of the same piece, it is kept as it was, with who ended it and when.
  CREATE TABLE releases (
    id          INTEGER PRIMARY KEY,
    post_id     INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    target      TEXT NOT NULL CHECK (target IN ('middle', 'outer')),
    title       TEXT,
    body        TEXT NOT NULL,
    state       TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'released', 'refused', 'withdrawn', 'superseded')),
    proposed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    proposed_at TEXT NOT NULL,
    decided_how TEXT CHECK (decided_how IS NULL OR decided_how IN ('mentat', 'unanimous')),
    decided_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at  TEXT,
    ended_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    ended_at    TEXT,
    -- nothing stands released without it being said how it was decided, and when
    CHECK (state <> 'released' OR (decided_how IS NOT NULL AND decided_at IS NOT NULL AND ended_at IS NULL))
  );
  CREATE INDEX releases_by_post ON releases (post_id, target, state);
  CREATE INDEX releases_by_state ON releases (target, state, id);

  -- What each member of the inner circle has answered to a release that is proposed: that they
  -- consent, or that they object. One answer each, which they may change while it is open.
  CREATE TABLE release_answers (
    release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    answer     TEXT NOT NULL CHECK (answer IN ('consent', 'object')),
    at         TEXT NOT NULL,
    PRIMARY KEY (release_id, user_id)
  );

  -- What is said of a piece in the middle shell, by the sisters and by those of the core who
  -- answer them there. It is kept apart from everything said of a piece in the core (notes,
  -- post_comments), none of which is ever shown in the middle shell. One taken away is kept,
  -- with who took it away and when.
  CREATE TABLE middle_comments (
    id         INTEGER PRIMARY KEY,
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    removed_at TEXT,
    removed_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX middle_comments_by_post ON middle_comments (post_id, id);
  `,
];

// the folder holds every member's writing and password hash: it is for this server's user alone
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
const DB_FILE = join(config.dataDir, "gesserit.db");

export const db = new DatabaseSync(DB_FILE);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
// SQLite gives its side files the permissions of the database itself
for (const path of [config.dataDir, DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]) {
  try {
    chmodSync(path, path === config.dataDir ? 0o700 : 0o600);
  } catch {
    // a file that is not there yet, or a system that keeps no such permissions
  }
}

const applied = db.prepare("PRAGMA user_version").get().user_version;
for (let v = applied; v < MIGRATIONS.length; v++) {
  db.exec("BEGIN");
  try {
    if (typeof MIGRATIONS[v] === "function") MIGRATIONS[v](db);
    else db.exec(MIGRATIONS[v]);
    db.exec(`PRAGMA user_version = ${v + 1}`);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export const now = () => new Date().toISOString();

/** runs `work` so that either all of what it writes is kept or none of it */
export function transaction(work) {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/* -------------------------------------------------------------- settings */

export const settings = {
  get: (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null,
  set: (key, value) =>
    db
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(key, String(value)),
};

/* --------------------------------------------------------------- members */

/* who is of the hidden core, as SQL says it of a row of users: an admin, whatever else is kept of them, and whoever is said to be */
const IN_CORE = "(users.role = 'admin' OR users.shell = 'core')";

export const users = {
  byId: (id) => db.prepare("SELECT * FROM users WHERE id = ?").get(id),
  byUsername: (username) => db.prepare("SELECT * FROM users WHERE username = ?").get(username),
  /**
   * Everyone, each marked `main` if they are the main admin, who stands first; the rest in the
   * order their keeper has put them in.
   */
  all: () =>
    db
      .prepare(`SELECT users.*, users.id = ${MAIN_ADMIN} AS main FROM users ORDER BY main DESC, position, id`)
      .all(),
  /** puts the members in the order given, the first first */
  arrange(ids) {
    const set = db.prepare("UPDATE users SET position = ? WHERE id = ?");
    transaction(() => ids.forEach((id, i) => set.run(i + 1, id)));
  },
  /** the main admin, whose writing is the canon; nobody, while there is no admin at all */
  main: () => db.prepare(`SELECT * FROM users WHERE id = ${MAIN_ADMIN}`).get() ?? null,
  setMain: (id) => settings.set("main_admin", id),
  /**
   * Those of the hidden core who can sign in, as the others there may know them: no hashes. It
   * is who can be tagged, written to and chosen for something in the core, and so it has
   * nobody of the middle shell in it: a sister is named nowhere in the core but the Member Log.
   */
  active: () =>
    db
      .prepare(`SELECT id, username, name FROM users WHERE active = 1 AND ${IN_CORE} ORDER BY name COLLATE NOCASE`)
      .all(),
  /** the inner circle: everyone of the hidden core who can sign in, whose consent a release wants where the Mentat has not given leave */
  circle: () =>
    db
      .prepare(`SELECT id, username, name, role, mentat FROM users WHERE active = 1 AND ${IN_CORE} ORDER BY position, id`)
      .all(),
  count: () => db.prepare("SELECT COUNT(*) AS n FROM users").get().n,
  /**
   * `title` is the role they are given, in its keeper's words; a new member is told of every new
   * piece until they say otherwise, and goes to the foot of the list of members. `shell` is
   * which layer of the inner site they are of: an admin is of the hidden core, and anyone else
   * of the middle shell, a sister, unless it is said here that they are of the core.
   */
  create({ username, name, passwordHash, role = "member", title = null, shell = null }) {
    const layer = role === "admin" || shell === "core" ? "core" : "middle";
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO users (username, name, password_hash, role, title, theme, texts, position, created_at, shell)
         VALUES (?, ?, ?, ?, ?, 'paper', ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM users), ?, ?)`
      )
      // (a sister is told of nothing that is published in the core)
      .run(username, name, passwordHash, role, title || null, layer === "core" ? "pieces" : "", now(), layer);
    return Number(lastInsertRowid);
  },
  /** which layer of the inner site a member is of, "core" or "middle": only an admin says, from the Member Log */
  setShell: (id, shell) =>
    shell === "core"
      ? db.prepare("UPDATE users SET shell = 'core' WHERE id = ?").run(id)
      : // the Mentat is one of the core: made a sister, a member is the Mentat no longer, and is not again by coming back
        db.prepare("UPDATE users SET shell = 'middle', mentat = 0 WHERE id = ?").run(id),
  /**
   * Who is the Mentat (server.mjs and bin/add-user.mjs say who may say). There is one, or none:
   * naming someone takes it from whoever was, and with `mentat` false they are it no longer.
   */
  setMentat(id, mentat) {
    if (mentat) db.prepare("UPDATE users SET mentat = (id = ?) WHERE mentat = 1 OR id = ?").run(id, id);
    else db.prepare("UPDATE users SET mentat = 0 WHERE id = ?").run(id);
  },
  /** the Mentat, if one is named, can sign in and is of the hidden core; otherwise nobody */
  mentat: () => db.prepare(`SELECT * FROM users WHERE mentat = 1 AND active = 1 AND ${IN_CORE} ORDER BY id LIMIT 1`).get() ?? null,
  setPassword: (id, passwordHash) =>
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, id),
  setName: (id, name) => db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name, id),
  /** the screen name a member signs in with and is tagged by */
  setUsername: (id, username) => db.prepare("UPDATE users SET username = ? WHERE id = ?").run(username, id),
  /** the role a member has, in its keeper's words, or none */
  setTitle: (id, title) => db.prepare("UPDATE users SET title = ? WHERE id = ?").run(title || null, id),
  /** what the admins have noted of a member, where their line in the log is changed: "" where nothing has been */
  notes: (id) => db.prepare("SELECT body FROM member_notes WHERE user_id = ?").get(id)?.body ?? "",
  setNotes: (id, body, by = null) =>
    db
      .prepare(
        `INSERT INTO member_notes (user_id, body, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET body = excluded.body, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      )
      .run(id, body, by, now()),
  /** how the pages look to this member: "night" or "paper" */
  setTheme: (id, theme) => db.prepare("UPDATE users SET theme = ? WHERE id = ?").run(theme, id),
  /** what a member is told of on their devices, as the keys of src/push.mjs */
  setNotify: (id, keys) => db.prepare("UPDATE users SET notify = ? WHERE id = ?").run(keys.join(" "), id),
  setActive: (id, active) =>
    db.prepare("UPDATE users SET active = ? WHERE id = ?").run(active ? 1 : 0, id),
  /** "admin" or "member"; only the server's own tools change it, never a page of the forum */
  setRole: (id, role) =>
    role === "admin"
      ? // an admin is of the hidden core, and stays of it if made a member again
        db.prepare("UPDATE users SET role = 'admin', shell = 'core' WHERE id = ?").run(id)
      : db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id),
  /** what a member may do besides what any member may: the keys of their permissions, or none of them */
  setPermissions: (id, keys) =>
    db.prepare("UPDATE users SET permissions = ? WHERE id = ?").run(keys.join(" "), id),
};

/*
 * What has been done to members, kept so that the admins can see it
 * afterwards. `action` is one of: added, password, removed, restored,
 * permissions, role, main, renamed, signed-out; and, for those who are invited and
 * are not members yet, invite-added, invite-link, invite-text, invite-texts
 * and invite-removed, with their name as the detail and no member. `by` is
 * the member who did it, or nothing for what was done from the server
 * itself.
 */
export const adminLog = {
  record: ({ by = null, action, member = null, detail = null }) =>
    db
      .prepare("INSERT INTO admin_log (at, by_id, action, member_id, detail) VALUES (?, ?, ?, ?, ?)")
      .run(now(), by, action, member, detail),
  /** the latest first, each with the names of who did it and to whom */
  latest: (limit = 100) =>
    db
      .prepare(
        `SELECT admin_log.id, admin_log.at, admin_log.action, admin_log.detail,
                admin_log.by_id, by_user.name AS by_name, by_user.username AS by_username,
                admin_log.member_id, member.name AS member_name, member.username AS member_username
         FROM admin_log
         LEFT JOIN users AS by_user ON by_user.id = admin_log.by_id
         LEFT JOIN users AS member ON member.id = admin_log.member_id
         ORDER BY admin_log.id DESC LIMIT ?`
      )
      .all(limit),
};

/* ----------------------------------------------------------------- posts */

/* a post with its author, how much has been said about it, and, for a
   commentary, enough of the post it answers to name it */
const POST = `
  SELECT
    posts.*,
    users.name AS author_name,
    users.username AS author_username,
    parent.title AS parent_title,
    parent.status AS parent_status,
    substr(parent.body, 1, 240) AS parent_opening,
    (SELECT COUNT(*) FROM notes
      WHERE notes.post_id = posts.id AND notes.removed_at IS NULL AND notes.parent_id IS NULL)
      AS note_count,
    (SELECT COUNT(*) FROM notes
      WHERE notes.post_id = posts.id AND notes.removed_at IS NULL AND notes.parent_id IS NOT NULL)
      AS reply_count,
    (SELECT COUNT(*) FROM posts AS answer
      WHERE answer.parent_id = posts.id AND answer.status = 'published')
      AS commentary_count,
    (SELECT MAX(n) FROM revisions WHERE revisions.post_id = posts.id) AS version,
    (SELECT created_at FROM revisions WHERE revisions.post_id = posts.id ORDER BY n DESC LIMIT 1)
      AS revised_at,
    (posts.status = 'published' AND posts.kind = 'writing' AND posts.hand IS NULL AND posts.author_id = ${MAIN_ADMIN}) AS canon
  FROM posts
  JOIN users ON users.id = posts.author_id
  LEFT JOIN posts AS parent ON parent.id = posts.parent_id
`;

const NEWEST_FIRST = "ORDER BY posts.published_at DESC, posts.id DESC";

export const posts = {
  byId: (id) => db.prepare(`${POST} WHERE posts.id = ?`).get(id),
  /** the published article of this name, the earliest if several share it */
  byTitle: (title) =>
    db
      .prepare(
        `SELECT id, title FROM posts WHERE status = 'published' AND title = ? COLLATE NOCASE
         ORDER BY published_at, id LIMIT 1`
      )
      .get(title),
  /**
   * Every piece there is, written here or made elsewhere, for the list they are kept track of in,
   * in the order their keeper has put them in. With `own`, what is not published is left out
   * unless it is that member's: the rest of it is for those who edit.
   */
  ledger: ({ own = null } = {}) =>
    db
      .prepare(
        `${POST} WHERE (posts.status = 'published' OR ? IS NULL OR posts.author_id = ?)
         ORDER BY posts.position, posts.id DESC`
      )
      .all(own, own),
  /** what has been published in answer to a post, oldest first */
  commentaries: (id) =>
    db
      .prepare(
        `${POST} WHERE posts.parent_id = ? AND posts.status = 'published'
         ORDER BY posts.published_at, posts.id`
      )
      .all(id),
  /** the published posts whose text links to this one */
  linkedFrom: (id) =>
    db
      .prepare(
        `${POST} JOIN links ON links.from_post = posts.id
         WHERE links.to_post = ? AND posts.status = 'published' ${NEWEST_FIRST}`
      )
      .all(id),
  byAuthor: (authorId) =>
    db.prepare(`${POST} WHERE posts.author_id = ? AND posts.status = 'published' ${NEWEST_FIRST}`).all(authorId),
  /**
   * The canon: what the main admin has published as their own, in the order it was. A piece with
   * a letter after its title is someone else's, which the main admin has only put here for them.
   */
  canon: () =>
    db
      .prepare(
        `${POST} WHERE posts.status = 'published' AND posts.kind = 'writing' AND posts.hand IS NULL
           AND posts.author_id = ${MAIN_ADMIN}
         ORDER BY posts.published_at, posts.id`
      )
      .all(),
  /**
   * What is meant for those outside: the pieces written here that are published and marked
   * Missionaria, in the order their keeper has put them in. These are what would be sent to the
   * landing page (src/outer.mjs).
   */
  outward: () =>
    db
      .prepare(
        `${POST} WHERE posts.status = 'published' AND posts.kind = 'writing' AND posts.missionaria = 1
           AND posts.parent_id IS NULL
         ORDER BY posts.position, posts.id DESC`
      )
      .all(),
  /** whose the works are, each name once as it was first written, to be offered when another of theirs is added */
  creators: () =>
    db
      .prepare(
        `SELECT MIN(creator) AS name FROM posts WHERE kind = 'work' AND creator IS NOT NULL
         GROUP BY creator COLLATE NOCASE ORDER BY creator COLLATE NOCASE`
      )
      .all()
      .map((row) => row.name),
  /**
   * The essay the corpus is drawn around: the one that was chosen, while it
   * is still published; failing that the earliest article of the canon, and
   * failing that the earliest article there is.
   */
  centre: () =>
    db
      .prepare(
        `SELECT posts.id, posts.title FROM posts
         WHERE posts.status = 'published' AND posts.kind = 'writing' AND posts.title IS NOT NULL
         ORDER BY posts.id = COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'corpus_centre'), 0) DESC,
                  posts.parent_id IS NOT NULL, posts.author_id = ${MAIN_ADMIN} DESC, posts.published_at, posts.id
         LIMIT 1`
      )
      .get() ?? null,
  /**
   * The piece that is pinned: it heads its layer in the list of every piece, and is the one
   * the corpus is drawn around once it is published. Null where none is pinned, or where the one
   * that was is no longer there.
   */
  pinned() {
    const id = Number(settings.get("corpus_centre")) || 0;
    const post = id ? posts.byId(id) : null;
    return post && post.kind === "writing" && !post.parent_id ? post : null;
  },
  /** pins a piece, in place of whichever was; with nothing, no piece is pinned and the corpus finds its own centre */
  pin: (id = null) => settings.set("corpus_centre", id ?? ""),
  /** the titles that can be linked to by name, newest first */
  titles: (limit = 500) =>
    db
      .prepare(
        `SELECT title FROM posts WHERE status = 'published' AND title IS NOT NULL
         GROUP BY title COLLATE NOCASE ORDER BY MAX(published_at) DESC LIMIT ?`
      )
      .all(limit)
      .map((row) => row.title),
  /**
   * With `parentId`, a commentary on that post; with `work`, a work, of which that says the rest.
   * `stage` is how far along it is, which is what is said of it until it is published. It goes
   * to the foot of its table in the list of every piece, under what is there already, where its
   * keeper finds it and moves it from. A work is of the foundations; what is written here is of
   * the apocrypha unless `layer` says it is of the foundations.
   */
  create({ authorId, title, body, status, stage = "in-progress", parentId = null, work = null, layer = null }) {
    const at = now();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO posts (author_id, parent_id, title, body, status, stage, position, created_at, published_at, updated_at,
                            kind, creator, medium, link, more_links, layer)
         VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM posts), ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        authorId,
        parentId,
        title,
        body,
        status,
        stage,
        at,
        status === "published" ? at : null,
        at,
        work ? "work" : "writing",
        work?.creator || null,
        work?.medium || null,
        work?.link || null,
        work?.moreLinks || null,
        work || layer === "foundations" ? "foundations" : "apocrypha"
      );
    return Number(lastInsertRowid);
  },
  /**
   * What is said of a work besides its title and its annotation; when it was made is not said, of a work or of
   * anything. `creator` is whose it is, several names with "; " between them where it has several authors.
   * `moreLinks` is where else it is to be found, an address to a line: a form that does not ask says nothing of
   * them (undefined), and those that are kept stay.
   */
  describe(id, { creator, medium, link, moreLinks }) {
    db.prepare("UPDATE posts SET creator = ?, medium = ?, link = ? WHERE id = ? AND kind = 'work'").run(creator || null, medium || null, link || null, id);
    if (moreLinks !== undefined) db.prepare("UPDATE posts SET more_links = ? WHERE id = ? AND kind = 'work'").run(moreLinks || null, id);
  },
  /** the text of a work that is kept here, typed in where the work is added: nothing, for a work that is only pointed to */
  setWorkText: (id, text) => db.prepare("UPDATE posts SET work_text = ? WHERE id = ? AND kind = 'work'").run(text || null, id),
  /**
   * Who a piece is waiting to be reviewed by, as it was typed. It is kept when the piece stops
   * waiting, and is there again if it waits again.
   */
  setReviewer: (id, name) => db.prepare("UPDATE posts SET reviewer = ? WHERE id = ?").run(name || null, id),
  /**
   * How a piece's title is marked in the list of every piece: struck through, highlighted, both or
   * neither. Only what is said is changed, and nothing else of the piece is, not even when it was last saved.
   */
  mark(id, { struck, highlit } = {}) {
    if (struck !== undefined) db.prepare("UPDATE posts SET struck = ? WHERE id = ?").run(struck ? 1 : 0, id);
    if (highlit !== undefined) db.prepare("UPDATE posts SET highlit = ? WHERE id = ?").run(highlit ? 1 : 0, id);
  },
  /** the few words its keeper notes of a piece in the list of every piece, as they were typed */
  setNote: (id, note) => db.prepare("UPDATE posts SET note = ? WHERE id = ?").run(note || null, id),
  /**
   * What those who keep the corpus say of a piece, which is theirs alone to say: the few words
   * that open under its title on the corpus, whether it shows and tells, whether it is for the
   * wider public, whether a work is one of the founding texts and where it stands in the order
   * they are read in (`reading`, a number, or null for nowhere), and for a piece written here the
   * letter set after its title. Only what is
   * given is changed: whatever a form does not ask for stays as it was kept, so that a field
   * taken off a form takes nothing with it. How a title is coloured is not said: one that shows
   * and tells is the lighter green, by that alone. `layer` is which of the two layers a piece
   * written here is of; a work made elsewhere is of the foundations whatever is said.
   */
  curate(id, { annotation, showTell, missionaria, foundational, reading, hand, layer } = {}) {
    const said = [
      annotation !== undefined && ["annotation", annotation || null],
      showTell !== undefined && ["show_tell", showTell ? 1 : 0],
      missionaria !== undefined && ["missionaria", missionaria ? 1 : 0],
      foundational !== undefined && ["foundational", foundational ? 1 : 0],
      reading !== undefined && ["reading", reading || null],
      hand !== undefined && ["hand", hand || null],
    ].filter(Boolean);
    if (said.length > 0)
      db.prepare(`UPDATE posts SET ${said.map(([column]) => `${column} = ?`).join(", ")} WHERE id = ?`).run(...said.map(([, value]) => value), id);
    if (layer !== undefined)
      db.prepare("UPDATE posts SET layer = ? WHERE id = ? AND kind = 'writing'").run(layer === "foundations" ? "foundations" : "apocrypha", id);
  },
  /**
   * The first publication date is kept if a post is unpublished and published again. With no
   * `stage`, how far along it was said to be is left as it was.
   */
  update(id, { title, body, status, stage = null }) {
    const at = now();
    // a stage that is said here is one of the four that are kept as themselves: a piece that waited for review waits no longer
    db.prepare(
      `UPDATE posts SET title = ?, body = ?, status = ?, stage = COALESCE(?, stage), review = CASE WHEN ? IS NULL THEN review ELSE 0 END,
         updated_at = ?,
         published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END
       WHERE id = ?`
    ).run(title, body, status, stage, stage, at, status, at, id);
  },
  /**
   * Says how far along a piece is, and changes nothing else of it. One that needs review is kept
   * as drafted, with the mark that says it waits to be read (see status.mjs).
   */
  setStage(id, stage) {
    const waits = stage === "needs-review";
    db.prepare("UPDATE posts SET stage = ?, review = ?, updated_at = ? WHERE id = ?").run(waits ? "drafted" : stage, waits ? 1 : 0, now(), id);
  },
  /**
   * Publishes a piece, or takes it back, and changes nothing else of it: how far along it was
   * said to be stays as it was. The first publication date is kept if it is published again.
   */
  setPublished(id, published) {
    const at = now();
    const status = published ? "published" : "draft";
    db.prepare(
      `UPDATE posts SET status = ?, updated_at = ?,
         published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, ?) ELSE published_at END
       WHERE id = ?`
    ).run(status, at, status, at, id);
  },
  /** puts pieces in the order given, in the list of every piece: `ids` are those of one of its tables, the first first */
  arrange(ids) {
    const set = db.prepare("UPDATE posts SET position = ? WHERE id = ?");
    transaction(() => ids.forEach((id, i) => set.run(i + 1, id)));
  },
  /** where each piece's title stands on the corpus: `places` are { id, x, y }, measured from the essay in the middle */
  place(places) {
    const set = db.prepare("UPDATE posts SET corpus_x = ?, corpus_y = ? WHERE id = ?");
    transaction(() => places.forEach(({ id, x, y }) => set.run(x, y, id)));
  },
  /**
   * The shape each title is given on the corpus: `shapes` are { id, w }, `w` how many letters to
   * the line it is set with there, or null for one that is to be broken as every title is.
   */
  shape(shapes) {
    const set = db.prepare("UPDATE posts SET corpus_w = ? WHERE id = ?");
    transaction(() => shapes.forEach(({ id, w }) => set.run(w, id)));
  },
  /**
   * Moves a piece written here to the foundations, where it is a work as any added there is: it
   * goes to the foot of their table, and what a work has said of it (whose it is, what type of
   * thing, its notes, where it is found) begins with nothing said. A work holds a PDF or a link
   * and no text, so the text the piece had is no longer its own: it is put by, whole, in
   * `text_before`, and shown nowhere. Nothing else that is kept of the piece is touched, the
   * letter after its title among the rest, which a work does not show. It is not moved back.
   */
  toFoundations(id) {
    const at = now();
    db.prepare(
      `UPDATE posts SET kind = 'work', layer = 'foundations', text_before = body, body = '', moved_at = ?, updated_at = ?,
         position = (SELECT COALESCE(MAX(position), 0) + 1 FROM posts)
       WHERE id = ? AND kind = 'writing'`
    ).run(at, at, id);
  },
  /** lets every title go back to where the corpus would set it by itself, and to the shape it would have there */
  unplace: () => db.exec("UPDATE posts SET corpus_x = NULL, corpus_y = NULL, corpus_w = NULL"),
  remove: (id) => db.prepare("DELETE FROM posts WHERE id = ?").run(id),
};

/* ---------------------------------------------------- internal comments */

const REMARK = `
  SELECT post_comments.*, users.name AS author_name, users.username AS author_username
  FROM post_comments LEFT JOIN users ON users.id = post_comments.user_id
`;

/** what those who edit say to one another about a piece, where it is edited: no member reads it */
export const remarks = {
  add: ({ postId, userId, quote = null, body }) =>
    Number(
      db
        .prepare("INSERT INTO post_comments (post_id, user_id, quote, body, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(postId, userId, quote || null, body, now()).lastInsertRowid
    ),
  byId: (id) => db.prepare(`${REMARK} WHERE post_comments.id = ? AND post_comments.removed_at IS NULL`).get(id),
  /** those of a piece, in the order they were made */
  byPost: (postId) =>
    db.prepare(`${REMARK} WHERE post_comments.post_id = ? AND post_comments.removed_at IS NULL ORDER BY post_comments.id`).all(postId),
  /** those of a piece that have not been dealt with, in the order they were made */
  openOf: (postId) =>
    db
      .prepare(
        `${REMARK} WHERE post_comments.post_id = ? AND post_comments.removed_at IS NULL AND post_comments.resolved_at IS NULL
         ORDER BY post_comments.id`
      )
      .all(postId),
  /** every one that has not been dealt with, of whatever piece, in the order they were made: what the list of every piece flags */
  open: () =>
    db.prepare(`${REMARK} WHERE post_comments.removed_at IS NULL AND post_comments.resolved_at IS NULL ORDER BY post_comments.id`).all(),
  /** marks one as dealt with, or as open again */
  resolve: (id, by) =>
    db
      .prepare("UPDATE post_comments SET resolved_at = ?, resolved_by = ? WHERE id = ?")
      .run(by ? now() : null, by || null, id),
  /**
   * Marks as dealt with everything said of a piece that is not yet: those comments are one
   * thread, and are resolved together, at one moment, which is what afterwards says they belong
   * together.
   */
  resolveThread: (postId, by) =>
    db
      .prepare("UPDATE post_comments SET resolved_at = ?, resolved_by = ? WHERE post_id = ? AND resolved_at IS NULL AND removed_at IS NULL")
      .run(now(), by, postId),
  /** opens again the thread a comment was resolved with: every comment of its piece that was dealt with at the moment it was */
  reopenThread: (id) =>
    db
      .prepare(
        `UPDATE post_comments SET resolved_at = NULL, resolved_by = NULL
         WHERE post_id = (SELECT post_id FROM post_comments WHERE id = ?)
           AND resolved_at = (SELECT resolved_at FROM post_comments WHERE id = ?)`
      )
      .run(id, id),
  /** every one there is, of whatever piece, dealt with or not, in the order they were made: what the list of every piece shows of each */
  all: () => db.prepare(`${REMARK} WHERE post_comments.removed_at IS NULL ORDER BY post_comments.id`).all(),
  /** says a comment again in other words, which only whoever made it does; what it said until then is kept with it, and when it was said */
  reword(id, body) {
    const was = db.prepare("SELECT body, created_at, edited_at, said_before FROM post_comments WHERE id = ?").get(id);
    if (!was) return;
    const before = [...JSON.parse(was.said_before || "[]"), { body: was.body, at: was.edited_at || was.created_at }];
    db.prepare("UPDATE post_comments SET body = ?, edited_at = ?, said_before = ? WHERE id = ?").run(body, now(), JSON.stringify(before), id);
  },
  /** one taken away is kept, hidden, with who took it away and when */
  remove: (id, by) => db.prepare("UPDATE post_comments SET removed_at = ?, removed_by = ? WHERE id = ?").run(now(), by, id),
};

/* ---------------------------------------------------------- the outer site */

const OUTER_VERSION = `
  SELECT outer_versions.*, users.name AS author_name, users.username AS author_username
  FROM outer_versions LEFT JOIN users ON users.id = outer_versions.user_id
`;
const OUTER_NOTE = `
  SELECT outer_notes.*, users.name AS author_name, users.username AS author_username, settler.name AS settler_name
  FROM outer_notes LEFT JOIN users ON users.id = outer_notes.user_id LEFT JOIN users AS settler ON settler.id = outer_notes.settled_by
`;
const withDoc = (version) => (version ? { ...version, doc: JSON.parse(version.doc) } : null);

/*
 * The landing page as it is drafted here (src/outer-draft.mjs): its versions, each the whole
 * draft, and what is said of it. A version is added and never changed.
 */
export const outerDraft = {
  /** the draft as it stands: its latest version, with the document itself as `doc`; nothing, before there is one */
  latest: () => withDoc(db.prepare(`${OUTER_VERSION} ORDER BY n DESC LIMIT 1`).get()),
  get: (n) => withDoc(db.prepare(`${OUTER_VERSION} WHERE n = ?`).get(n)),
  /** every version, newest first, without the documents */
  list: () =>
    db
      .prepare(
        `SELECT v.id, v.n, v.summary, v.user_id, v.made_by, v.base, v.created_at, v.published_at, users.name AS author_name
         FROM outer_versions AS v LEFT JOIN users ON users.id = v.user_id ORDER BY v.n DESC`
      )
      .all(),
  /**
   * Keeps a document as the next version, and says which number it was given. `userId` is the
   * member who made it, or `madeBy` what did, where nobody was at the page.
   */
  save({ doc, summary, userId = null, madeBy = null, base = null }) {
    const n = db.prepare("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM outer_versions").get().n;
    db.prepare("INSERT INTO outer_versions (n, doc, summary, user_id, made_by, base, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      n,
      JSON.stringify(doc),
      summary,
      userId,
      madeBy,
      base,
      now()
    );
    return n;
  },
  /** the version said to be what the landing page shows: the one most lately said to be */
  published: () => withDoc(db.prepare(`${OUTER_VERSION} WHERE published_at IS NOT NULL ORDER BY published_at DESC, n DESC LIMIT 1`).get()),
  /** says a version is what the landing page shows, as of now */
  publish: (n, by = null) => db.prepare("UPDATE outer_versions SET published_at = ?, published_by = ? WHERE n = ?").run(now(), by, n),

  notes: {
    add: ({ blockKey = null, kind, action = null, body, proposed = null, proposedKind = null, quoted = null, version = null, userId }) =>
      Number(
        db
          .prepare(
            `INSERT INTO outer_notes (block_key, kind, action, body, proposed, proposed_kind, quoted, version, user_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(blockKey, kind, action, body, proposed, proposedKind, quoted, version, userId, now()).lastInsertRowid
      ),
    byId: (id) => db.prepare(`${OUTER_NOTE} WHERE outer_notes.id = ? AND outer_notes.removed_at IS NULL`).get(id),
    /** every one there is, dealt with or not, in the order they were made */
    all: () => db.prepare(`${OUTER_NOTE} WHERE outer_notes.removed_at IS NULL ORDER BY outer_notes.id`).all(),
    /** those not yet dealt with, in the order they were made */
    open: () => db.prepare(`${OUTER_NOTE} WHERE outer_notes.removed_at IS NULL AND outer_notes.settled_at IS NULL ORDER BY outer_notes.id`).all(),
    /** deals with one: it is resolved, or, a suggestion, taken up (in the version that made) or turned down */
    settle: (id, { outcome, by, version = null }) =>
      db.prepare("UPDATE outer_notes SET settled_at = ?, settled_by = ?, outcome = ?, settled_version = ? WHERE id = ?").run(now(), by, outcome, version, id),
    /** opens one again that was resolved or turned down */
    reopen: (id) => db.prepare("UPDATE outer_notes SET settled_at = NULL, settled_by = NULL, outcome = NULL, settled_version = NULL WHERE id = ?").run(id),
    /** one taken away is kept, hidden, with who took it away and when */
    remove: (id, by) => db.prepare("UPDATE outer_notes SET removed_at = ?, removed_by = ? WHERE id = ?").run(now(), by, id),
  },
};

/* -------------------------------------------------------------- versions */

const REVISION = `
  SELECT revisions.*, users.name AS editor_name, users.username AS editor_username
  FROM revisions JOIN users ON users.id = revisions.user_id
`;

export const revisions = {
  latest: (postId) => db.prepare(`${REVISION} WHERE post_id = ? ORDER BY n DESC LIMIT 1`).get(postId),
  get: (postId, n) => db.prepare(`${REVISION} WHERE post_id = ? AND n = ?`).get(postId, n),
  /** every version of a post, newest first */
  list: (postId) => db.prepare(`${REVISION} WHERE post_id = ? ORDER BY n DESC`).all(postId),
  /** keeps a wording as the post's next version, and says which number it was given */
  add({ postId, title, body, summary = null, userId, added = null, removed = null }) {
    const n = db.prepare("SELECT COALESCE(MAX(n), 0) + 1 AS n FROM revisions WHERE post_id = ?").get(postId).n;
    db.prepare(
      `INSERT INTO revisions (post_id, n, title, body, summary, user_id, added, removed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(postId, n, title, body, summary, userId, added, removed, now());
    return n;
  },
};

/* ---------------------------------------------- margin notes and replies */

export const notes = {
  byId: (id) => db.prepare("SELECT * FROM notes WHERE id = ?").get(id),
  /**
   * A post's notes as threads, oldest first: each note with the replies made
   * to it, and each of them with its earlier wordings if it has been edited.
   * Removed notes and replies are left out, except that a removed note which
   * still has replies keeps its place, emptied, so they have something to
   * hang from.
   */
  threads(postId) {
    const rows = db
      .prepare(
        `SELECT notes.*, users.name AS author_name, users.username AS author_username FROM notes
         JOIN users ON users.id = notes.user_id
         WHERE post_id = ? ORDER BY notes.created_at, notes.id`
      )
      .all(postId);
    const earlier = new Map();
    const wordings = db
      .prepare(
        `SELECT note_revisions.note_id, note_revisions.body, note_revisions.created_at
         FROM note_revisions JOIN notes ON notes.id = note_revisions.note_id
         WHERE notes.post_id = ? ORDER BY note_revisions.id`
      )
      .all(postId);
    for (const { note_id, ...wording } of wordings) {
      if (!earlier.has(note_id)) earlier.set(note_id, []);
      earlier.get(note_id).push(wording);
    }
    const threads = new Map();
    for (const row of rows) {
      if (row.parent_id !== null) continue;
      const removed = Boolean(row.removed_at);
      threads.set(
        row.id,
        removed
          ? { ...row, body: "", quote: null, removed, earlier: [], replies: [] }
          : { ...row, removed, earlier: earlier.get(row.id) || [], replies: [] }
      );
    }
    for (const row of rows) {
      if (row.parent_id !== null && !row.removed_at)
        threads.get(row.parent_id)?.replies.push({ ...row, earlier: earlier.get(row.id) || [] });
    }
    return [...threads.values()].filter((note) => !note.removed || note.replies.length > 0);
  },
  /**
   * With `parentId`, a reply to that note; without, a note on the post itself.
   * `version` is the version of the post it was made on.
   */
  create({ postId, userId, body, quote = null, quotePos = null, parentId = null, version = null }) {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO notes (post_id, user_id, parent_id, body, quote, quote_pos, version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(postId, userId, parentId, body, quote, quotePos, version, now());
    return Number(lastInsertRowid);
  },
  /** rewords a note, keeping what it said before */
  reword(note, body) {
    db.prepare("INSERT INTO note_revisions (note_id, body, created_at) VALUES (?, ?, ?)").run(
      note.id,
      note.body,
      note.edited_at || note.created_at
    );
    db.prepare("UPDATE notes SET body = ?, edited_at = ? WHERE id = ?").run(body, now(), note.id);
  },
  /** removed notes are kept, hidden, with who removed them and when */
  remove: (id, removedBy) =>
    db.prepare("UPDATE notes SET removed_at = ?, removed_by = ? WHERE id = ?").run(now(), removedBy, id),
  /** a member's latest notes and replies on what is published, with where each was made */
  byUser: (userId, limit = 30) =>
    db
      .prepare(
        `SELECT notes.*, posts.title AS post_title, substr(posts.body, 1, 240) AS post_opening
         FROM notes JOIN posts ON posts.id = notes.post_id
         WHERE notes.user_id = ? AND notes.removed_at IS NULL AND posts.status = 'published'
         ORDER BY notes.created_at DESC, notes.id DESC LIMIT ?`
      )
      .all(userId, limit),
};

/* ----------------------------------------------------------------- links */

export const links = {
  /** every post's text, or only those that may need indexing again when post `id` changes */
  sources: (id = null) =>
    db
      .prepare("SELECT id, body FROM posts WHERE ? IS NULL OR id = ? OR body LIKE '%[[%'")
      .all(id, id),
  /** records what one post links to, in place of what was recorded before */
  replace(fromPost, toPosts) {
    db.prepare("DELETE FROM links WHERE from_post = ?").run(fromPost);
    const add = db.prepare(
      "INSERT OR IGNORE INTO links (from_post, to_post) SELECT ?, id FROM posts WHERE id = ? AND id <> ?"
    );
    for (const toPost of toPosts) add.run(fromPost, toPost, fromPost);
  },
};

/* ------------------------------------------------------------------ tags */

/* a tag counts while the post it is in is published and its note still stands */
const STANDING = `
  FROM mentions
  JOIN posts ON posts.id = mentions.post_id
  LEFT JOIN notes ON notes.id = mentions.note_id
  WHERE posts.status = 'published' AND (mentions.note_id IS NULL OR notes.removed_at IS NULL)
`;

export const mentions = {
  /**
   * Makes the tags in one place exactly `userIds`, keeping the date of those
   * already there. The place is a note or reply, or with no `noteId` the
   * post's own text. Gives back who was not tagged there before.
   */
  set({ postId, noteId = null, byUserId, userIds }) {
    const wanted = new Set(userIds);
    const rows = db.prepare("SELECT id, user_id FROM mentions WHERE post_id = ? AND note_id IS ?").all(postId, noteId);
    for (const row of rows) {
      if (wanted.has(row.user_id)) wanted.delete(row.user_id);
      else db.prepare("DELETE FROM mentions WHERE id = ?").run(row.id);
    }
    const add = db.prepare(
      "INSERT INTO mentions (user_id, by_user_id, post_id, note_id, created_at) VALUES (?, ?, ?, ?, ?)"
    );
    for (const userId of wanted) add.run(userId, byUserId, postId, noteId, now());
    // those tagged here for the first time
    return [...wanted];
  },
  /** where a member has been tagged, newest first */
  forUser: (userId, limit = 30) =>
    db
      .prepare(
        `SELECT mentions.*, by.name AS by_name, by.username AS by_username,
                posts.title AS post_title, substr(posts.body, 1, 240) AS post_opening,
                notes.parent_id AS note_parent_id, notes.body AS note_body
         ${STANDING.replace("WHERE", "JOIN users AS by ON by.id = mentions.by_user_id WHERE")}
           AND mentions.user_id = ?
         ORDER BY mentions.created_at DESC, mentions.id DESC LIMIT ?`
      )
      .all(userId, limit),
  /** how many of those the member has not yet looked at */
  unseenCount: (userId) =>
    db
      .prepare(
        `SELECT COUNT(*) AS n ${STANDING} AND mentions.user_id = ?
           AND mentions.created_at > COALESCE((SELECT mentions_seen_at FROM users WHERE id = ?), '')`
      )
      .get(userId, userId).n,
  markSeen: (userId) => db.prepare("UPDATE users SET mentions_seen_at = ? WHERE id = ?").run(now(), userId),
};

/* ---------------------------------------------------- pictures, drawings */

export const media = {
  byName: (name) => db.prepare("SELECT * FROM media WHERE name = ?").get(name),
  count: () => db.prepare("SELECT COUNT(*) AS n FROM media").get().n,
  create({ name, userId, type, bytes, original = null }) {
    db.prepare(
      "INSERT INTO media (name, user_id, type, bytes, original, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(name, userId, type, bytes, original, now());
  },
};

/* the documents sent up to stand where a work's link would (see papers.mjs) */
export const documents = {
  byName: (name) => db.prepare("SELECT * FROM documents WHERE name = ?").get(name),
  create({ name, userId, bytes, original = null }) {
    db.prepare("INSERT INTO documents (name, user_id, bytes, original, created_at) VALUES (?, ?, ?, ?, ?)").run(name, userId, bytes, original, now());
  },
  /** what a document is called for those who open it; nothing, and it goes by its work's title */
  entitle: (name, title) => db.prepare("UPDATE documents SET title = ? WHERE name = ?").run(title || null, name),
  /** the title of the work whose link is a document's address, if a work points at it */
  workTitle: (address) => db.prepare("SELECT title FROM posts WHERE kind = 'work' AND link = ? ORDER BY id LIMIT 1").get(address)?.title ?? null,
};

export const drawings = {
  get: (hash) => db.prepare("SELECT * FROM drawings WHERE hash = ?").get(hash),
  put({ hash, svg = null, width = null, height = null, error = null }) {
    db.prepare(
      "INSERT OR REPLACE INTO drawings (hash, svg, width, height, error, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(hash, svg, width, height, error, now());
  },
};

/* ----------------------------------------------- the graph's raw material */

export const activity = {
  /** what is published; with `drafts`, the works that are not are among them as well, for those who keep the corpus */
  posts: (drafts = false) =>
    db
      .prepare(
        `SELECT posts.id, posts.title, substr(posts.body, 1, 240) AS opening, posts.author_id,
                posts.published_at,
                (posts.kind = 'writing' AND posts.hand IS NULL AND posts.author_id = ${MAIN_ADMIN}) AS canon,
                posts.kind, posts.layer, posts.status, posts.creator, posts.medium, posts.position, posts.corpus_x, posts.corpus_y, posts.corpus_w,
                -- what opens under a title on the corpus: of a work, its annotations, which are its text
                CASE WHEN posts.kind = 'work' THEN posts.body ELSE posts.annotation END AS annotation,
                posts.show_tell, posts.tone, posts.hand, posts.foundational, posts.reading,
                CASE WHEN parent.status = 'published' THEN posts.parent_id END AS parent_id,
                (SELECT COUNT(*) FROM notes WHERE notes.post_id = posts.id AND notes.removed_at IS NULL)
                  AS said
         FROM posts LEFT JOIN posts AS parent ON parent.id = posts.parent_id
         WHERE posts.status = 'published' OR (? = 1 AND posts.kind = 'work') ORDER BY posts.published_at, posts.id`
      )
      .all(drafts ? 1 : 0),
  links: () =>
    db
      .prepare(
        `SELECT from_post, to_post FROM links
         JOIN posts AS a ON a.id = from_post JOIN posts AS b ON b.id = to_post
         WHERE a.status = 'published' AND b.status = 'published' ORDER BY from_post, to_post`
      )
      .all(),
  /** how many notes and replies each member has made on each published post */
  notes: () =>
    db
      .prepare(
        `SELECT notes.user_id, notes.post_id, COUNT(*) AS n
         FROM notes JOIN posts ON posts.id = notes.post_id
         WHERE notes.removed_at IS NULL AND posts.status = 'published'
         GROUP BY notes.user_id, notes.post_id ORDER BY notes.user_id, notes.post_id`
      )
      .all(),
  /** who has replied to whose notes, and how often */
  replies: () =>
    db
      .prepare(
        `SELECT reply.user_id AS from_user, note.user_id AS to_user, COUNT(*) AS n
         FROM notes AS reply
         JOIN notes AS note ON note.id = reply.parent_id
         JOIN posts ON posts.id = reply.post_id
         WHERE reply.removed_at IS NULL AND note.removed_at IS NULL AND posts.status = 'published'
           AND reply.user_id <> note.user_id
         GROUP BY reply.user_id, note.user_id ORDER BY reply.user_id, note.user_id`
      )
      .all(),
  /** who has tagged whom, and how often */
  tags: () =>
    db
      .prepare(
        `SELECT mentions.by_user_id AS from_user, mentions.user_id AS to_user, COUNT(*) AS n
         ${STANDING} AND mentions.by_user_id <> mentions.user_id
         GROUP BY mentions.by_user_id, mentions.user_id ORDER BY mentions.by_user_id, mentions.user_id`
      )
      .all(),
  people: () => db.prepare(`SELECT id, username, name, id = ${MAIN_ADMIN} AS main FROM users ORDER BY id`).all(),
};
