/*
 * The page that sends to the chats kept elsewhere. Without this, words can
 * still be written and sent. With it, pictures and files can be added, by
 * choosing them, pasting a screenshot or dropping them on the page; what was
 * sent says how it is going without the page being loaded again; and the page
 * where an account is linked shows the newest code, and says when it is linked.
 */

(() => {
  "use strict";

  const answerOf = async (response) => response.json().catch(() => ({}));

  /* ------------------------------------------------------------ the files */

  const form = document.querySelector("[data-send]");
  if (form) {
    const csrf = form.elements._csrf.value;
    const box = form.elements.body;
    const tray = form.querySelector("[data-files]");
    const list = tray.querySelector("[data-list]");
    const pick = tray.querySelector("[data-pick]");
    const progress = form.querySelector("[data-progress]");
    const button = form.querySelector('button[type="submit"]');
    const most = Number(form.dataset.most) || 10;
    /* what has been added and not yet sent up: each with the line that shows it */
    const waiting = new Map();
    let busy = false;

    // files go to the chats and are not kept here: where there is no chat, there is nowhere for one to go
    const kept = form.hasAttribute("data-kept");
    tray.hidden = kept;

    const sized = (bytes) =>
      bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

    /* a screenshot comes off the clipboard with no name worth keeping */
    function called(file) {
      if (file.name && !/^image\.\w+$/i.test(file.name)) return file.name;
      const ending = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const at = new Date();
      const two = (n) => String(n).padStart(2, "0");
      return `Screenshot ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}.${two(at.getMinutes())}.${two(at.getSeconds())}.${ending}`;
    }

    function add(file) {
      if (busy) return;
      if (kept) {
        progress.textContent = "Files go to a chat, and none is set up yet.";
        return;
      }
      if (list.children.length >= most) {
        progress.textContent = `At most ${most} files go with one thing sent.`;
        return;
      }
      const line = document.createElement("li");
      line.className = "send__file";
      const name = document.createElement("span");
      name.className = "send__name";
      name.textContent = called(file);
      const size = document.createElement("span");
      size.className = "send__size";
      size.textContent = sized(file.size);
      const drop = document.createElement("button");
      drop.type = "button";
      drop.className = "link";
      drop.dataset.drop = "";
      drop.textContent = "Take it off";
      if (file.type.startsWith("image/")) {
        const shown = document.createElement("img");
        shown.className = "send__shown";
        shown.alt = "";
        shown.src = URL.createObjectURL(file);
        shown.addEventListener("load", () => URL.revokeObjectURL(shown.src), { once: true });
        line.append(shown);
      }
      line.append(name, " ", size, " ", drop);
      list.append(line);
      waiting.set(line, { file, name: name.textContent });
      progress.textContent = "";
    }

    pick.addEventListener("change", () => {
      for (const file of pick.files) add(file);
      pick.value = "";
    });

    list.addEventListener("click", (event) => {
      const drop = event.target.closest("[data-drop]");
      if (!drop || busy) return;
      const line = drop.closest("li");
      waiting.delete(line);
      line.remove();
    });

    // a screenshot pasted anywhere on the page goes with what is being written; pasted words are left to the box
    document.addEventListener("paste", (event) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      files.forEach(add);
    });

    const carriesFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
    document.addEventListener("dragover", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      form.classList.add("send--over");
    });
    document.addEventListener("dragleave", (event) => {
      if (!event.relatedTarget) form.classList.remove("send--over");
    });
    document.addEventListener("drop", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      form.classList.remove("send--over");
      [...event.dataTransfer.files].forEach(add);
    });

    async function sendUp({ file, name }) {
      const response = await fetch("/stream/files", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": file.type || "application/octet-stream",
          "X-CSRF-Token": csrf,
          "X-File-Name": encodeURIComponent(name),
        },
        body: file,
      });
      const answer = await answerOf(response);
      if (!response.ok || !answer.id) throw new Error(answer.error || `${name} could not be sent up.`);
      return answer.id;
    }

    form.addEventListener("submit", async (event) => {
      if (waiting.size === 0) return;
      // the files go up first, one by one; then the form is sent as it would have been, naming them
      event.preventDefault();
      if (busy) return;
      busy = true;
      button.disabled = true;
      try {
        const all = [...waiting];
        for (const [n, [line, each]] of all.entries()) {
          progress.textContent = `Sending up ${n + 1} of ${all.length}: ${each.name}`;
          const id = await sendUp(each);
          const kept = document.createElement("input");
          kept.type = "hidden";
          kept.name = "file";
          kept.value = id;
          line.prepend(kept);
          waiting.delete(line);
        }
        progress.textContent = "Sending";
        form.submit();
      } catch (error) {
        progress.textContent = error.message;
        busy = false;
        button.disabled = false;
      }
    });

    // Ctrl or Command with Enter sends, as it does in the chats themselves
    box.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit(button);
      }
    });
  }

  /* --------------------------------------------- how what was sent is going */

  const SAYS = { waiting: "On its way", sent: "Sent", failed: "Did not go" };
  const moving = () => document.querySelectorAll('[data-delivery][data-state="waiting"]').length;

  /* what was just sent is said twice, at the top of the page and in the list: both are kept to how it stands */
  function show(delivery) {
    for (const line of document.querySelectorAll(`[data-delivery="${delivery.id}"]`)) {
      if (line.dataset.state === delivery.state) continue;
      line.dataset.state = delivery.state;
      line.querySelector("[data-says]").textContent = SAYS[delivery.state] || delivery.state;
      line.querySelector("[data-why]").textContent = delivery.state === "failed" ? delivery.detail || "" : "";
      const again = line.querySelector("[data-again]");
      if (again) again.hidden = delivery.state !== "failed";
      const one = line.closest(".sent__one");
      if (one) one.querySelector("[data-forget]").hidden = Boolean(one.querySelector('[data-delivery][data-state="waiting"]'));
    }
  }

  /* ------------------------------------------------- an account being linked */

  const accounts = document.querySelector("[data-accounts][data-watch]");

  async function look() {
    try {
      const response = await fetch("/stream/state", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (response.ok) {
        const answer = await answerOf(response);
        (answer.deliveries || []).forEach(show);
        // a new code, or the account linked: the page is shown again as it now stands
        if (accounts && answer.stamp && answer.stamp !== accounts.dataset.accounts) return location.reload();
      }
    } catch {
      // the next look will do
    }
    if (moving() > 0 || accounts) setTimeout(look, 2000);
  }

  if (moving() > 0 || accounts) setTimeout(look, 1200);
})();
