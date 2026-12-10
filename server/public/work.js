/*
 * The form a work is added to the foundations with. Without this it is a
 * form like any other, and where the work is to be found is a link that is
 * typed. With it there is a button at the end of the link's line that sends
 * up a PDF from this device: the file is kept, and the address it can be
 * read from is put where the link is, to be saved with the rest.
 */

(() => {
  "use strict";

  const line = document.querySelector("[data-paper]");
  if (!line) return;
  const form = line.closest("form");
  const link = line.querySelector('input[name="link"]');
  const pick = line.querySelector("[data-paper-pick]");
  const file = line.querySelector("[data-paper-file]");
  const said = form.querySelector("[data-paper-said]");
  if (!form || !link || !pick || !file || !said) return;
  const most = Number(line.dataset.most) || 0;
  const csrf = form.elements._csrf.value;

  pick.hidden = false;

  /** says something under the line: what was kept, or what went wrong */
  function say(words, { bad = false, href = "" } = {}) {
    said.replaceChildren(words);
    if (href) {
      const open = document.createElement("a");
      open.href = href;
      open.target = "_blank";
      open.rel = "noopener";
      open.textContent = "Open it";
      said.append(" ", open);
    }
    said.classList.toggle("is-bad", bad);
    said.hidden = !words;
  }

  pick.addEventListener("click", () => file.click());

  file.addEventListener("change", async () => {
    const chosen = file.files[0];
    file.value = "";
    if (!chosen) return;
    if (most && chosen.size > most) return say(`A PDF can be up to ${Math.round(most / 1024 / 1024)} MB.`, { bad: true });
    pick.disabled = true;
    say(`Uploading ${chosen.name}…`);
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
      say(`${chosen.name} is uploaded, and stands in place of the link once this is saved.`, { href: answer.url });
    } catch (error) {
      say(error.message || "That could not be uploaded. Try again.", { bad: true });
    } finally {
      pick.disabled = false;
    }
  });

  // a link typed over the address of the PDF takes its place, and what was said of the PDF is put away
  link.addEventListener("input", () => {
    if (!/^\/papers\//.test(link.value)) say("");
  });
})();
