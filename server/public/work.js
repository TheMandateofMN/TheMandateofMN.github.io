/*
 * The form a work is added to the foundations with. Without this it is a
 * form like any other, and where the work is to be found is a link that is
 * typed. With it there is a button at the end of the link's line that sends
 * up a PDF from this device, chosen from its files or dropped on the line:
 * the file is kept, and the address it can be read from is what the form
 * then saves as the link. That address is not shown: what stands in the
 * link's place is what the PDF is called for those who open it, which is
 * typed over there, with the way to open it and the way to take it off
 * again.
 *
 * And three smaller things. A work may have several authors: there is a
 * way to another author's box under the first. It may be found at several
 * addresses: there is a way to another link's line under the first. And
 * its annotation is written as it will look, with what makes words bold or
 * italic over it; the box the form sends is kept in step, and holds the
 * same marks that would have been typed into it (**bold**, *italic*).
 */

(() => {
  "use strict";

  /* ------------------------------------------------------ several authors */

  const authors = document.querySelector("[data-authors]");
  const addAuthor = authors?.querySelector("[data-author-add]");
  if (addAuthor) {
    const MOST = 12;
    const boxes = () => [...authors.querySelectorAll('input[name="creator"]')];
    const tell = () => {
      addAuthor.hidden = boxes().length >= MOST;
    };
    tell();
    addAuthor.addEventListener("click", () => {
      const last = boxes().at(-1);
      // a box that is there and empty is the one to write in
      if (!last.value.trim()) return last.focus();
      const next = last.cloneNode();
      next.removeAttribute("id");
      next.setAttribute("aria-label", "Another author");
      next.value = "";
      last.after(next);
      next.focus();
      tell();
    });
  }

  /* -------------------------------------------------------- several links */

  const links = document.querySelector("[data-links]");
  const addLink = links?.querySelector("[data-link-add]");
  if (addLink) {
    const MOST = 12;
    const lines = () => [...links.querySelectorAll('input[name="more_link"]')];
    const spare = links.querySelector("[data-link-spare]");
    // the empty line is put away until it is asked for: it is still part of the form, and says that there is none
    if (spare && !spare.value.trim()) spare.hidden = true;
    const tell = () => {
      addLink.hidden = lines().filter((line) => !line.hidden).length >= MOST;
    };
    tell();
    addLink.addEventListener("click", () => {
      const hidden = lines().find((line) => line.hidden);
      const empty = lines().find((line) => !line.hidden && !line.value.trim());
      let next = hidden || empty;
      if (hidden) hidden.hidden = false;
      if (!next) {
        const last = lines().at(-1);
        next = last.cloneNode();
        next.removeAttribute("data-link-spare");
        next.value = "";
        last.after(next);
      }
      next.focus();
      tell();
    });
  }

  /* ------------------------------------- the annotation, as it will look */

  const rich = document.querySelector("[data-rich]");
  const page = rich?.querySelector("[data-rich-page]");
  const bar = rich?.querySelector(".rich__bar");
  const box = rich?.querySelector("textarea");
  if (!page || !bar || !box) return;

  /** a stretch of plain words as what stands on the page: the words, with a break where a line ended */
  function plain(words) {
    const out = [];
    words.split("\n").forEach((line, i) => {
      if (i > 0) out.push(document.createElement("br"));
      if (line) out.push(document.createTextNode(line));
    });
    return out;
  }

  /**
   * One paragraph of the marks as what stands on the page: words between two asterisks are bold, between one
   * italic, between three both. An asterisk that opens nothing, or is never closed, is the asterisk it is.
   */
  function inline(words) {
    const out = [];
    let rest = words;
    let from = 0;
    while (from < rest.length) {
      const found = /(\*{1,3})(?=[^\s*])/.exec(rest.slice(from));
      if (!found) break;
      const marks = found[1];
      const open = from + found.index;
      const begin = open + marks.length;
      // where it closes: the same marks after something that is not a space, and not part of a longer run of them
      let end = -1;
      for (let at = rest.indexOf(marks, begin + 1); at !== -1; at = rest.indexOf(marks, at + 1)) {
        const before = rest[at - 1];
        if (!/\s/.test(before) && before !== "*" && rest[at + marks.length] !== "*") {
          end = at;
          break;
        }
      }
      if (end === -1) {
        from = begin;
        continue;
      }
      out.push(...plain(rest.slice(0, open)));
      let made = document.createElement(marks.length === 1 ? "i" : "b");
      const inner = marks.length === 3 ? made.appendChild(document.createElement("i")) : made;
      inner.append(...inline(rest.slice(begin, end)));
      out.push(made);
      rest = rest.slice(end + marks.length);
      from = 0;
    }
    out.push(...plain(rest));
    return out;
  }

  /** the marks as the page: a paragraph wherever a line was left empty */
  function setOut(marks) {
    const paragraphs = marks.replace(/\r\n?/g, "\n").trim().split(/\n{2,}/);
    page.replaceChildren(
      ...paragraphs.map((each) => {
        const p = document.createElement("p");
        p.append(...inline(each));
        if (!p.firstChild) p.append(document.createElement("br"));
        return p;
      })
    );
  }

  const BLOCKS = new Set(["P", "DIV", "LI", "UL", "OL", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "PRE"]);
  /* words that are marked keep the spaces about them outside the marks, where the marks still mean what they say */
  const marked = (marks, words) => {
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(words);
    return core ? `${lead}${marks}${core}${marks}${trail}` : words;
  };
  const heavy = (node) => node.nodeName === "B" || node.nodeName === "STRONG" || /^(bold|[6-9]00)$/.test(node.style?.fontWeight || "");
  const slanted = (node) => node.nodeName === "I" || node.nodeName === "EM" || node.style?.fontStyle === "italic";

  /** what stands on the page, as the marks that make it: the paragraphs it is in, each a run of words */
  function read(node, paragraphs, run) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) run.words += child.nodeValue.replace(/\u00a0/g, " ").replace(/\n/g, " ");
      else if (child.nodeType !== Node.ELEMENT_NODE) continue;
      else if (child.nodeName === "BR") run.words += "\n";
      else if (BLOCKS.has(child.nodeName)) {
        paragraphs.push(run.words);
        run.words = "";
        read(child, paragraphs, run);
        paragraphs.push(run.words);
        run.words = "";
      } else {
        const inner = { words: "" };
        read(child, paragraphs, inner);
        let words = inner.words;
        if (slanted(child)) words = marked("*", words);
        if (heavy(child)) words = marked("**", words);
        run.words += words;
      }
    }
  }

  function marks() {
    const paragraphs = [];
    const run = { words: "" };
    read(page, paragraphs, run);
    paragraphs.push(run.words);
    return paragraphs
      .map((each) => each.replace(/[ \t]+\n/g, "\n").replace(/^\n+|\s+$/g, ""))
      .filter(Boolean)
      .join("\n\n");
  }

  try {
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand("styleWithCSS", false, false);
  } catch {
    // a browser without these still writes
  }
  setOut(box.value);
  page.contentEditable = "true";
  page.hidden = false;
  bar.hidden = false;
  box.hidden = true;
  rich.classList.add("is-live");
  // the label over it is the box's, and leads to the page that stands in its place
  document.querySelector(`label[for="${box.id}"]`)?.addEventListener("click", (event) => {
    event.preventDefault();
    page.focus();
  });

  // the box says what the page says once the page has been written on: an annotation that is left alone is sent as it was kept
  const write = () => {
    box.value = marks();
  };
  page.addEventListener("input", write);

  const buttons = [...bar.querySelectorAll("[data-rich-do]")];
  const tell = () => {
    const here = document.activeElement === page;
    for (const button of buttons) {
      let on = false;
      try {
        on = here && document.queryCommandState(button.dataset.richDo);
      } catch {
        on = false;
      }
      button.setAttribute("aria-pressed", on ? "true" : "false");
    }
  };
  for (const button of buttons) {
    // (pressing a button does not take the selection from the words it is to change)
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      page.focus();
      document.execCommand(button.dataset.richDo, false, null);
      write();
      tell();
    });
  }
  document.addEventListener("selectionchange", tell);

  // only bold and italic are kept, so only those are made: what is pasted comes in as its words alone
  page.addEventListener("paste", (event) => {
    const words = event.clipboardData?.getData("text/plain");
    if (words == null) return;
    event.preventDefault();
    document.execCommand("insertText", false, words);
  });
  page.addEventListener("drop", (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes("text/html")) return;
    event.preventDefault();
    page.focus();
    document.execCommand("insertText", false, event.dataTransfer.getData("text/plain"));
  });
  page.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "u") event.preventDefault();
  });
})();

(() => {
  "use strict";

  const line = document.querySelector("[data-paper]");
  if (!line) return;
  const form = line.closest("form");
  const link = line.querySelector('input[name="link"]');
  const pick = line.querySelector("[data-paper-pick]");
  const file = line.querySelector("[data-paper-file]");
  const kept = line.querySelector("[data-paper-kept]");
  const called = line.querySelector("[data-paper-name]");
  const open = line.querySelector("[data-paper-open]");
  const remove = line.querySelector("[data-paper-remove]");
  const said = form?.querySelector("[data-paper-said]");
  if (!form || !link || !pick || !file || !kept || !called || !open || !remove || !said) return;
  const most = Number(line.dataset.most) || 0;
  const csrf = form.elements._csrf.value;
  const title = form.elements.title;
  const PAPER = /^\/papers\/[a-z0-9]+\.pdf$/;

  pick.hidden = false;
  remove.hidden = false;

  /*
   * What the PDF is called is as wide as the words of it, so that the mark which says it is a PDF stands at
   * their end. A browser that sizes a box to what is in it does so by itself; for one that does not, the
   * words are measured here, in a line of their own that is not seen.
   */
  const fits = Boolean(window.CSS?.supports?.("field-sizing", "content"));
  const measure = fits ? null : document.createElement("span");
  if (measure) {
    measure.className = "paper-kept__measure";
    measure.setAttribute("aria-hidden", "true");
    kept.append(measure);
  }
  const size = () => {
    if (!measure || kept.hidden) return;
    measure.textContent = called.value || called.placeholder || "";
    called.style.width = `${Math.ceil(measure.getBoundingClientRect().width) + 4}px`;
  };
  called.addEventListener("input", size);

  /** says something under the line: that a file is on its way, or what went wrong */
  function say(words, bad = false) {
    said.textContent = words;
    said.classList.toggle("is-bad", bad);
    said.hidden = !words;
  }

  /** shows the line as it is: a link to be typed, or the PDF that stands in its place */
  function show() {
    const paper = PAPER.test(link.value);
    link.hidden = paper;
    kept.hidden = !paper;
    pick.textContent = paper ? "Replace PDF" : "Upload PDF";
    // while it has no name of its own it goes by the work's title, which is shown where the name would be
    called.placeholder = title?.value.trim() || "Name others see";
    size();
  }
  show();
  title?.addEventListener("input", show);

  async function send(chosen) {
    if (!chosen) return;
    if (chosen.type ? chosen.type !== "application/pdf" : !/\.pdf$/i.test(chosen.name)) return say("Only a PDF can be kept here in place of a link.", true);
    if (most && chosen.size > most) return say(`A PDF can be up to ${Math.round(most / 1024 / 1024)} MB.`, true);
    pick.disabled = true;
    say("Uploading…");
    try {
      const response = await fetch("/papers", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-CSRF-Token": csrf,
          "X-File-Name": encodeURIComponent(chosen.name),
          Accept: "application/json",
        },
        body: chosen,
      });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok || !answer.url) throw new Error(answer.error || "That could not be uploaded. Try again.");
      link.value = answer.url;
      open.href = answer.url;
      // another file is another thing, and is named afresh
      called.value = "";
      say("");
      show();
      called.focus();
    } catch (error) {
      say(error.message || "That could not be uploaded. Try again.", true);
    } finally {
      pick.disabled = false;
    }
  }

  pick.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    const chosen = file.files[0];
    file.value = "";
    send(chosen);
  });

  // taken off, the line is a link to be typed again; the file itself is left where it is kept
  remove.addEventListener("click", () => {
    link.value = "";
    say("");
    show();
    link.focus();
  });

  /*
   * A file drawn out of a folder and let go over the line, its button included, is sent up as one
   * chosen is. While it is held over the line, the line says that it will take it.
   */
  const carriesFile = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
  let over = 0;
  const lit = (on) => line.classList.toggle("is-over", on);
  line.addEventListener("dragenter", (event) => {
    if (!carriesFile(event)) return;
    event.preventDefault();
    over++;
    lit(true);
  });
  line.addEventListener("dragover", (event) => {
    if (!carriesFile(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  line.addEventListener("dragleave", () => {
    over = Math.max(0, over - 1);
    if (!over) lit(false);
  });
  line.addEventListener("drop", (event) => {
    if (!carriesFile(event)) return;
    event.preventDefault();
    over = 0;
    lit(false);
    if (pick.disabled) return;
    send(event.dataTransfer.files[0]);
  });
  // (a file let go a little wide of the line, anywhere else on the form, is not opened in place of the page)
  for (const type of ["dragover", "drop"])
    form.addEventListener(type, (event) => {
      if (carriesFile(event) && !event.target.closest?.("textarea, .editor")) event.preventDefault();
    });
})();
