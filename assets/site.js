/* Small behaviors for the inner pages. Each one is a layer over working links. */
(() => {
  // Talks: load YouTube only when someone presses play.
  document.querySelectorAll("a.video").forEach((a) =>
    a.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const f = document.createElement("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${a.dataset.video}?autoplay=1`;
      f.title = a.getAttribute("aria-label").replace("Play video: ", "");
      f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      f.allowFullscreen = true;
      const box = document.createElement("div");
      box.className = "video";
      box.append(f);
      a.replaceWith(box);
      f.focus();
    })
  );

  // Writing: a peak and its entry light up together.
  const chart = document.querySelector(".elution");
  if (chart) {
    const pair = (id, on) =>
      document.querySelectorAll(`[data-post="${CSS.escape(id)}"]`).forEach((el) => el.classList.toggle("is-lit", on));
    for (const type of ["mouseover", "mouseout", "focusin", "focusout"])
      document.addEventListener(type, (e) => {
        const el = e.target.closest?.("[data-post]");
        if (el) pair(el.dataset.post, type === "mouseover" || type === "focusin");
      });

    // Filtering the list marks the matching peaks.
    const list = document.querySelector(".lines-archive");
    const peaks = [...chart.querySelectorAll(".elution-peak")];
    new MutationObserver(() => {
      const shown = new Set([...list.querySelectorAll("[data-post]")].map((el) => el.dataset.post));
      const filtered = shown.size < peaks.length;
      peaks.forEach((el) => el.classList.toggle("is-match", filtered && shown.has(el.dataset.post)));
    }).observe(list, { childList: true });
  }
})();
