/*
 * The claims: what the corpus says at its head, over the foundations. They
 * are not kept anywhere of their own. They are the bullets in the text of
 * the Claims piece, which is the piece pinned in Editorial: every line of
 * that text that begins a bullet, in the order they stand there, and one set
 * under another where the text sets it so. They are changed by changing the
 * text, on the piece's own page or, in Editor Mode, where they stand on the
 * corpus; and what is changed there is those lines of the text and nothing
 * else of it.
 */

import { excerpt } from "./render.mjs";

/* a line that begins a bullet: as far in as it is set, its mark, and what it says */
const BULLET = /^([ \t]*)([-*+•])[ \t]+(\S.*)$/;
/* a line that opens or closes a passage set as it was typed, in which nothing is a bullet */
const FENCE = /^[ \t]*(```|~~~)/;
/* as long as one claim is read at, which is more than any is */
const MOST_CLAIM = 600;

const linesOf = (text) => String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
const indentOf = (space) => space.replace(/\t/g, "    ").length;

/**
 * Where the bullets of a text stand: each run of them, as the lines it
 * begins at and ends before. A run is bullets one after another, with the
 * lines that carry one on (set in under it) and the empty lines between
 * two of them; anything else ends it.
 */
export function claimBlocks(text) {
  const lines = linesOf(text);
  const blocks = [];
  let open = null; // the run being read, and the line after the last that is surely part of it
  let fenced = false;
  const close = () => {
    if (open) blocks.push({ from: open.from, to: open.to });
    open = null;
  };
  lines.forEach((line, i) => {
    if (FENCE.test(line)) {
      fenced = !fenced;
      return close();
    }
    if (fenced) return;
    if (BULLET.test(line)) {
      open ||= { from: i, to: i + 1 };
      open.to = i + 1;
    } else if (open && line.trim() === "") {
      // an empty line ends the run only if no bullet follows it: `to` stays where it was until one does
    } else if (open && /^[ \t]+\S/.test(line) && open.to === i) {
      // a line set in, straight after a bullet or what carried it on, carries it on
      open.to = i + 1;
    } else close();
  });
  close();
  return blocks;
}

/**
 * The claims a text makes: each { depth, text }, its words plain, with
 * nothing in them that leads anywhere or marks them out. `depth` is 0 for a
 * bullet that stands by itself and one more for each it is set under.
 */
export function claimsOf(text) {
  const lines = linesOf(text);
  const claims = [];
  for (const { from, to } of claimBlocks(text)) {
    const within = []; // how far in each bullet that is still open was set
    for (const line of lines.slice(from, to)) {
      const found = BULLET.exec(line);
      if (!found) {
        // what carries a bullet on is part of what it says
        if (line.trim() && claims.length > 0) claims.at(-1).source += ` ${line.trim()}`;
        continue;
      }
      const indent = indentOf(found[1]);
      while (within.length > 0 && indent <= within.at(-1)) within.pop();
      claims.push({ depth: within.length, source: found[3] });
      within.push(indent);
    }
  }
  return claims.map(({ depth, source }) => ({ depth, text: excerpt(source, MOST_CLAIM) })).filter((claim) => claim.text);
}

/** the bullets of a text, each run as it is written there: what is typed over where the claims are changed in place */
export const claimSources = (text) => {
  const lines = linesOf(text);
  return claimBlocks(text).map(({ from, to }) => lines.slice(from, to).join("\n"));
};

/**
 * What was once kept as the claims, in a box of their own, as bullets: a
 * line of it that is one already stays as it is, and any other line that
 * says something becomes one. It is what the claims begin from where the
 * text of the Claims piece has none yet.
 */
export const asBullets = (text) =>
  linesOf(text)
    .filter((line) => line.trim())
    .map((line) => (BULLET.test(line) || /^[ \t]+\S/.test(line) ? line.replace(/\s+$/, "") : `- ${line.trim().replace(/^#+\s*/, "")}`))
    .join("\n");

/** a run of bullets as it was typed in place: every line that says something is a bullet, or carries one on */
const tidied = (typed) => {
  const lines = linesOf(typed)
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.trim());
  return lines.map((line, i) => (BULLET.test(line) || (i > 0 && /^[ \t]+\S/.test(line)) ? line : `- ${line.trim()}`)).join("\n");
};

/**
 * A text with its bullets changed: `typed` is what each run of them now
 * says, in the order the runs stand in. A run left empty is taken out of the
 * text; a text that had none has what was typed added at its end. Every
 * other line of the text is as it was. Null where `typed` does not answer
 * the runs the text has, which is a text that was changed meanwhile.
 */
export function withClaims(text, typed) {
  const lines = linesOf(text);
  const blocks = claimBlocks(text);
  const said = typed.map(tidied);
  if (blocks.length === 0) {
    const added = said.filter(Boolean).join("\n");
    if (!added) return String(text ?? "");
    const before = lines.join("\n").replace(/\s+$/, "");
    return before ? `${before}\n\n${added}\n` : `${added}\n`;
  }
  if (said.length !== blocks.length) return null;
  // from the last run to the first, so that the lines before each are where they were
  for (let i = blocks.length - 1; i >= 0; i--) {
    const { from, to } = blocks[i];
    if (said[i]) {
      lines.splice(from, to - from, ...said[i].split("\n"));
      continue;
    }
    // a run that is taken out takes with it one of the two empty lines it stood between
    const between = from > 0 && lines[from - 1].trim() === "" && (to >= lines.length || lines[to].trim() === "");
    lines.splice(between ? from - 1 : from, to - from + (between ? 1 : 0));
  }
  return lines.join("\n");
}
