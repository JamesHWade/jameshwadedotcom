/* Small behaviors shared by every page. Each one is a layer over working links. */
(() => {
  /* -------------------------------------------------------------- talks */
  // Load YouTube only when someone presses play.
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

  /* ------------------------------------------------------------ writing */
  // A peak and its entry light up together.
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

  /* -------------------------------------------------------------- posts */
  // The table of contents is a chromatogram run down the page. Each section is
  // a peak, larger when it has more words, and the trace fills in as you read.
  const toc = document.querySelector("#TOC > ul");
  if (toc) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "toc-trace");
    svg.setAttribute("aria-hidden", "true");
    const [rest, read] = ["toc-rest", "toc-read"].map((c) => {
      const p = document.createElementNS(NS, "path");
      p.setAttribute("class", c);
      svg.append(p);
      return p;
    });
    const dot = document.createElementNS(NS, "circle");
    dot.setAttribute("class", "toc-dot");
    dot.setAttribute("r", 4);
    svg.append(dot);
    toc.prepend(svg);

    const BASE = 26, REACH = 20;
    let marks = [], height = 0;
    const words = (el) => el.textContent.trim().split(/\s+/).length;
    const at = (y) => marks.reduce((x, m) => { const u = y - m.y, s = u > 0 ? 6.5 : 4.5; return x + m.a * Math.exp((-0.5 * u * u) / (s * s)); }, 0);
    const trace = (to) => { let d = `M${BASE} 0`; for (let y = 0; y <= to; y += 1) d += `L${(BASE - at(y)).toFixed(1)} ${y}`; return d; };

    const measure = () => {
      const box = toc.getBoundingClientRect();
      height = Math.round(box.height);
      marks = [...toc.querySelectorAll("a.nav-link")].filter((a) => a.offsetParent).map((a) => {
        const el = document.getElementById(decodeURIComponent(a.hash.slice(1)));
        const line = parseFloat(getComputedStyle(a).lineHeight);
        return el && { el, y: a.getBoundingClientRect().top - box.top + 4 + line / 2, n: words(el) };
      }).filter(Boolean);
      const most = Math.max(...marks.map((m) => m.n), 1);
      for (const m of marks) m.a = 3 + (REACH - 3) * Math.sqrt(m.n / most);
      svg.setAttribute("viewBox", `0 0 34 ${height}`);
      svg.style.height = `${height}px`;
      rest.setAttribute("d", trace(height));
      progress();
    };
    const progress = () => {
      if (!marks.length) return;
      // Match the reading line, a third of the way down the window, to the trace.
      const eye = innerHeight * 0.34;
      const stops = [[document.querySelector("main").getBoundingClientRect().top, 0], ...marks.map((m) => [m.el.getBoundingClientRect().top, m.y]), [document.querySelector("main").getBoundingClientRect().bottom - innerHeight * 0.5, height]];
      let y = 0;
      for (let i = 0; i < stops.length - 1; i++) {
        const [a, ya] = stops[i], [b, yb] = stops[i + 1];
        if (eye >= a) y = ya + (yb - ya) * Math.min(1, (eye - a) / Math.max(1, b - a));
      }
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) y = height;
      read.setAttribute("d", trace(y));
      dot.setAttribute("cx", BASE - at(y));
      dot.setAttribute("cy", y);
    };
    let queued = false;
    const later = (f) => () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; f(); }); } };
    addEventListener("scroll", later(progress), { passive: true });
    new ResizeObserver(later(measure)).observe(toc);
    document.fonts?.ready.then(measure);
    measure();
  }

  /* -------------------------------------------------- moving between pages */
  // Where the browser can animate a page change, carry a post's title from the
  // list it was in to the top of its page, and back again.
  const page = (url) => new URL(url, location.href).pathname.replace(/\.html$/, "").replace(/\/index$/, "/");
  const titleOf = (url) => [...document.querySelectorAll("a.line-title")].find((a) => page(a.href) === page(url));
  const lend = (el, done) => { if (!el) return; el.style.viewTransitionName = "post-title"; done.finally(() => { el.style.viewTransitionName = ""; }); };
  addEventListener("pageswap", (e) => {
    if (e.viewTransition && e.activation?.entry?.url) lend(titleOf(e.activation.entry.url), e.viewTransition.finished);
  });
  addEventListener("pagereveal", (e) => {
    const from = window.navigation?.activation?.from?.url;
    if (e.viewTransition && from) lend(titleOf(from), e.viewTransition.ready);
  });
})();
