/*
 * The corpus and what it is made of besides the writing: its claims, the
 * drawing of the foundations, where each title stands on it and the shape it
 * has there, the works themselves, and what the admins change of all that
 * where it stands (Editor Mode).
 */

import { csrfMatches } from "./auth.mjs";
import { config } from "./config.mjs";
import { asBullets, claimSources, claimsOf, withClaims } from "./claims.mjs";
import { posts, users } from "./db.mjs";
import { admin, field, form, isAdmin, may, member, publisher } from "./gate.mjs";
import { FURTHEST, layout, measured, NARROWEST, scatter, WIDEST } from "./graph.mjs";
import { HttpError, readBody, redirect, send, sendJson, wantsJson } from "./http.mjs";
import { keepPaper, namePaper, paperOf, sendPaper } from "./papers.mjs";
import { corpusPage, drawnAs, nodeForm, workPage } from "./views-corpus.mjs";
import { graphData, neighbourhood, postSaved } from "./weave.mjs";
import { authorsOf, readCuration, readWork } from "./works.mjs";

// setting the corpus out takes a moment, so the latest drawings are kept while nothing has changed
const MOST_DRAWN = 24;
const drawn = new Map();

function setOut({ nodes, edges }, how) {
  const key = JSON.stringify([
    how.name,
    // whatever a node's place or the room it takes is worked out from
    nodes.map((node) => [node.id, node.kind, node.layer, node.label, node.weight, node.main, node.extent, node.showTell, Boolean(node.annotation), node.order, node.place, node.wrap, node.caps, node.foundational, node.reading]),
    edges,
  ]);
  let sheet = drawn.get(key);
  drawn.delete(key);
  sheet ||= how(nodes, edges);
  drawn.set(key, sheet);
  if (drawn.size > MOST_DRAWN) drawn.delete(drawn.keys().next().value);
  // the places are kept; what is said of each piece is as it now stands
  const now = new Map(nodes.map((node) => [node.id, node]));
  return { ...sheet, nodes: sheet.nodes.map((node) => ({ ...node, ...now.get(node.id) })) };
}

/** one layer of the whole corpus, on a sheet of its own: its titles all the way round the essay at the centre */
const ring = (nodes, edges) => scatter(nodes, edges, { ring: true });

/**
 * While a section is arranged, each of its titles is told where it would stand had none of them
 * been given a place: about the centre, half of them to the left of it and half to the right.
 * It is measured from the centre, as a place is. The page can set them all there at once, for
 * its keeper to begin from; nothing is kept by that until it is saved.
 */
function withHomes(nodes, { nodes: all, edges }) {
  const bare = scatter(all.map((node) => ({ ...node, place: null })), edges, { ring: true });
  const round1 = (value) => Math.round(value * 10) / 10;
  const homes = new Map(bare.nodes.map((node) => [node.id, { x: round1(node.x - bare.origin.x), y: round1(node.y - bare.origin.y) }]));
  return nodes.map((node) => ({ ...node, home: homes.get(node.id) }));
}

/**
 * The claims, as they stand at the head of the corpus: the bullets of the text of the Claims
 * piece, which is the piece pinned in Editorial. Nothing while no piece is pinned, or while it is
 * not published, unless it is being kept (`editing`): the admins see it as it is. Where the
 * text has no bullets yet, what was once kept as the claims in a box of their own stands in for
 * them (`borrowed`), until they are saved into the text.
 */
function claimed({ editing = false } = {}) {
  const post = posts.pinned();
  if (!post || (post.status !== "published" && !editing)) return null;
  const own = claimsOf(post.body);
  const kept = own.length === 0 ? asBullets(post.annotation) : "";
  return {
    id: post.id,
    published: post.status === "published",
    items: own.length > 0 ? own : claimsOf(kept),
    // each run of bullets as it is written, which is what is typed over in Editor Mode
    sources: own.length > 0 ? claimSources(post.body) : kept ? [kept] : [],
    base: post.updated_at,
    borrowed: own.length === 0 && Boolean(kept),
  };
}

/**
 * The apocrypha as they are listed on the corpus: what is written here and published, in the
 * order its keeper has put it in. The Claims piece is not among them: it has a section of its own.
 */
function feed() {
  const pinned = posts.pinned()?.id ?? null;
  return posts.ledger().filter((post) => post.status === "published" && post.kind !== "work" && post.layer === "apocrypha" && post.id !== pinned);
}

const REACHES = { 1: 1, 2: 2, 3: 3, all: Infinity };

/**
 * What a form says of a work, with what those who edit say of it besides. A
 * work is published as it is added: there is no one to look it over.
 */
function readSubmission(ctx) {
  const get = (name) => ctx.form.get(name);
  const work = readWork(get, { kept: (link) => Boolean(paperOf(link)), all: (name) => ctx.form.getAll(name) });
  const curation = may(ctx, "edit") ? readCuration(get, { work: true }) : null;
  return {
    values: { ...work.values, ...curation?.values },
    work: work.values,
    curation: curation?.values,
    error: work.error || curation?.error || null,
  };
}

/** what a form says the PDF of a work is to be called: only a form that asks says anything, and only of a PDF that is kept */
function nameItsPaper(ctx, link) {
  const called = ctx.form.get("paper_name");
  if (called != null && paperOf(link)) namePaper(link, called);
}

/** the form a work is added or changed with */
const workView = (ctx, extra = {}) =>
  // (the authors there are already, each by themselves: a work of several is kept as all of their names together)
  workPage({ session: ctx.session, creators: [...new Set(posts.creators().flatMap(authorsOf))], ...extra });

/** saves what a form says of a work that is already there, and publishes it if it was not */
export function saveWork(ctx, post) {
  const { values, work, curation, error } = readSubmission(ctx);
  const again = (code, message) => send(ctx.res, code, workView(ctx, { post, values, error: message }));
  if (error) return again(422, error);
  // as with any post: if someone has saved since this form was opened, say so rather than write over it
  const base = field(ctx, "base");
  if (base && base !== post.updated_at)
    return again(409, "This was changed while you were writing. What you wrote is still below; look at it as it now stands in another tab, then save again to put yours in its place.");
  // a work that was taken back is published again by being saved, and is then taken to be completed
  posts.update(post.id, { title: work.title, body: work.body, status: "published", stage: post.status === "published" ? null : "finished" });
  posts.describe(post.id, work);
  // the work's own text is changed only by a form that asks for it
  if (work.text !== undefined) posts.setWorkText(post.id, work.text);
  nameItsPaper(ctx, work.link);
  if (curation) posts.curate(post.id, curation);
  postSaved(post.id, { by: ctx.session.user.id });
  redirect(ctx.res, `/p/${post.id}`);
}

/** the form a work is changed with */
export const editWork = (ctx, post) => send(ctx.res, 200, workView(ctx, { post }));

/**
 * Where the titles were dragged to, as a form sends them: "p12:-340.5,88 p7:210,-40", each
 * measured from the essay in the middle. Only pieces that are published have a place, and one
 * dragged out of all reason is brought back within reach.
 */
function readPlaces(value) {
  const places = [];
  for (const word of String(value).split(/\s+/).filter(Boolean).slice(0, 5000)) {
    const found = /^p([1-9]\d{0,14}):(-?\d{1,5}(?:\.\d{1,2})?),(-?\d{1,5}(?:\.\d{1,2})?)$/.exec(word);
    if (!found) throw new HttpError(400, "Those places could not be read.");
    const post = posts.byId(Number(found[1]));
    // (a work that is not published is drawn in Editor Mode, and keeps the place it is given there)
    if (!post || (post.status !== "published" && post.kind !== "work")) continue;
    const within = (n) => Math.min(FURTHEST, Math.max(-FURTHEST, Number(n)));
    places.push({ id: post.id, x: within(found[2]), y: within(found[3]) });
  }
  return places;
}

/**
 * The shapes the titles were given, as a form sends them: "p12:14 p7:0", each the number of
 * letters to the line a title is set with, and 0 for one that is to be broken as every title is.
 * Only what was shaped is sent, and a title that was not keeps the shape it has.
 */
function readShapes(value) {
  const shapes = [];
  for (const word of String(value).split(/\s+/).filter(Boolean).slice(0, 5000)) {
    const found = /^p([1-9]\d{0,14}):(\d{1,3})$/.exec(word);
    if (!found) throw new HttpError(400, "Those shapes could not be read.");
    const post = posts.byId(Number(found[1]));
    if (!post || (post.status !== "published" && post.kind !== "work")) continue;
    const w = Number(found[2]);
    shapes.push({ id: post.id, w: w === 0 ? null : Math.min(WIDEST, Math.max(NARROWEST, w)) });
  }
  return shapes;
}

/** a work as it is drawn in Editor Mode, the ones that are not published among them: the node of that id, if there is one */
const workNode = (id) => graphData({ drafts: true }).nodes.find((each) => each.id === `p${id}` && each.kind === "work");

export function corpusRoutes(router) {
  /**
   * The corpus: its claims, the foundations drawn, and the apocrypha listed, on one page; or
   * with ?around=p12 (a post or a work) or ?around=u3 (a member) the part of it within ?reach=
   * steps of that node, of which ?show=people draws the members in. ?mark=show-tell marks the
   * pieces that both show and tell, and lets the rest fall back; ?by=name lights up what that
   * member wrote. With ?edit=1, for the admins and for nobody else, it is in Editor Mode: the
   * claims are typed over where they stand, the titles of the foundations dragged to where
   * they belong and changed from their panels, and each section added to.
   */
  router.get("/corpus", member, (ctx) => {
    const query = ctx.url.searchParams;
    const around = /^[pu][1-9]\d{0,14}$/.test(query.get("around") || "") ? query.get("around") : null;
    const reach = Object.hasOwn(REACHES, query.get("reach")) ? query.get("reach") : "1";
    // the members are drawn about a piece or about one of themselves, never in the whole; and a member
    // can only be looked around with the members showing
    const people = Boolean(around) && (query.get("show") === "people" || around[0] === "u");
    // (the corpus was arranged from ?arrange=1, which is still understood)
    const editing = !around && (query.get("edit") === "1" || query.get("arrange") === "1") && isAdmin(ctx);
    // ?by=name lights up what that member wrote, in the whole corpus as it is: the pieces written here that are
    // theirs, and not what they put here for someone else or the works they added, which somebody else made
    const author = !around && !editing && query.get("by") ? users.byUsername(query.get("by")) : null;
    const lit = author && {
      name: author.name,
      ids: new Set(
        posts
          .byAuthor(author.id)
          .filter((post) => !post.hand && post.kind !== "work")
          .map((post) => `p${post.id}`)
      ),
    };
    const whole = graphData({ people });
    const part = around ? neighbourhood(whole, around, REACHES[reach]) : null;
    // A part of it is set out freely, on one sheet. Of the whole, the foundations are drawn on a sheet of their
    // own, every title where it was put: it is set out about the Claims piece, as it always was, so that each
    // title that was put somewhere stands where it stood, and that piece is then left out of the drawing, since
    // its claims stand at the head of the page. About the middle, where it would have been, stand the founding
    // texts, in the order they are read in. The apocrypha are not drawn but listed. In Editor Mode the works
    // that are not published are drawn too.
    const drawnOf = () => {
      const data = graphData({ apocrypha: false, foundations: true, drafts: editing });
      const graph = setOut(data, ring);
      const nodes = (editing ? withHomes(graph.nodes, data) : graph.nodes).filter((node) => !node.main);
      const left = new Set(graph.nodes.filter((node) => node.main).map((node) => node.id));
      return { key: "foundations", graph: { ...graph, nodes, edges: graph.edges.filter((edge) => !left.has(edge.from) && !left.has(edge.to)) } };
    };
    send(
      ctx.res,
      200,
      corpusPage({
        session: ctx.session,
        sheets: part ? [{ key: null, graph: setOut(part, layout) }] : [drawnOf()],
        claims: part ? null : claimed({ editing }),
        feed: part ? null : feed(),
        counts: whole.counts,
        people,
        marked: !editing && query.get("mark") === "show-tell" && whole.counts.showTell > 0,
        focus: part ? { id: around, reach, of: whole.nodes.length } : null,
        missing: Boolean(around && !part),
        editing,
        saved: editing && query.get("saved") === "1",
        lit: lit && lit.ids.size > 0 ? lit : null,
      })
    );
  });

  /**
   * Keeps where the titles of the corpus were dragged to, and the shapes they were given; or
   * with `reset`, lets them all go back to where they would stand by themselves, as they would
   * be broken there. Until this is done the corpus everyone reads is as it was last kept. It
   * is the admins', as all of Editor Mode is.
   */
  router.post("/corpus/arrange", admin, form, (ctx) => {
    if (field(ctx, "reset")) posts.unplace();
    else {
      // both are read before either is kept, so that what cannot be read keeps nothing
      const places = readPlaces(field(ctx, "places"));
      const shapes = readShapes(field(ctx, "shapes"));
      posts.place(places);
      posts.shape(shapes);
    }
    redirect(ctx.res, field(ctx, "reset") ? "/corpus?edit=1" : "/corpus?edit=1&saved=1");
  });

  /**
   * How one title would be drawn with ?w= letters to the line, or with ?w=0 as it would be
   * broken by itself: what the page asks while a title is being shaped, and after what it says
   * was changed, so that it is seen as it will be kept. With ?step=-1 or ?step=1 it is the next
   * shape narrower or wider than that which breaks its lines differently, if there is one.
   * Nothing is kept by asking.
   */
  router.get("/corpus/shape", admin, (ctx) => {
    const query = ctx.url.searchParams;
    const node = graphData({ drafts: true }).nodes.find((each) => each.id === query.get("id") && each.kind !== "person");
    if (!node || !/^\d{1,3}$/.test(query.get("w") || "")) throw new HttpError(400, "That shape could not be read.");
    const asked = Number(query.get("w"));
    let wrap = asked === 0 ? null : Math.min(WIDEST, Math.max(NARROWEST, asked));
    const step = { "-1": -1, 1: 1 }[query.get("step")] ?? 0;
    if (step) {
      // from the longest line it has now, a letter at a time, until its lines come out otherwise
      const now = measured({ ...node, wrap }).lines;
      for (let w = Math.max(...now.map((line) => line.length)) + step; w >= NARROWEST && w <= WIDEST; w += step) {
        if (measured({ ...node, wrap: w }).lines.join("\n") === now.join("\n")) continue;
        wrap = w;
        break;
      }
    }
    const round1 = (value) => Math.round(value * 10) / 10;
    const shaped = measured({ ...node, wrap });
    const room = { hw: round1(shaped.hw), up: round1(shaped.up), down: round1(shaped.down) };
    sendJson(ctx.res, 200, {
      w: wrap ?? 0,
      // how long its longest line came to, in letters, and the room it takes: what the next shape is reckoned from
      longest: Math.max(...shaped.lines.map((line) => line.length)),
      ...room,
      drawn: String(drawnAs({ ...shaped, ...room })),
    });
  });

  /**
   * What the panel of a work says of it in Editor Mode, saved where the work stands: its
   * title, what type of thing it is, whether it is published, and its notes. Whose it is and
   * where it is found are not asked here, and stay as they are kept. The page's script is
   * answered with the work as it now is: its panel again, and what its title says of it.
   */
  router.post("/corpus/node", admin, form, (ctx) => {
    const post = /^[1-9]\d{0,14}$/.test(field(ctx, "id")) ? posts.byId(Number(field(ctx, "id"))) : null;
    if (!post || post.kind !== "work") throw new HttpError(404, "That work is no longer here.");
    // (only what the panel asks is read: the rest is not the form's to say, and is not looked at)
    const said = readWork((name) => (["title", "medium", "body"].includes(name) ? ctx.form.get(name) : null));
    if (said.error) throw new HttpError(422, said.error);
    const published = ctx.form.getAll("published").includes("1");
    // a work that is published from here is taken to be completed, as one published from its own form is
    posts.update(post.id, {
      title: said.values.title,
      body: said.values.body,
      status: published ? "published" : "draft",
      stage: published && post.status !== "published" ? "finished" : null,
    });
    posts.describe(post.id, { creator: post.creator, medium: said.values.medium, link: post.link });
    postSaved(post.id, { by: ctx.session.user.id });
    if (!wantsJson(ctx.req)) return redirect(ctx.res, "/corpus?edit=1");
    const each = workNode(post.id);
    sendJson(ctx.res, 200, { name: each.name, by: each.by, detail: each.detail, draft: each.draft, wrap: each.wrap ?? 0, form: String(nodeForm({ session: ctx.session, each })) });
  });

  /**
   * The claims, typed over where they stand in Editor Mode: `claims` is what each run of
   * bullets in the text of the Claims piece now says, and those lines of the text are changed
   * and no others. It is saved as any change to that piece is, and kept as a wording of it.
   */
  router.post("/corpus/claims", admin, form, (ctx) => {
    const post = posts.pinned();
    if (!post) throw new HttpError(404, "No piece is pinned as the Claims.");
    const changed = "The Claims piece was changed while you were writing. Go back, copy what you typed, load the corpus again and put it in.";
    if (field(ctx, "base") !== post.updated_at) throw new HttpError(409, changed);
    const typed = ctx.form.getAll("claims").map((value) => String(value).replace(/\r\n?/g, "\n"));
    const body = withClaims(post.body, typed);
    if (body === null) throw new HttpError(409, changed);
    if (body !== post.body) {
      posts.update(post.id, { title: post.title, body, status: post.status });
      postSaved(post.id, { by: ctx.session.user.id, summary: "Claims" });
    }
    redirect(ctx.res, "/corpus?edit=1#claims");
  });

  // the corpus was the graph, and is still looked for there
  router.get("/graph", member, (ctx) => {
    const query = new URLSearchParams(ctx.url.searchParams);
    if (query.get("show") === "articles") query.delete("show");
    const asked = query.toString();
    redirect(ctx.res, asked ? `/corpus?${asked}` : "/corpus");
  });

  /**
   * Adding to the foundations a work made elsewhere, which is published as
   * it is added. It is for those who publish here, as writing a new piece is.
   */
  router.get("/submit", publisher, (ctx) => {
    // whoever began a new piece and then said it is of the foundations arrives with the title they had typed
    const title = (ctx.url.searchParams.get("title") || "").replace(/\s+/g, " ").trim().slice(0, 200);
    send(ctx.res, 200, workView(ctx, title ? { values: { title } } : {}));
  });

  router.post("/submit", publisher, form, (ctx) => {
    const { values, work, curation, error } = readSubmission(ctx);
    if (error) return send(ctx.res, 422, workView(ctx, { values, error }));
    const id = posts.create({ authorId: ctx.session.user.id, title: work.title, body: work.body, status: "published", stage: "finished", work });
    if (work.text) posts.setWorkText(id, work.text);
    nameItsPaper(ctx, work.link);
    if (curation) posts.curate(id, curation);
    postSaved(id, { by: ctx.session.user.id });
    redirect(ctx.res, `/p/${id}`);
  });

  /**
   * A PDF of a work, sent up to stand where its link would: the file itself is the body of the
   * request, as a picture's is. It is kept, and the address it can be read from is given back,
   * which the form then sends as the work's link.
   */
  router.post("/papers", publisher, async (ctx) => {
    if (!csrfMatches(ctx.session, ctx.req.headers["x-csrf-token"]))
      throw new HttpError(403, "This page is out of date. Reload it and try again.");
    const megabytes = Math.round(config.maxPaperBytes / 1024 / 1024);
    const file = await readBody(ctx.req, config.maxPaperBytes, `A PDF can be up to ${megabytes} MB.`);
    let original = "";
    try {
      original = decodeURIComponent(String(ctx.req.headers["x-file-name"] || ""));
    } catch {
      // an unreadable name is no reason to refuse the file
    }
    sendJson(ctx.res, 201, { url: await keepPaper(file, { userId: ctx.session.user.id, original }), name: original });
  });

  /** a PDF that is kept here, for any member: read in the page of its work, or by itself */
  router.get("/papers/:name", member, (ctx) => sendPaper(ctx.res, ctx.params.name));
  // (and at an address that ends in what it is called, which is what a browser shows over it: the name it is kept
  // under finds it, and what it is called is only for the eye)
  router.get("/papers/:name/:called", member, (ctx) => sendPaper(ctx.res, ctx.params.name));

  // a work was added from here, and the way may still be remembered
  router.get("/works/new", member, (ctx) => redirect(ctx.res, "/submit"));
}
