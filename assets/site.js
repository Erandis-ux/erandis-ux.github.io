// tap or click an image to view it full size
document.addEventListener("click", (e) => {
  const img = e.target.closest("img.zoom, .gallery img");
  if (!img) return;
  const box = document.getElementById("lightbox");
  box.querySelector("img").src = img.src;
  box.classList.add("open");
});
// filter chips: any chip within a group matches (OR), every group must match (AND)
function applyFilters() {
  const on = {};
  document.querySelectorAll(".chip.on[data-group]").forEach((c) => (on[c.dataset.group] ||= []).push(c.dataset.val));
  let shown = 0;
  document.querySelectorAll(".filterable > [data-tags]").forEach((card) => {
    const tags = card.dataset.tags.split("|");
    const ok = Object.values(on).every((vals) => vals.some((v) => tags.includes(v)));
    card.hidden = !ok;
    if (ok) shown++;
  });
  const none = document.querySelector(".none");
  if (none) none.hidden = shown > 0;
}
document.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  if (chip.hasAttribute("data-clear")) document.querySelectorAll(".chip.on").forEach((c) => c.classList.remove("on"));
  else chip.classList.toggle("on");
  applyFilters();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") document.getElementById("lightbox").classList.remove("open");
});
