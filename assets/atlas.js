/* The homepage atlas: layout, camera, scan line, flow control, and field sheet.
 * terrain.js draws the ground; everything with text or focus lives in the DOM. */
(() => {
  const root = document.getElementById("atlas");
  if (!root) return;

  const $ = (s, el = root) => el.querySelector(s);
  const canvas = $(".atlas-ground");
  const title = $(".atlas-title");
  const sheet = $(".sheet");
  const flow = $("#flow");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const lost = root.classList.contains("atlas-lost");
  const REGION = { chem: 0, shiny: 1, agents: 2, home: 3 };

  const COLORS = {
    uLowD: ["#B9D2A0", "#C9D3A2", "#CDD39B", "#BFCBA6"],
    uMidD: ["#86B994", "#E2A48A", "#E3BE7C", "#B597B3"],
    uTopD: ["#EDF3E6", "#FAEBE0", "#FBF3DC", "#F1E6EE"],
    uInkN: ["#42E3AC", "#F46E57", "#F7B538", "#DE85D4"],
    waterDay: "#CBE1E3",
    shoalDay: "#A2D1D3",
    waterNight: "#0B1A24"
  };

  /* Default column from van-deemter-lab: A, B, C in micrometers and mm/s,
   * 150 mm long. H is smallest at u = 1 mm/s, where N = 7,500 plates. */
  const column = { A: 8, B: 6, C: 6, L: 150 };
  const plateHeight = (u) => column.A + column.B / u + column.C * u;
  const H_MIN = plateHeight(Math.sqrt(column.B / column.C));
  const broadening = (logu) => Math.sqrt(plateHeight(10 ** logu) / H_MIN);

  const spots = [...root.querySelectorAll(".place")];
  const most = Math.max(1, ...spots.map((el) => Number(el.dataset.commits)));
  const places = spots.map((el) => {
    const n = (v) => v.split(",").map(Number);
    const rel = el.dataset.height ? Number(el.dataset.height) : Math.sqrt(Number(el.dataset.commits) / most);
    return {
      el,
      id: el.dataset.id,
      name: $(".place-text", el).firstChild.textContent,
      region: REGION[el.dataset.island],
      rel,
      wide: n(el.dataset.wide),
      tall: n(el.dataset.tall),
      button: $("button", el)
    };
  });

  let ground = null;
  let W = 0, H = 0, unit = 1, tall = false, dpr = 1, quality = 0;
  let traceTop = 0, quiet = null, ridgeScale = 1, ridgeKey = "";
  const cam = { x: 0, y: 0, z: 1 };
  const camTo = { x: 0, y: 0, z: 1 };
  let flight = null;
  let logu = 0;
  let night = 0, nightTo = 0;
  let scan = 0, scanTo = null, scanSpan = [0, 0];
  let open = null;
  let visible = true;
  let canoe = null, remoor = false;

  const isDark = () => document.body.classList.contains("quarto-dark");
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const toScreen = (x, y) => [(x - cam.x) * cam.z + W / 2, (y - cam.y) * cam.z + H / 2];

  /* ------------------------------------------------------------- layout */
  // Choose by the window, not the map: the tall layout sets the map's own
  // height, so measuring that would keep it tall forever. The limits match
  // the height of .atlas in site.css.
  const wantsTall = () => root.clientWidth < 860 || root.clientWidth / Math.min(1080, Math.max(700, innerHeight)) < 1.05;
  function layout() {
    tall = wantsTall();
    root.classList.toggle("is-tall", tall);
    const r = root.getBoundingClientRect();
    W = Math.round(r.width);
    H = Math.round(r.height);
    const trace = $(".atlas-trace");
    const traceH = trace ? trace.getBoundingClientRect().height : 0;
    traceTop = H - traceH;
    let top = 0, bottom = H - traceH * 0.62;
    if (tall && title) top = title.offsetTop + title.offsetHeight + 34;
    unit = tall ? Math.min(W / 610, 1.2) : Math.min(W / 1440, (bottom - top) / 760);
    for (const p of places) {
      const [fx, fy] = tall ? p.tall : p.wide;
      p.x = fx * W;
      p.y = top + fy * (bottom - top);
      p.amp = 0.16 + 1.12 * p.rel;
      p.sigma = (16 + 22 * p.rel) * unit;
    }
    if (places.length) ridgeScale = (tall ? 62 : 98) / Math.max(...places.map((p) => allRows(p.x, 1)));
    ridgeKey = "";
    if (places.length) scanSpan = [Math.min(...places.map((p) => p.y)), Math.max(...places.map((p) => p.y))];
    if (!scan) scan = mix(scanSpan[0], scanSpan[1], 0.12);
    if (!open) Object.assign(camTo, { x: W / 2, y: H / 2, z: 1 });
    else aimAt(open);
    Object.assign(cam, camTo);
    flight = null;

    const water = $(".water-name");
    if (water) {
      const [fx, fy] = tall ? [0.76, 0.395] : [0.632, 0.53];
      water._x = fx * W;
      water._y = top + fy * (bottom - top);
    }
    dpr = Math.min(window.devicePixelRatio || 1, [2, 1.25, 1][quality]);
    if (ground) {
      ground.unit = unit;
      ground.peaks = lost
        ? [{ x: W * 0.80, y: H * 0.60, amp: 0.36, sigma: 17 * unit, region: 0, tail: 0.3, shelf: 0.26, lamp: 1 }]
        : places.map((p) => ({ x: p.x, y: p.y, amp: p.amp, sigma: p.sigma, region: p.region, tail: 0.35, shelf: 0.3, lamp: p.id === "spaceship-earth" ? 0 : 1 }));
      const lamp = places.find((p) => p.id === "suppose");
      ground.beam = lamp ? { x: lamp.x + SHOAL[0] * unit, y: lamp.y + (SHOAL[1] - 25) * unit } : null;
      const t = title.getBoundingClientRect(), r0 = root.getBoundingClientRect();
      quiet = [t.left - r0.left, t.top - r0.top, t.right - r0.left, t.bottom - r0.top];
      ground.quiet = quiet;
      ground.resize(W, H, dpr);
      ground.dirty = true;
    }
    for (const p of places) p.el.classList.toggle("is-flipped", p.x + p.button.offsetWidth + 4 > W);
    remoor = true;
    if (light) light._place();
  }

  /* ------------------------------------------------- small landmarks */
  const SHOAL = [-44, 20]; // lighthouse, relative to the summit of suppose
  const LANDMARKS = {
    lighthouse: `<svg viewBox="0 0 26 44"><path class="lm-shade" d="M5 43q9 3 19-1l-3-3H7z"/><path class="lm-wall" d="M8.4 41 10 15h6l1.6 26z"/><path class="lm-band" d="M9.6 22h6.8l.35 5.6h-7.5zM8.9 33h8.2l.35 5.6H8.55z"/><path class="lm-ink" d="M8.6 15h8.8v-1.8H8.6z"/><path class="lm-lamp" d="M10.4 13.2h5.2V8.4h-5.2z"/><path class="lm-roof" d="M9 8.4h8L13 3.4z"/></svg>`,
    cabin: `<svg viewBox="0 0 38 34"><path class="lm-smoke" d="M27 9q3-2.400 0-4.500t1.500-4"/><path class="lm-shade" d="M6 32h29l-3-4H8z"/><path class="lm-wall" d="M7 17h22v14H7z"/><path class="lm-ink" d="M24.500 8h3.600v7h-3.600z"/><path class="lm-roof" d="M3.500 18.500 18 7l14.500 11.500-2 1.800L18 10.600 5.500 20.300z"/><path class="lm-lamp" d="M10.500 21h5v5h-5z"/><path class="lm-ink" d="M20 21h5v10h-5z"/></svg>`,
    sphere: `<svg viewBox="0 0 40 44"><path class="lm-shade" d="M8 42h27l-4-4H11z"/><path class="lm-leg" d="m11 28-5 13h4l5-10zM29 28l5 13h-4l-5-10zM18 33h4v8h-4z"/><circle class="lm-ball" cx="20" cy="18" r="15"/><path class="lm-facet" d="M20 3l-7 7 14 0zM13 10l-7.500 6.500L15 21zM27 10l7.500 6.500L25 21zM13 10h14l-7 9zM15 21l5-2 5 2-5 11.500zM5.500 16.500 15 21l-6.500 7zM34.500 16.500 25 21l6.500 7z"/></svg>`
  };
  const light = (() => {
    if (!places.length) return null;
    const list = $(".places");
    const mk = (kind, host, dx, dy, w) => {
      const s = document.createElement("li");
      s.className = `landmark landmark-${kind}`;
      s.setAttribute("aria-hidden", "true");
      s.innerHTML = LANDMARKS[kind];
      list.append(s);
      return { s, host, dx, dy, w };
    };
    const by = (id) => places.find((p) => p.id === id);
    const all = [
      mk("lighthouse", by("suppose"), SHOAL[0], SHOAL[1], 20),
      mk("cabin", by("menagerie"), 0, 9, 31),
      mk("sphere", by("spaceship-earth"), 0, 11, 34)
    ].filter((d) => d.host);
    return {
      _place() {
        for (const d of all) {
          const [x, y] = toScreen(d.host.x + d.dx * unit, d.host.y + d.dy * unit);
          const k = Math.max(0.78, unit) * cam.z;
          d.s.style.width = `${d.w * k}px`;
          d.s.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        }
      }
    };
  })();

  /* ---------------------------------------------- scan line and trace */
  // The whole map collapsed onto one axis: what a one-dimensional run would show.
  function allRows(x, smear) {
    let sum = 0;
    for (const p of places) {
      const d = x - p.x, s = p.sigma * smear * (d > 0 ? 1.35 : 1);
      sum += (p.amp / smear) * Math.exp((-0.5 * d * d) / (s * s));
    }
    return sum;
  }
  function drawRidge(h, base) {
    const smear = broadening(logu);
    const key = [cam.x, cam.z, smear, W].map((v) => v.toFixed(3)).join();
    if (key === ridgeKey) return;
    ridgeKey = key;
    let d = `M0 ${h}`;
    for (let x = 0; x <= W; x += 4) d += `L${x} ${(base - allRows((x - W / 2) / cam.z + cam.x, smear) * ridgeScale).toFixed(1)}`;
    traceRidge.setAttribute("d", `${d}L${W} ${h}Z`);
  }

  const scanWater = $(".scan-water"), scanLand = $(".scan-land"), scanHalo = $(".scan-halo");
  const traceRidge = $(".trace-ridge"), traceLine = $(".trace-line"), traceFill = $(".trace-fill"), traceLabels = $(".trace-labels");
  const labels = traceLabels
    ? places.map((p) => {
        const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
        t.setAttribute("text-anchor", "middle");
        t.textContent = p.name;
        traceLabels.append(t);
        return t;
      })
    : [];

  function drawScan() {
    if (!traceLine || !ground) return;
    const sy = (scan - cam.y) * cam.z + H / 2;
    const row = ground.row(sy);
    const lift = 13 * unit * cam.z;
    const rise = tall ? 44 : 64;
    const h = $(".atlas-trace").clientHeight;
    const base = h - 16;
    drawRidge(h, base);
    let land = "", water = "", trace = `M0 ${base}`, on = false, wet = false;
    // Over open water the scan line is only a dotted hint; stop it short of the title.
    const from = !open && quiet && sy > quiet[1] - 12 && sy < quiet[3] + 8 ? quiet[2] + 18 : 0;
    for (let x = 0; x <= W; x += 2) {
      const v = row[Math.min(W - 1, x) * 4];
      const up = Math.max(0, v);
      const y = (sy - up * lift).toFixed(1);
      if (v > 0) { land += `${on ? "L" : "M"}${x} ${y}`; on = true; wet = false; }
      else { on = false; if (x < from) { trace += `L${x} ${(base + Math.sin(x * 12.9898) * 0.45).toFixed(1)}`; continue; } water += `${wet ? "L" : "M"}${x} ${y}`; wet = true; }
      const jitter = Math.sin(x * 12.9898) * 0.45;
      trace += `L${x} ${(base - up * rise + jitter).toFixed(1)}`;
    }
    scanLand.setAttribute("d", land);
    scanHalo.setAttribute("d", land);
    scanWater.setAttribute("d", water);
    traceLine.setAttribute("d", trace);
    traceFill.setAttribute("d", `${trace}L${W} ${h}L0 ${h}Z`);

    // Name a peak on the trace while the scan line is crossing it.
    const near = places
      .map((p, i) => {
        const [x, y] = toScreen(p.x, p.y);
        const reach = p.sigma * cam.z * 1.15;
        return { i, x, strength: Math.max(0, 1 - Math.abs(y - sy) / reach) };
      })
      .sort((a, b) => b.strength - a.strength);
    const taken = [];
    for (const n of near) {
      const el = labels[n.i];
      const x = Math.max(48, Math.min(W - 48, n.x));
      const clash = taken.some((t) => Math.abs(t - x) < 74);
      const shown = n.strength > 0.08 && !clash && n.x > 0 && n.x < W;
      el.style.opacity = shown ? Math.min(1, n.strength * 2.2) : 0;
      if (!shown) continue;
      taken.push(x);
      let peak = 0;
      for (let d = -14; d <= 14; d += 2) peak = Math.max(peak, row[Math.max(0, Math.min(W - 1, Math.round(n.x) + d)) * 4]);
      el.setAttribute("x", x);
      el.setAttribute("y", base - peak * rise - 9);
    }
  }

  function placeLabels() {
    root.style.setProperty("--zoom", cam.z.toFixed(3));
    for (const p of places) {
      const [x, y] = toScreen(p.x, p.y);
      p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    const water = $(".water-name");
    if (water) {
      const [x, y] = toScreen(water._x, water._y);
      water.style.visibility = cam.z > 1.02 && (y < 110 || y > traceTop - 30) ? "hidden" : ""; // clear of the menu
      water.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%,-50%) rotate(-7deg) scale(${cam.z})`;
    }
    if (light) light._place();
  }

  /* -------------------------------------------------------- flow control */
  function drawFlow() {
    if (!flow) return;
    const lo = Number(flow.min), hi = Number(flow.max);
    const X = (l) => 8 + ((l - lo) / (hi - lo)) * 244;
    const top = plateHeight(10 ** lo);
    const Y = (l) => 68 - ((plateHeight(10 ** l) - H_MIN) / (top - H_MIN)) * 58;
    const curve = $(".flow-curve");
    if (!curve.getAttribute("d")) {
      let d = "";
      for (let i = 0; i <= 90; i++) { const l = lo + ((hi - lo) * i) / 90; d += `${i ? "L" : "M"}${X(l).toFixed(1)} ${Y(l).toFixed(1)}`; }
      curve.setAttribute("d", d);
    }
    const dot = $(".flow-dot"), drop = $(".flow-drop");
    dot.setAttribute("cx", X(logu)); dot.setAttribute("cy", Y(logu));
    drop.setAttribute("x1", X(logu)); drop.setAttribute("x2", X(logu)); drop.setAttribute("y1", Y(logu));
    const u = 10 ** logu;
    const label = `${u < 1 ? u.toFixed(2) : u.toFixed(1)} mm/s`;
    $("#flow-out").textContent = label;
    flow.setAttribute("aria-valuetext", label);
  }

  function noteFlow() {
    const plates = Math.round((column.L * 1000) / plateHeight(10 ** logu) / 100) * 100;
    const n = plates.toLocaleString("en-US");
    $("#flow-note").textContent =
      Math.abs(logu) < 0.09 ? `The optimum: ${n} plates, and every peak stands clear.`
      : logu < 0 ? `Too slow. Diffusion has time to spread the peaks. ${n} plates.`
      : `Too fast. Mass transfer can't keep up. ${n} plates.`;
  }

  function setFlow(v, fromUser) {
    logu = v;
    if (ground) { ground.smear = broadening(v); ground.dirty = true; }
    drawFlow();
    if (fromUser) noteFlow();
  }

  /* ------------------------------------------------------ flying & sheet */
  function aimAt(p) {
    const z = tall ? 1.7 : 1.95;
    const sx = tall ? W * 0.5 : W * 0.68;
    // In portrait the sheet sits along the bottom, so aim just above it.
    const sy = tall ? H - sheet.offsetHeight - 14 - 130 : H * 0.44;
    Object.assign(camTo, { z, x: p.x - (sx - W / 2) / z, y: p.y - (sy - H / 2) / z });
  }

  function fly(ms = 1100) {
    if (still.matches) { Object.assign(cam, camTo); flight = null; if (ground) ground.dirty = true; placeLabels(); wake(); return; }
    flight = { from: { ...cam }, t0: performance.now(), ms };
    wake();
  }

  function show(p) {
    if (open) open.el.classList.remove("is-open");
    open = p;
    p.el.classList.add("is-open");
    root.classList.add("has-sheet");
    const i = places.indexOf(p);
    const next = places[(i + 1) % places.length];
    sheet.replaceChildren($("template", p.el).content.cloneNode(true));
    sheet.dataset.island = p.el.dataset.island;
    sheet.insertAdjacentHTML("afterbegin", '<button type="button" class="sheet-close sheet-back" aria-label="Close"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13"/></svg></button>');
    sheet.insertAdjacentHTML("beforeend", `<div class="sheet-nav"><button type="button" class="sheet-back">Back to the map</button><button type="button" class="sheet-next">Next: ${next.name}</button></div>`);
    if (p.id === "menagerie") sheet.querySelector(".sheet-blurb").insertAdjacentElement("afterend", animals());
    sheet.hidden = false;
    aimAt(p);
    scanTo = p.y;
    fly();
    $(".sheet-title", sheet).focus({ preventScroll: true });
    if (tall) sheet.scrollIntoView({ block: "end", behavior: still.matches ? "auto" : "smooth" });
  }

  function hide() {
    if (!open) return;
    const p = open;
    open = null;
    p.el.classList.remove("is-open");
    root.classList.remove("has-sheet");
    sheet.hidden = true;
    scanTo = null;
    Object.assign(camTo, { x: W / 2, y: H / 2, z: 1 });
    fly(900);
    p.button.focus({ preventScroll: true });
  }

  function animals() {
    const cat = '<path d="M5 27V15.500q0-3 1.800-4.800L6.500 4.500l4 2.800h4l4-2.800-.3 6.200q1.800 1.800 1.800 4.800 0 3-1.500 4.800V27h-3v-4H9.500v4zM19.500 23q7 1 6-7 -.2-3 2-3"/>';
    const dog = '<path d="M4 14.500 3 9l4-3.500 6 .5 2.500 5H26l4-4.500q1 5-2 8.500v13h-3.500V21H13v7H9.500V15.500z"/>';
    const box = document.createElement("div");
    box.className = "animals";
    ["dog", "cat", "cat", "cat", "cat"].forEach((k, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `animal animal-${k}`;
      b.style.setProperty("--i", i);
      b.setAttribute("aria-label", k === "dog" ? "Pet the dog" : `Pet cat ${i}`);
      b.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true">${k === "dog" ? dog : cat}</svg><span aria-hidden="true">${k === "dog" ? "woof" : ["mrrp", "purr", "mew", "…"][i - 1]}</span>`;
      b.addEventListener("click", () => { b.classList.remove("is-petted"); void b.offsetWidth; b.classList.add("is-petted"); });
      box.append(b);
    });
    return box;
  }

  /* ------------------------------------------------------------- canoe */
  function launch() {
    if (!ground) return;
    const el = document.createElement("div");
    el.className = "canoe";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = `<svg viewBox="-30 -30 60 40"><path class="canoe-wake" d="M-26 5q-7-1.500-13 .5M-27 8q-9-1-17 1.500"/><path class="canoe-shade" d="M-24 6q24 5 48 0l-3 3q-21 3-42 0z"/><g class="canoe-boat"><path class="canoe-oar" d="M1-15 9 6"/><path class="canoe-coat" d="M-8-1q-1-10 5-11 5 .5 5 11z"/><circle class="canoe-who" cx="-2.500" cy="-15" r="3.700"/><path class="canoe-hat" d="M-8-16h11l-2-1.200q-.5-3.800-3.500-3.800t-3.500 3.800z"/><path class="canoe-hull" d="M-25-7q2 8 7 12h36q5-4 7-12-3 5.500-10 6h-30q-7-.5-10-6z"/></g></svg>`;
    root.insertBefore(el, title);
    canoe = { el, x: 0, y: 0, a: -0.35, to: null, v: 0, moved: false };
  }

  // Start the canoe on open water, wherever that is at this screen size.
  function moor() {
    const [y0, y1] = scanSpan;
    const spots = lost ? [[0.5, H * 0.6], [0.3, H * 0.7]]
      : tall ? [[0.84, mix(y0, y1, 0.52)], [0.8, mix(y0, y1, 0.44)], [0.12, mix(y0, y1, 0.8)]]
      : [[0.545, H * 0.3], [0.52, H * 0.22], [0.6, H * 0.88]];
    const [fx, y] = spots.find(([x, sy]) => depthAt(x * W, sy) < -0.12) ?? spots[0];
    canoe.x = fx * W;
    canoe.y = y;
    placeCanoe(0);
  }

  const depthAt = (x, y) => {
    const [sx, sy] = toScreen(x, y);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return -1;
    return ground.row(sy)[Math.round(Math.min(W - 1, sx)) * 4];
  };

  function placeCanoe(dt) {
    if (!canoe) return;
    const c = canoe;
    if (c.to) {
      const dx = c.to.x - c.x, dy = c.to.y - c.y, d = Math.hypot(dx, dy);
      let turn = Math.atan2(dy, dx) - c.a;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      c.a += turn * Math.min(1, dt * 3.2);
      c.v = mix(c.v, Math.min(74, 14 + d) * Math.max(0.12, Math.cos(turn)), Math.min(1, dt * 2.4));
      const nx = c.x + Math.cos(c.a) * c.v * dt, ny = c.y + Math.sin(c.a) * c.v * dt;
      const ahead = depthAt(nx + Math.cos(c.a) * 20 * unit, ny + Math.sin(c.a) * 20 * unit);
      if (d < 7 || (ahead > -0.045 && c.v > 1)) { c.to = null; }
      else { c.x = nx; c.y = ny; }
    } else c.v = mix(c.v, 0, Math.min(1, dt * 1.8));
    const [x, y] = toScreen(c.x, c.y);
    const k = Math.max(0.8, unit) * cam.z;
    c.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(k * (Math.cos(c.a) < 0 ? -1 : 1)).toFixed(3)}, ${k.toFixed(3)})`;
    c.el.style.setProperty("--wake", Math.min(1, c.v / 50).toFixed(2));
    c.el.classList.toggle("is-paddling", !!c.to);
  }

  /* -------------------------------------------------------------- frame */
  let raf = 0, last = 0, slow = 0, clock = 0;
  const intro = { t0: 0, on: false };

  function frame(now) {
    raf = 0;
    if (!visible || document.hidden || !ground) return;
    const moving = flight || intro.on || Math.abs(night - nightTo) > 0.001 || (canoe && (canoe.to || canoe.v > 1));
    // Open water only needs about 30 frames a second.
    if (!moving && scanTo === null && now - last < 30) { wake(); return; }
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
    if (moving && last && now - last > 42) { if (++slow > 14 && quality < 2) { quality++; slow = 0; layout(); } } else slow = Math.max(0, slow - 1);
    last = now;
    if (!still.matches) clock += dt;

    if (intro.on) {
      const t = Math.min(1, (now - intro.t0) / 2600);
      setFlow(mix(1.097, 0, ease(t)));
      flow.value = logu;
      if (t === 1) intro.on = false;
    }
    if (flight) {
      const t = Math.min(1, (now - flight.t0) / flight.ms), k = ease(t);
      const z = flight.from.z * (camTo.z / flight.from.z) ** k;
      // Move the center in step with the zoom so the path stays straight on screen.
      const s = Math.abs(camTo.z - flight.from.z) < 1e-3 ? k : (1 / flight.from.z - 1 / z) / (1 / flight.from.z - 1 / camTo.z);
      cam.x = mix(flight.from.x, camTo.x, s);
      cam.y = mix(flight.from.y, camTo.y, s);
      cam.z = z;
      ground.dirty = true;
      if (t === 1) flight = null;
      placeLabels();
    }
    if (Math.abs(night - nightTo) > 0.001) {
      night = still.matches ? nightTo : night + Math.sign(nightTo - night) * Math.min(Math.abs(nightTo - night), dt / 1.3);
      ground.night = ease(night);
      ground.reliefDirty = true;
    }
    if (!lost) {
      const drift = mix(scanSpan[0], scanSpan[1], 0.5 - 0.5 * Math.cos(clock * 0.16 + 0.7));
      const goal = scanTo ?? drift;
      scan = still.matches ? (scanTo ?? scan) : scan + (goal - scan) * Math.min(1, dt * (scanTo === null ? 1.6 : 11));
    }
    ground.cam = cam;
    ground.render(clock, COLORS);
    if (remoor && canoe && !canoe.moved && !flight && !intro.on) { remoor = false; moor(); }
    if (canoe) placeCanoe(dt);
    drawScan();
    if (!still.matches || moving) wake();
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };

  /* -------------------------------------------------------------- start */
  function start() {
    try {
      ground = new window.Terrain(canvas);
    } catch (e) {
      root.classList.add("no-ground");
    }
    night = nightTo = isDark() ? 1 : 0;
    if (ground) ground.night = night;
    layout();
    drawFlow();
    placeLabels();
    if (ground) {
      launch();
      ground.cam = cam;
      if (flow && !still.matches && scrollY < H * 0.6) { intro.on = true; intro.t0 = performance.now() + 250; setFlow(1.097); }
      ground.render(0, COLORS);
      moor();
      drawScan();
    }
    root.classList.add("is-ready");
    wake();
  }

  new ResizeObserver(() => {
    const r = root.getBoundingClientRect();
    if (Math.round(r.width) === W && Math.round(r.height) === H) return;
    layout(); placeLabels(); wake();
  }).observe(root);
  // The tall map ignores the window's height, so watch for that change here.
  addEventListener("resize", () => { if (wantsTall() !== tall) { layout(); placeLabels(); wake(); } });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { last = performance.now(); wake(); } }).observe(root);
  document.addEventListener("visibilitychange", () => { last = performance.now(); wake(); });
  new MutationObserver(() => { nightTo = isDark() ? 1 : 0; wake(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); ground = null; });
  canvas.addEventListener("webglcontextrestored", () => { try { ground = new window.Terrain(canvas); ground.night = night; ground.smear = broadening(logu); W = 0; layout(); wake(); } catch { root.classList.add("no-ground"); } });

  const localY = (e) => e.clientY - root.getBoundingClientRect().top;
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || open) return;
    if (e.target.closest(".flow, .sheet")) { scanTo = null; return; }
    const y = localY(e);
    const p = e.target.closest(".place") && places.find((d) => d.el === e.target.closest(".place"));
    scanTo = p ? p.y : Math.max(12, Math.min(traceTop + 30, y));
    wake();
  });
  root.addEventListener("pointerleave", () => { if (!open) scanTo = null; });
  canvas.addEventListener("click", (e) => {
    if (open) { hide(); return; }
    if (!canoe || still.matches) return;
    const r = root.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    canoe.moved = true;
    canoe.to = { x: (sx - W / 2) / cam.z + cam.x, y: (sy - H / 2) / cam.z + cam.y };
    wake();
  });

  for (const p of places) {
    p.button.addEventListener("click", () => show(p));
    p.button.addEventListener("focus", () => { if (!open) { scanTo = p.y; wake(); } });
    p.button.addEventListener("blur", () => { if (!open) scanTo = null; });
  }
  if (flow) flow.addEventListener("input", () => {
    intro.on = false;
    let v = Number(flow.value);
    if (Math.abs(v) < 0.045) v = 0; // settle into the minimum
    setFlow(v, true);
    wake();
  });
  if (sheet) {
    sheet.addEventListener("click", async (e) => {
      if (e.target.closest(".sheet-back")) hide();
      if (e.target.closest(".sheet-next")) show(places[(places.indexOf(open) + 1) % places.length]);
      const copy = e.target.closest(".copy");
      if (copy) {
        const code = copy.parentElement.querySelector("code");
        try {
          await navigator.clipboard.writeText(code.textContent);
          copy.textContent = "Copied";
        } catch {
          getSelection().selectAllChildren(code);
          copy.textContent = "Press ⌘C";
        }
        setTimeout(() => { copy.textContent = "Copy"; }, 1800);
      }
    });
    document.addEventListener("keydown", (e) => {
      if (!open || !visible || e.target.closest("input, textarea, [role=combobox]")) return;
      if (e.key === "Escape") { e.preventDefault(); hide(); }
      if (e.key === "ArrowRight") show(places[(places.indexOf(open) + 1) % places.length]);
      if (e.key === "ArrowLeft") show(places[(places.indexOf(open) - 1 + places.length) % places.length]);
    });
  }
  document.querySelectorAll("[data-goto]").forEach((b) =>
    b.addEventListener("click", () => {
      const p = places.find((d) => d.id === b.dataset.goto);
      if (!p) return;
      if (!tall) root.scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "start" });
      show(p);
    })
  );

  start();
  if (document.fonts) document.fonts.ready.then(() => { if (!open && tall) { layout(); placeLabels(); wake(); } });
})();
