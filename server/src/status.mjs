/*
 * How far along a piece is, which its keeper says: not started, in progress,
 * drafted, in need of review or completed. Whether it is published is another thing, said
 * beside it with a box that is ticked or not: a piece that is published is
 * on the corpus for every member to read, whatever stage it is said to be
 * at. Only those who keep the corpus see what is not published, so the
 * stages are theirs alone to see and to say.
 *
 * The stage is kept in posts.stage, and whether the piece is published in
 * posts.status, as it always was. What is called Completed is kept as
 * 'finished', the word the database has had for it from the first. A piece
 * that needs review is one that was drafted and is waiting to be read: it
 * is kept as 'drafted', with posts.review saying that it waits, since the
 * column the stage is kept in was made to hold the first four and no other.
 */

/* the stage that is kept as another, with a mark beside it */
export const REVIEW = "needs-review";

/* the most letters in the name of whoever a piece waits to be reviewed by (posts.reviewer) */
export const MOST_REVIEWER = 40;

/* the most letters in what its keeper notes of a piece in the list of every piece (posts.note) */
export const MOST_NOTE = 200;

/* the stages a piece goes through, in order */
export const STAGES = [
  { key: "not-started", name: "Not Started" },
  { key: "in-progress", name: "In Progress" },
  { key: "drafted", name: "Drafted" },
  { key: REVIEW, name: "Needs Review" },
  { key: "finished", name: "Completed" },
];

/** the key of the stage a piece is at */
export const stageOf = (post) =>
  post.review && post.stage === "drafted" ? REVIEW : STAGES.some((stage) => stage.key === post.stage && stage.key !== REVIEW) ? post.stage : "in-progress";

/** and the words for it */
export const stageName = (post) => STAGES.find((each) => each.key === stageOf(post)).name;

/** whether a piece is published, and so on the corpus */
export const isPublished = (post) => post.status === "published";

/**
 * The stage that was chosen in the list of every piece, as it is kept. Null
 * if there is no such stage. "published" was once chosen from the same
 * list, and a page left open from then may still send it: it is no stage,
 * and is answered as a tick in the box that says so now.
 */
export const readStage = (key) => (STAGES.some((stage) => stage.key === key) ? key : null);
