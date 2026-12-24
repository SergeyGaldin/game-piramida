const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const rand = (a, b) => Math.random() * (b - a) + a;
const randInt = (a, b) => Math.floor(rand(a, b + 1));

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}

const LS_RECORDS = "piramida_records_v1";
const LS_NAME = "piramida_name_v1";

const PALETTE = [
  { name: "Красный", hex: "#e74c3c" },
  { name: "Синий", hex: "#3498db" },
  { name: "Зелёный", hex: "#2ecc71" },
  { name: "Жёлтый", hex: "#f1c40f" },
  { name: "Оранжевый", hex: "#e67e22" },
  { name: "Фиолетовый", hex: "#9b59b6" },
  { name: "Бирюзовый", hex: "#1abc9c" },
  { name: "Розовый", hex: "#ff6fa5" },
];

const LEVEL_CFG = {
  1: { title: "Размер", mult: 1, perRing: 10, penalty: 5, bonus: 50 },
  2: { title: "Цвет", mult: 1.5, perRing: 15, penalty: 10, bonus: 75 },
  3: { title: "Порядок", mult: 2, perRing: 20, penalty: 15, bonus: 100 },
};
const ROUNDS_PER_LEVEL = 3;
const ROUND_TIME = [30, 25, 20];

const S = {
  name: "",
  admin: false,
  score: 0,
  level: 1,
  round: 1,
  timeLeft: 0,
  timerId: null,
  running: false,
  paused: false,
  roundData: null,
  animId: null,
  transitionTimeout: null,
};

/* ---------------- Хранилище ---------------- */
function loadRecords() {
  try {
    const raw = localStorage.getItem(LS_RECORDS);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    return [];
  }
}
function saveRecord(rec) {
  const arr = loadRecords();
  arr.push(rec);
  arr.sort((a, b) => b.score - a.score);
  localStorage.setItem(LS_RECORDS, JSON.stringify(arr.slice(0, 25)));
}

/* ---------------- Интерфейс ---------------- */
function showPage(id) {
  $$(".page").forEach((p) => p.classList.toggle("active", p.id === id));
}

function updateHUD() {
  $("#hudName").textContent = S.name || "—";
  $("#hudLevel").textContent = S.level + " · " + LEVEL_CFG[S.level].title;
  $("#hudRound").textContent = S.round + "/" + ROUNDS_PER_LEVEL;
  $("#hudScore").textContent = S.score;

  const t = Math.max(0, Math.ceil(S.timeLeft));
  const el = $("#hudTime");
  el.textContent = t + " с";
  el.parentElement.classList.toggle("low", t <= 10 && t > 0);
}

function setPrompt(html) {
  $("#prompt").innerHTML = html;
}

let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1500);
}

function addScore(v) {
  S.score = Math.max(0, S.score + v);
  updateHUD();
  const el = $("#hudScore");
  el.classList.remove("bump");
  void el.offsetWidth;
  el.classList.add("bump");
}

function shakeEl(el, dur = 400) {
  el.classList.add("shake");
  setTimeout(() => el.classList.remove("shake"), dur);
}

function animateTo(el, x, y, dur = 260) {
  el.style.transition = `left ${dur}ms cubic-bezier(.22,.9,.3,1), top ${dur}ms cubic-bezier(.22,.9,.3,1)`;
  el.style.left = x + "px";
  el.style.top = y + "px";
  clearTimeout(el._trTimer);
  el._trTimer = setTimeout(() => {
    el.style.transition = "";
  }, dur + 40);
}

function stopAnim() {
  if (S.animId) {
    cancelAnimationFrame(S.animId);
    S.animId = null;
  }
}

/* ---------------- Таймер ---------------- */
function startTimer(seconds) {
  clearInterval(S.timerId);
  S.timeLeft = seconds;
  updateHUD();

  S.timerId = setInterval(() => {
    if (!S.running) return;
    if (S.paused) return;

    S.timeLeft -= 0.1;

    if (S.timeLeft <= 0) {
      S.timeLeft = 0;
      updateHUD();
      clearInterval(S.timerId);
      endGame("time");
      return;
    }
    updateHUD();
  }, 100);
}

/* ---------------- Переходы между стадиями ---------------- */
function scheduleTransition(fn, delay) {
  if (S.transitionTimeout) clearTimeout(S.transitionTimeout);
  S.transitionTimeout = setTimeout(() => {
    S.transitionTimeout = null;
    if (S.running) fn();
  }, delay);
}

function clearTransition() {
  if (S.transitionTimeout) {
    clearTimeout(S.transitionTimeout);
    S.transitionTimeout = null;
  }
}

/* ---------------- Поток игры ---------------- */
function startNewGame(name) {
  S.name = name;
  S.admin = name.trim().toLowerCase() === "admin";
  S.score = 0;
  S.level = 1;
  S.round = 1;
  S.running = true;
  S.paused = false;

  localStorage.setItem(LS_NAME, name);
  $("#adminBar").classList.toggle("hidden", !S.admin);

  showPage("page-game");
  startLevel(1);
}

function startLevel(n) {
  if (!LEVEL_CFG[n]) return;

  clearTransition();
  stopAnim();
  clearInterval(S.timerId);

  S.level = n;
  S.round = 1;
  S.running = true;
  S.timeLeft = ROUND_TIME[0];
  updateHUD();

  startRound();
  showReadyOverlay(n);
}

function startRound() {
  stopAnim();

  const qh = $("#queueHint");
  if (qh) qh.classList.add("hidden");

  const pf = $("#playfield");
  pf.innerHTML = "";
  pf.className = "playfield level-" + S.level;
  S.roundData = null;

  S.timeLeft = ROUND_TIME[S.round - 1];
  updateHUD();

  if (S.level === 1) buildLevel1();
  else if (S.level === 2) buildLevel2();
  else buildLevel3();
}

function showReadyOverlay(n) {
  const cfg = LEVEL_CFG[n];
  $("#overlayTitle").textContent = `Уровень ${n} · ${cfg.title}`;
  $("#overlayTask").innerHTML = $("#prompt").innerHTML;
  $("#readyOverlay").classList.remove("hidden");
  S.paused = true;
  setTimeout(() => {
    try {
      $("#btnReady").focus();
    } catch (_) {}
  }, 60);
}

function hideReadyOverlay() {
  $("#readyOverlay").classList.add("hidden");
  S.paused = false;
  startTimer(ROUND_TIME[S.round - 1]);
}

function roundComplete() {
  stopAnim();
  clearInterval(S.timerId);

  const cfg = LEVEL_CFG[S.level];
  const timeBonus = Math.round(S.timeLeft * 2 * cfg.mult);
  const roundScore = Math.round(20 * cfg.mult) + timeBonus;

  addScore(roundScore);
  toast(`✅ Раунд пройден! +${roundScore}`);
  S.roundData = null;

  if (S.round < ROUNDS_PER_LEVEL) {
    S.round++;
    scheduleTransition(() => {
      startRound();
      startTimer(ROUND_TIME[S.round - 1]);
    }, 750);
  } else {
    levelComplete();
  }
}

function levelComplete() {
  stopAnim();
  clearInterval(S.timerId);

  const cfg = LEVEL_CFG[S.level];
  addScore(cfg.bonus);
  toast(`🏅 Уровень ${S.level} пройден! +${cfg.bonus}`);
  S.roundData = null;

  if (S.level < 3) {
    scheduleTransition(() => startLevel(S.level + 1), 1200);
  } else {
    scheduleTransition(() => endGame("win"), 900);
  }
}

function endGame(reason) {
  if (!S.running && reason !== "time") return;
  S.running = false;
  S.paused = false;

  clearTransition();
  stopAnim();
  clearInterval(S.timerId);
  $("#readyOverlay").classList.add("hidden");

  const score = Math.max(0, Math.round(S.score));

  if (reason !== "quit") {
    const now = new Date();
    const rec = {
      name: S.name,
      score: score,
      level: S.level,
      date:
        now.toLocaleDateString("ru-RU") +
        " " +
        now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }),
    };
    saveRecord(rec);
  }

  renderFinal(reason, score);
  showPage("page-final");
}

function goToStart(prefillName) {
  S.running = false;
  S.paused = false;
  clearTransition();
  stopAnim();
  clearInterval(S.timerId);
  $("#readyOverlay").classList.add("hidden");

  $("#playfield").innerHTML = "";
  $("#prompt").innerHTML = "";

  showPage("page-start");

  const inp = $("#nameInput");
  inp.value = prefillName ? S.name : "";
  $("#startError").textContent = "";
  inp.focus();
}

/* УРОВЕНЬ 1 — РАЗМЕР (drag & drop) */
function buildLevel1() {
  const pf = $("#playfield");
  const W = pf.clientWidth;
  const H = pf.clientHeight;
  const N = 5;

  const sizes = [];
  let guard = 0;
  while (sizes.length < N && guard++ < 600) {
    const s = randInt(46, 132);
    if (!sizes.some((x) => Math.abs(x - s) < 14)) sizes.push(s);
  }
  sizes.sort((a, b) => a - b);
  while (sizes.length < N) sizes.push(150 + sizes.length * 8);

  const colors = shuffle(PALETTE).slice(0, N);

  const baseW = 240,
    baseH = 18;
  const base = document.createElement("div");
  base.className = "base";
  base.id = "pyramid-base";
  base.style.width = baseW + "px";
  base.style.height = baseH + "px";
  base.style.left = W / 2 - baseW / 2 + "px";
  base.style.top = H - 34 + "px";
  pf.appendChild(base);

  const rd = {
    type: 1,
    sizes,
    rings: [],
    nextRank: N - 1,
    placed: 0,
    stackIndex: 0,
    stackCX: W / 2,
    stackTopY: H - 34,
  };
  S.roundData = rd;

  sizes.forEach((size, rank) => {
    const el = document.createElement("div");
    el.className = "ring draggable";
    el.style.width = size + "px";
    el.style.height = size + "px";
    el.style.setProperty("--c", colors[rank].hex);
    el.dataset.rank = rank;

    let x,
      y,
      ok = false,
      tries = 0;
    while (!ok && tries++ < 250) {
      x = rand(8, Math.max(9, W - size - 8));
      y = rand(8, Math.max(9, H - size - 80));
      ok = !rd.rings.some((r) => {
        const rx = parseFloat(r.el.style.left) + r.size / 2;
        const ry = parseFloat(r.el.style.top) + r.size / 2;
        return (
          Math.hypot(rx - (x + size / 2), ry - (y + size / 2)) <
          (r.size + size) / 2 + 8
        );
      });
    }

    el.style.left = x + "px";
    el.style.top = y + "px";
    el.style.zIndex = 5;
    el.dataset.homeX = x;
    el.dataset.homeY = y;

    const ring = { el, size, rank, color: colors[rank], placed: false };
    rd.rings.push(ring);
    pf.appendChild(el);
    makeDraggable(ring);
  });

  setPrompt(
    "Уровень 1 · <b>Размер</b> — перетащи кольца на основание " +
      "от <b>самого большого</b> к <b>самому маленькому</b>. " +
      "Ошибка: −" +
      LEVEL_CFG[1].penalty +
      " баллов.",
  );
}

function makeDraggable(ring) {
  const el = ring.el;
  let dragging = false,
    dx = 0,
    dy = 0;

  el.addEventListener("pointerdown", (e) => {
    if (!S.running || S.paused || ring.placed) return;
    dragging = true;
    try {
      el.setPointerCapture(e.pointerId);
    } catch (_) {}

    const r = el.getBoundingClientRect();
    dx = e.clientX - r.left;
    dy = e.clientY - r.top;

    el.classList.add("dragging");
    el.style.transition = "";
    e.preventDefault();
  });

  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const pf = $("#playfield").getBoundingClientRect();
    const nx = e.clientX - pf.left - dx;
    const ny = e.clientY - pf.top - dy;
    el.style.left = nx + "px";
    el.style.top = ny + "px";

    const rd = S.roundData;
    if (rd) {
      const cx = nx + ring.size / 2;
      const cy = ny + ring.size / 2;
      const near = Math.hypot(cx - rd.stackCX, cy - (rd.stackTopY - 40)) < 130;
      const base = $("#pyramid-base");
      if (base) base.classList.toggle("hint", near);
    }
  });

  const finish = (e) => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove("dragging");
    try {
      el.releasePointerCapture(e.pointerId);
    } catch (_) {}

    const base = $("#pyramid-base");
    if (base) base.classList.remove("hint");

    dropOnBase(ring);
  };

  el.addEventListener("pointerup", finish);
  el.addEventListener("pointercancel", finish);
}

function dropOnBase(ring) {
  const rd = S.roundData;
  if (!rd || rd.type !== 1) return;

  const pfRect = $("#playfield").getBoundingClientRect();
  const r = ring.el.getBoundingClientRect();

  const cx = r.left - pfRect.left + r.width / 2;
  const cy = r.top - pfRect.top + r.height / 2;

  const dist = Math.hypot(cx - rd.stackCX, cy - (rd.stackTopY - 40));
  const TOL = 130;

  if (dist > TOL) {
    animateTo(ring.el, +ring.el.dataset.homeX, +ring.el.dataset.homeY, 260);
    return;
  }

  if (ring.rank === rd.nextRank) {
    ring.placed = true;
    rd.placed++;
    rd.nextRank--;

    const s = rd.stackIndex++;
    const d = ring.size;
    const bottomY = rd.stackTopY - s * 24;
    const cyT = bottomY - d / 2;
    const leftT = rd.stackCX - d / 2;
    const topT = cyT - d / 2;

    ring.el.classList.add("placed");
    ring.el.style.zIndex = 20 + s;
    animateTo(ring.el, leftT, topT, 300);

    setTimeout(() => {
      ring.el.classList.add("pop");
      setTimeout(() => ring.el.classList.remove("pop"), 400);
    }, 280);

    addScore(LEVEL_CFG[1].perRing);
    if (rd.placed === rd.sizes.length) roundComplete();
  } else {
    addScore(-LEVEL_CFG[1].penalty);
    shakeEl(ring.el, 420);
    animateTo(ring.el, +ring.el.dataset.homeX, +ring.el.dataset.homeY, 260);
    toast("❌ Не тот размер! −" + LEVEL_CFG[1].penalty);
  }
}

/* УРОВЕНЬ 2 — ЦВЕТ (двойной клик + наведение + полёт) */
function buildLevel2() {
  const pf = $("#playfield");
  const W = pf.clientWidth;
  const H = pf.clientHeight;

  const colors = shuffle(PALETTE).slice(0, 3);
  const target = colors[0];
  const totalTarget = 4;

  const rd = {
    type: 2,
    colors,
    target,
    items: [],
    collected: 0,
    totalTarget,
    speed: 0.9 + (S.round - 1) * 0.45,
  };
  S.roundData = rd;

  const list = [];
  for (let i = 0; i < totalTarget; i++) list.push(target);
  for (let i = 0; i < 4; i++) list.push(colors[1 + (i % 2)]);
  const shuffled = shuffle(list);

  shuffled.forEach((c) => {
    const size = randInt(54, 82);
    const el = document.createElement("div");
    el.className = "ring floating";
    el.style.width = size + "px";
    el.style.height = size + "px";
    el.style.setProperty("--c", c.hex);

    const x = rand(6, Math.max(7, W - size - 6));
    const y = rand(6, Math.max(7, H - size - 6));
    el.style.left = x + "px";
    el.style.top = y + "px";

    const ang = rand(0, Math.PI * 2);
    const item = {
      el,
      size,
      color: c,
      x,
      y,
      vx: Math.cos(ang) * rd.speed,
      vy: Math.sin(ang) * rd.speed,
      collected: false,
    };

    rd.items.push(item);
    pf.appendChild(el);

    el.addEventListener("mouseenter", () => {
      if (item.collected || S.paused) return;
      el.classList.add("hovered");
    });
    el.addEventListener("mouseleave", () => el.classList.remove("hovered"));
    el.addEventListener("dblclick", () => handleColorPick(item));
  });

  setPrompt(
    "Уровень 2 · <b>Цвет</b> — сделай <b>двойной клик</b> по всем кольцам цвета " +
      `<span class="swatch" style="background:${target.hex};color:${target.hex}"></span> ` +
      `<b style="color:${target.hex}">${target.name}</b> (${totalTarget} шт.). ` +
      "Ошибка: −" +
      LEVEL_CFG[2].penalty +
      " баллов.",
  );

  startFloat();
}

function startFloat() {
  const pf = $("#playfield");
  const rd = S.roundData;
  if (!pf || !rd || rd.type !== 2) return;

  let last = performance.now();

  const step = (now) => {
    if (!S.running || !S.roundData || S.roundData.type !== 2) {
      S.animId = null;
      return;
    }

    const dt = Math.min(3, (now - last) / 16.67);
    last = now;

    if (!S.paused) {
      const W = pf.clientWidth;
      const H = pf.clientHeight;

      rd.items.forEach((it) => {
        if (it.collected) return;
        it.x += it.vx * dt;
        it.y += it.vy * dt;

        if (it.x < 0) {
          it.x = 0;
          it.vx = Math.abs(it.vx);
        }
        if (it.y < 0) {
          it.y = 0;
          it.vy = Math.abs(it.vy);
        }
        if (it.x + it.size > W) {
          it.x = W - it.size;
          it.vx = -Math.abs(it.vx);
        }
        if (it.y + it.size > H) {
          it.y = H - it.size;
          it.vy = -Math.abs(it.vy);
        }

        it.el.style.left = it.x + "px";
        it.el.style.top = it.y + "px";
      });
    }

    S.animId = requestAnimationFrame(step);
  };

  stopAnim();
  S.animId = requestAnimationFrame(step);
}

function handleColorPick(item) {
  if (!S.running || S.paused || item.collected) return;
  const rd = S.roundData;
  if (!rd || rd.type !== 2) return;

  if (item.color.name === rd.target.name) {
    item.collected = true;
    rd.collected++;
    item.el.classList.add("collected");
    addScore(LEVEL_CFG[2].perRing);
    setTimeout(() => item.el.remove(), 450);
    if (rd.collected === rd.totalTarget) roundComplete();
  } else {
    addScore(-LEVEL_CFG[2].penalty);
    shakeEl(item.el, 420);
    item.vx = -item.vx * 1.25;
    item.vy = -item.vy * 1.25;
    toast("❌ Не тот цвет! −" + LEVEL_CFG[2].penalty);
  }
}

/* УРОВЕНЬ 3 — ПОРЯДОК (координация по времени + выбор кольца) */
function buildLevel3() {
  const pf = $("#playfield");
  const W = pf.clientWidth;
  const H = pf.clientHeight;
  const N = 4;

  const rawSizes = [120, 100, 80, 60];
  const sumRaw = rawSizes.reduce((a, s) => a + s, 0);
  const maxSum = Math.max(200, H - 100);
  const k = Math.min(1, maxSum / sumRaw);
  const scaled = rawSizes.map((s) => Math.round(s * k));

  const correctFirst = { size: scaled[0], rank: 0 };
  const rest = shuffle(
    scaled.slice(1).map((s, i) => ({ size: s, rank: i + 1 })),
  );
  const queue = [correctFirst, ...rest];

  const colors = shuffle(PALETTE).slice(0, N);

  const baseW = 300,
    baseH = 18;
  const base = document.createElement("div");
  base.className = "base";
  base.id = "pyramid-base";
  base.style.width = baseW + "px";
  base.style.height = baseH + "px";
  base.style.left = W / 2 - baseW / 2 + "px";
  base.style.top = H - 34 + "px";
  pf.appendChild(base);

  const mark = document.createElement("div");
  mark.className = "target-mark";
  mark.id = "target-mark";
  mark.style.width = "4px";
  mark.style.height = Math.max(180, H - 60) + "px";
  mark.style.left = W / 2 - 2 + "px";
  mark.style.top = "10px";
  pf.appendChild(mark);

  const tolByRound = [60, 50, 40];
  const baseSpeedByRound = [250, 400, 550];
  const r = Math.min(S.round, 3) - 1;

  const rd = {
    type: 3,
    total: N,
    origSizes: scaled,
    colors,
    queue,
    nextExpectedRank: 0,
    activeRing: null,
    stackIndex: 0,
    stackHeight: 0,
    baseCenterX: W / 2,
    baseTopY: H - 34,
    tolerance: tolByRound[r],
    baseSpeed: baseSpeedByRound[r],
    hintMode: S.round === 1,
  };
  S.roundData = rd;

  setPrompt(
    "Уровень 3 · <b>Порядок</b> — лови <b>ПРОБЕЛ</b> только <b>нужное</b> кольцо " +
      "(самое большое из оставшихся). <b>Enter</b> — сменить кольцо. " +
      "2 отскока — кольцо вернётся в стек. Промах: −" +
      LEVEL_CFG[3].penalty +
      ".",
  );

  updateQueueHint3(rd);
  spawnNextRing3();
}

function spawnNextRing3() {
  const pf = $("#playfield");
  const rd = S.roundData;
  if (!pf || !rd || rd.type !== 3) return;
  if (rd.queue.length === 0) return;
  if (rd.activeRing && !rd.activeRing.done) return;

  const next = rd.queue.shift();
  const fromRight = Math.random() < 0.5;

  const el = document.createElement("div");
  el.className = "ring ring-fly";
  el.style.width = next.size + "px";
  el.style.height = next.size + "px";

  const color = rd.colors[next.rank];
  el.style.setProperty("--c", color.hex);
  el.style.zIndex = 50;

  const startX = fromRight ? pf.clientWidth - next.size - 10 : 10;
  const y = rd.baseTopY - 110 - next.size / 2;

  el.style.left = startX + "px";
  el.style.top = y + "px";

  if (rd.hintMode && next.rank === rd.nextExpectedRank) {
    el.classList.add("ring-correct");
  }

  pf.appendChild(el);

  const speedBoost = next.rank * 30;
  const speedJitter = rand(0, 60);
  const speed = Math.max(120, rd.baseSpeed + speedBoost + speedJitter);

  rd.activeRing = {
    el,
    size: next.size,
    rank: next.rank,
    x: startX,
    y,
    vx: fromRight ? -speed : speed,
    passes: 0,
    done: false,
  };

  startFly3();
}

function startFly3() {
  const pf = $("#playfield");
  const rd = S.roundData;
  if (!pf || !rd || rd.type !== 3) return;

  let last = performance.now();

  const step = (now) => {
    if (!S.running || !S.roundData || S.roundData.type !== 3) {
      S.animId = null;
      return;
    }

    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    if (!S.paused) {
      const r = rd.activeRing;
      if (r && !r.done) {
        const W = pf.clientWidth;
        r.x += r.vx * dt;

        if (r.x < 5) {
          r.x = 5;
          r.vx = Math.abs(r.vx);
          r.passes++;
        }
        if (r.x + r.size > W - 5) {
          r.x = W - 5 - r.size;
          r.vx = -Math.abs(r.vx);
          r.passes++;
        }

        r.el.style.left = r.x + "px";

        const cx = r.x + r.size / 2;
        const dist = Math.abs(cx - rd.baseCenterX);
        const hit = dist <= rd.tolerance;

        const mark = $("#target-mark");
        if (mark) mark.classList.toggle("hit", hit);
        const base = $("#pyramid-base");
        if (base) base.classList.toggle("hint", hit);

        if (r.passes >= 2 && !r.done) {
          rd.queue.push({ size: r.size, rank: r.rank });
          r.el.remove();
          rd.activeRing = null;
          if (mark) mark.classList.remove("hit");
          if (base) base.classList.remove("hint");
          spawnNextRing3();
        }
      }
    }

    S.animId = requestAnimationFrame(step);
  };

  stopAnim();
  S.animId = requestAnimationFrame(step);
}

function tryCatch3() {
  const rd = S.roundData;
  if (!rd || rd.type !== 3) return;

  const r = rd.activeRing;
  if (!r || r.done) return;

  const cx = r.x + r.size / 2;
  const inZone = Math.abs(cx - rd.baseCenterX) <= rd.tolerance;

  if (!inZone) {
    addScore(-LEVEL_CFG[3].penalty);
    shakeEl(r.el, 350);
    toast("❌ Мимо! −" + LEVEL_CFG[3].penalty);
    return;
  }

  if (r.rank !== rd.nextExpectedRank) {
    addScore(-LEVEL_CFG[3].penalty);
    shakeEl(r.el, 350);
    toast("❌ Не то кольцо! −" + LEVEL_CFG[3].penalty);
    return;
  }

  r.done = true;
  rd.nextExpectedRank++;

  const mark = $("#target-mark");
  if (mark) mark.classList.remove("hit");
  const base = $("#pyramid-base");
  if (base) base.classList.remove("hint");

  const stackIdx = rd.stackIndex++;
  const targetLeft = rd.baseCenterX - r.size / 2;
  const bottomY = rd.baseTopY - rd.stackHeight;
  const targetTop = bottomY - r.size;
  rd.stackHeight += r.size;

  r.el.style.transition =
    "left 250ms ease, top 320ms ease, transform 320ms ease";
  r.el.style.left = targetLeft + "px";
  r.el.style.top = targetTop + "px";
  r.el.style.transform = "scale(0.94)";

  addScore(LEVEL_CFG[3].perRing);
  updateQueueHint3(rd);

  setTimeout(() => {
    r.el.classList.add("placed");
    r.el.style.zIndex = 20 + stackIdx;
    r.el.style.transform = "";
    r.el.style.transition = "";

    rd.activeRing = null;

    if (rd.nextExpectedRank >= rd.total) {
      roundComplete();
    } else {
      spawnNextRing3();
    }
  }, 420);
}

function switchRing3() {
  const rd = S.roundData;
  if (!rd || rd.type !== 3) return;

  const r = rd.activeRing;
  if (!r || r.done) return;

  rd.queue.push({ size: r.size, rank: r.rank });
  r.el.remove();
  rd.activeRing = null;

  const mark = $("#target-mark");
  if (mark) mark.classList.remove("hit");
  const base = $("#pyramid-base");
  if (base) base.classList.remove("hint");

  spawnNextRing3();
}

function updateQueueHint3(rd) {
  const el = $("#queueHint");
  if (!el) return;

  if (S.level !== 3 || S.round !== 1 || !rd || rd.type !== 3) {
    el.classList.add("hidden");
    return;
  }

  el.classList.remove("hidden");

  let html = "<span>Нужно:</span>";
  rd.origSizes.forEach((size, i) => {
    const cls =
      i < rd.nextExpectedRank
        ? "done"
        : i === rd.nextExpectedRank
          ? "current"
          : "";
    html += `<span class="chip ${cls}">${size}</span>`;
  });
  el.innerHTML = html;
}

function onKeyDown(e) {
  if (!S.running || S.paused) return;
  const rd = S.roundData;
  if (!rd || rd.type !== 3) return;

  if (e.code === "Space" || e.key === " ") {
    e.preventDefault();
    tryCatch3();
  } else if (e.code === "Enter" || e.code === "KeyR" || e.code === "Tab") {
    e.preventDefault();
    switchRing3();
  }
}

/* ФИНАЛ / РЕЙТИНГ */
function renderRating() {
  const arr = loadRecords().slice(0, 10);
  const tb = $("#ratingBody");
  tb.innerHTML = "";

  if (!arr.length) {
    tb.innerHTML =
      '<tr><td colspan="5" class="empty">Пока нет результатов</td></tr>';
    return;
  }

  arr.forEach((r, i) => {
    const tr = document.createElement("tr");
    if (r.name === S.name) tr.classList.add("me");
    tr.innerHTML =
      `<td>${i + 1}</td>` +
      `<td>${escapeHtml(r.name)}</td>` +
      `<td>${r.score}</td>` +
      `<td>${r.level}</td>` +
      `<td>${escapeHtml(r.date)}</td>`;
    tb.appendChild(tr);
  });
}

function renderFinal(reason, score) {
  const titles = {
    win: "🎉 Победа!",
    time: "⏰ Время вышло!",
    quit: "🚪 Игра завершена",
  };
  const reasons = {
    win: "Ты собрал все три пирамиды и прошёл игру полностью!",
    time: "Время на уровне закончилось. Попробуй ещё раз — будет быстрее!",
    quit: "Ты завершил игру досрочно. Результат не попал в рейтинг.",
  };

  $("#finalTitle").textContent = titles[reason] || "Игра завершена";
  $("#finalReason").textContent = reasons[reason] || "";
  $("#finalScore").textContent = score;

  $("#btnAgain").textContent = "Играть снова";
  $("#btnAgain").dataset.mode = "again";

  renderRating();
}

function showRatingOnly() {
  S.running = false;
  S.paused = false;
  stopAnim();
  clearInterval(S.timerId);

  $("#finalTitle").textContent = "🏆 Рейтинг игроков";
  $("#finalReason").textContent = "Лучшие результаты всех игроков";
  $("#finalScore").textContent = "—";

  $("#btnAgain").textContent = "На главную";
  $("#btnAgain").dataset.mode = "home";

  renderRating();
  showPage("page-final");
}

/* ОБРАБОТЧИКИ */
function onStartClick() {
  const name = $("#nameInput").value.trim();
  if (name.length < 2) {
    $("#startError").textContent = "Введи имя (минимум 2 символа)";
    $("#nameInput").focus();
    return;
  }
  $("#startError").textContent = "";
  startNewGame(name);
}

function init() {
  const saved = localStorage.getItem(LS_NAME);
  if (saved) $("#nameInput").value = saved;

  $("#btnStart").addEventListener("click", onStartClick);
  $("#nameInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") onStartClick();
  });
  $("#btnRatingStart").addEventListener("click", showRatingOnly);

  $("#btnFinish").addEventListener("click", () => {
    if (S.running) endGame("quit");
  });

  $("#btnAgain").addEventListener("click", () => goToStart(true));
  $("#btnNewName").addEventListener("click", () => goToStart(false));

  $$("#adminBar [data-level]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!S.running) return;
      const lvl = parseInt(btn.dataset.level, 10);
      startLevel(lvl);
    });
  });

  $("#btnReady").addEventListener("click", hideReadyOverlay);
  $("#btnReadyCancel").addEventListener("click", () => {
    $("#readyOverlay").classList.add("hidden");
    S.paused = false;
    endGame("quit");
  });

  document.addEventListener("keydown", onKeyDown);
}

document.addEventListener("DOMContentLoaded", init);
