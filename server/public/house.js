/*
 * The calendar of the house. Without this a day is what is listed on it, and
 * something is added to the calendar from the form under it. With it,
 * pressing a day (anywhere on it but on one of its entries) opens that form
 * with the day filled in, ready for what it is to be typed.
 */

(() => {
  "use strict";

  const calendar = document.querySelector("[data-calendar]");
  const add = document.querySelector("[data-add]");
  if (!calendar || !add) return;
  const form = add.querySelector("form");

  calendar.classList.add("is-live");
  for (const cell of calendar.querySelectorAll("[data-day]")) {
    cell.tabIndex = 0;
    cell.setAttribute("role", "button");
    cell.setAttribute("aria-label", `Add something on ${cell.dataset.day}`);
  }

  function begin(cell) {
    add.open = true;
    form.elements.day.value = cell.dataset.day;
    add.scrollIntoView({ block: "nearest", behavior: "smooth" });
    form.elements.title.focus({ preventScroll: true });
  }

  calendar.addEventListener("click", (event) => {
    const cell = event.target.closest("[data-day]");
    if (!cell || event.target.closest("a")) return;
    begin(cell);
  });
  calendar.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!event.target.matches("[data-day]")) return;
    event.preventDefault();
    begin(event.target);
  });
})();
