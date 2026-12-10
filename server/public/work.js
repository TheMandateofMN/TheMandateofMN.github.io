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
 */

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
