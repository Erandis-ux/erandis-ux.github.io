// tap or click an image to view it full size
document.addEventListener("click", (e) => {
  const img = e.target.closest("img.zoom, .gallery img");
  if (!img) return;
  const box = document.getElementById("lightbox");
  box.querySelector("img").src = img.src;
  box.classList.add("open");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") document.getElementById("lightbox").classList.remove("open");
});
