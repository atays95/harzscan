/* =============================================================
   HarzScan v2 – nur Kamera
   Seite öffnen → Kamera ist sofort an → 3 Fotos nacheinander
   (große Nummer oben links, Anweisung oben, Winkelanzeige in der Mitte)
   → automatisch nächster Fleck. Keine Eingaben.
   Fotos landen in einer Warteschlange (IndexedDB) und werden zu
   Supabase hochgeladen (gleiche Tabellen/Bucket wie v1).
   ============================================================= */
(() => {
"use strict";

const APP_VERSION = "web-2.3";   // 2.3: Höhere Auflösung (8K), visueller Fokus-Ring, Zoom, Auto-Fokus Optionen

/* ---------- Die drei Fotos: Texte hier anpassen ----------
   k      = Wert in der Datenbank (nur "nah", "uebersicht", "schraeg" erlaubt)
   target = "flat" (Handy waagerecht, Wasserwaage) oder "oblique" (schräg, Winkel zum Boden)  */
const STEPS = [
  { k: "uebersicht", target: "flat",    req: true,
    title: "Von oben 1 m",
    line:  "Über den Fleck beugen, Handy ca. 1 m über dem Boden, waagerecht. Fleck in die Mitte." },
  { k: "nah",        target: "flat",    req: true,
    title: "Nah",
    line:  "Handy ca. 30 cm über den Fleck, waagerecht. Fleck füllt das Bild." },
  { k: "schraeg",    target: "oblique", req: false,
    title: "Schräg",
    line:  "1 m zurücktreten, flach gegen das Hallenlicht fotografieren. Fleck im Glanz." }
];
const FLAT_OK = 4;                 // Grad Abweichung von waagerecht, ab der es grün wird
const OBL_MIN = 20, OBL_MAX = 40;  // Grad zum Boden für das Schrägfoto
const HALL = "ohne Angabe";        // Halle wird später über Datum/Boden zugeordnet

const CFG = window.HARZSCAN_CONFIG || {};
const DEMO = !CFG.supabaseUrl || !CFG.supabaseAnonKey;
const BUCKET = CFG.bucket || "harzscan";
let sb = null;
try { if (!DEMO && window.supabase) sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: false } }); }
catch (e) { console.error(e); }

/* ---------- Helfer ---------- */
const $ = s => document.querySelector(s);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = localStorage.getItem("hs_" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("hs_" + k, JSON.stringify(v)); } catch {} }
};
let toastT;
function toast(msg, ms = 2200) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), ms); }

const S = {
  device: store.get("device", null), uploadedCount: store.get("uploaded", 0),
  cur: null, stream: null, track: null, sysMode: false, busy: false,
  ori: null, oriAsked: false, oriNeedsTap: false,
  queue: [], uploading: false, lastError: null,
  zoomCaps: null, currentZoom: 1, focusX: null, focusY: null
};
if (!S.device) { S.device = uuid(); store.set("device", S.device); }
const newEntry = () => ({ entryId: uuid(), step: 0, slots: {} });
S.cur = newEntry();

/* ---------- IndexedDB-Warteschlange (wie v1) ---------- */
const idb = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open("harzscan", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("queue", { keyPath: "id" });
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("queue", mode); const out = fn(t.objectStore("queue")); t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); };
  return { put: it => tx("readwrite", st => st.put(it)), del: id => tx("readwrite", st => st.delete(id)), all: () => tx("readonly", st => st.getAll()) };
})();

/* ---------- Bildanalyse ---------- */
function analyse(src, W, H) {
  const sc = 384 / Math.max(W, H), w = Math.max(8, Math.round(W * sc)), h = Math.max(8, Math.round(H * sc));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, n = w * h, Y = new Float32Array(n);
  let sum = 0, clip = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) { const y = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]; Y[i] = y; sum += y; if (y > 250) clip++; }
  let s1 = 0, s2 = 0, m = 0;
  for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) { const i = yy * w + xx, L = 4 * Y[i] - Y[i - 1] - Y[i + 1] - Y[i - w] - Y[i + w]; s1 += L; s2 += L * L; m++; }
  const mean = s1 / m;
  return { bright: Math.round(sum / n), over: Math.round(clip / n * 1000) / 10, sharp: Math.round(s2 / m - mean * mean) };
}
function hints(q) {
  const o = [];
  if (q.bright < 55) o.push("eher dunkel");
  if (q.over > 3) o.push("Glanz überbelichtet");
  if (q.sharp < 6) o.push("evtl. unscharf");
  return o;
}
const toBlob = (c, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("Bild konnte nicht erzeugt werden")), "image/jpeg", q));
async function thumbOf(src, W, H) {
  const sc = 400 / Math.max(W, H), c = document.createElement("canvas");
  c.width = Math.round(W * sc); c.height = Math.round(H * sc);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return toBlob(c, 0.75);
}

/* ---------- Winkelanzeige ---------- */
const needsOriPermission = () => typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function";
function onOri(e) { if (e.beta == null) return; S.ori = { beta: e.beta, gamma: e.gamma }; drawLevel(); }
async function enableOrientation() {   // muss auf dem iPhone direkt aus einem Tippen kommen
  if (S.oriAsked) return; S.oriAsked = true;
  try {
    if (needsOriPermission()) {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== "granted") { toast("Ohne Bewegungssensor keine Winkelanzeige – Fotos gehen trotzdem.", 3500); S.oriNeedsTap = false; drawLevel(); return; }
    }
    window.addEventListener("deviceorientation", onOri);
  } catch {}
  S.oriNeedsTap = false; drawLevel();
}
function tiltInfo() {
  if (!S.ori) return null;
  const { beta, gamma } = S.ori;
  return { beta: Math.round(beta * 10) / 10, gamma: Math.round(gamma * 10) / 10,
           offFlat: Math.round(Math.sqrt(beta * beta + gamma * gamma)),   // Abweichung von waagerecht
           camDown: Math.round(90 - beta) };                              // Kamerawinkel zum Boden (Hochformat)
}
function drawLevel() {
  const st = STEPS[S.cur.step], box = $("#angle"), ring = $("#ring"), b = $("#bubble"), tx = $("#angtxt");
  const frame = $("#frame");
  box.classList.toggle("oblique", st.target === "oblique");
  frame.classList.remove("good");
  $("#oriBtn").classList.toggle("hidden", !S.oriNeedsTap);
  const t = tiltInfo();
  if (!t) { tx.textContent = S.oriNeedsTap ? "Sensor aus" : "–"; tx.className = "off"; ring.classList.remove("good"); b.style.transform = ""; return; }
  let good;
  if (st.target === "flat") {
    const cl = v => Math.max(-1, Math.min(1, v / 15)) * 28;
    b.style.transform = `translate(${cl(S.ori.gamma)}px, ${cl(S.ori.beta)}px)`;
    good = t.offFlat <= FLAT_OK;
    tx.textContent = good ? "✓" : `${t.offFlat}°`;
  } else {
    good = t.camDown >= OBL_MIN && t.camDown <= OBL_MAX;
    tx.textContent = `${t.camDown}°` + (good ? " ✓" : t.camDown > OBL_MAX ? " ↑" : " ↓");
  }
  ring.classList.toggle("good", good);
  frame.classList.toggle("good", good);
  tx.className = good ? "good" : "";
}
$("#oriBtn").addEventListener("click", enableOrientation);

/* ---------- Kamera ---------- */
async function startStream() {
  if (S.stream && S.track && S.track.readyState === "live") return true;
  stopStream();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
  try {
    // Versuche höchste Auflösung zuerst (8K, dann 4K, dann beliebig)
    let gotStream = false;
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { exact: "environment" },
          width: { ideal: 7680 },      // 8K
          height: { ideal: 4320 },
          resizeMode: "none"           // Keine Komprimierung
        }
      });
      gotStream = true;
    } catch {
      try {
        S.stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { exact: "environment" },
            width: { ideal: 4032 },    // 4K
            height: { ideal: 3024 },
            resizeMode: "none"
          }
        });
        gotStream = true;
      } catch {
        // Fallback: beliebige Auflösung
        S.stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "environment" }
        });
        gotStream = true;
      }
    }

    if (!gotStream) throw new Error("getUserMedia fehlgeschlagen");

    const v = $("#video");
    v.srcObject = S.stream;
    // Warte kurz, bis das Video-Element bereit ist, bevor play() aufgerufen wird
    await new Promise(r => setTimeout(r, 50));
    try { await v.play(); } catch (e) { console.warn("Play error:", e); }

    S.track = S.stream.getVideoTracks()[0] || null;
    if (!S.track) throw new Error("Keine Video-Tracks verfügbar");

    const caps = S.track && S.track.getCapabilities ? S.track.getCapabilities() : {};
    const adv = {};

    // Auto-Fokus: continuous wenn möglich, sonst single-shot
    if (caps.focusMode && caps.focusMode.includes("continuous")) {
      adv.focusMode = "continuous";
    } else if (caps.focusMode && caps.focusMode.includes("single-shot")) {
      adv.focusMode = "single-shot";
    }

    // Macro-Mode für Nahaufnahmen (wenn vorhanden)
    if (caps.focusDistance) {
      adv.focusDistance = 0;  // minimal = Nahaufnahmen
    }

  // Zoom-Fähigkeit vorbereiten
    if (caps.zoom) {
      adv.zoom = 1;  // Start bei 1x
      S.zoomCaps = { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step };
      S.currentZoom = 1;
    }

    if (Object.keys(adv).length > 0) {
      S.track.applyConstraints({ advanced: [adv] }).catch(e => console.warn("Constraint error (safe):", e));
    }

    // Überwache Track-Zustand
    S.track.onended = () => {
      console.warn("Track ended unexpectedly");
      stopStream();
      bootCamera();
    };

    return true;
  } catch (e) { console.warn("startStream error:", e); stopStream(); return false; }
}
function stopStream() {
  if (S.stream) {
    try {
      S.stream.getTracks().forEach(t => {
        try { t.stop(); } catch (e) { console.warn("Track stop error:", e); }
      });
    } catch (e) { console.warn("Stream stop error:", e); }
  }
  S.stream = null; S.track = null;
  const v = $("#video");
  try { v.pause(); v.srcObject = null; } catch (e) { console.warn("Video cleanup error:", e); }
}
async function bootCamera() {
  const ok = await startStream();
  const bl = $("#blocked");
  if (ok) { bl.classList.remove("on"); return; }
  bl.classList.add("on");
  $("#blockedTxt").textContent = "Kamera ist nicht freigegeben. iPhone: Einstellungen → Safari → Kamera → „Erlauben“, dann hier tippen.";
  $("#camBtn").classList.remove("hidden");
}
$("#camBtn").addEventListener("click", async () => { enableOrientation(); await bootCamera(); });

/* Pinch-Zoom (wenn Zoom unterstützt wird) */
let touchDist = 0;
$("#video").addEventListener("touchstart", e => {
  if (e.touches.length === 2) {
    const p1 = e.touches[0], p2 = e.touches[1];
    touchDist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
  }
});
$("#video").addEventListener("touchmove", e => {
  if (!S.track || S.track.readyState !== "live" || !S.zoomCaps || e.touches.length !== 2) return;
  const p1 = e.touches[0], p2 = e.touches[1];
  const newDist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
  const ratio = newDist / (touchDist || 1);
  touchDist = newDist;

  // Zoom-Delta berechnen (1.05 = 5% pro Geste)
  let newZoom = S.currentZoom * ratio;
  newZoom = Math.max(S.zoomCaps.min, Math.min(S.zoomCaps.max, newZoom));

  if (Math.abs(newZoom - S.currentZoom) > 0.05) {
    S.currentZoom = newZoom;
    S.track.applyConstraints({ advanced: [{ zoom: newZoom }] }).catch(e => console.warn("Zoom error:", e));
  }
}, { passive: true });
function showFocusRing(x, y) {
  const ring = document.createElement("div");
  ring.className = "fokus-ring";
  ring.style.left = x + "px";
  ring.style.top = y + "px";
  ring.style.animation = "fokusIn .2s ease-out forwards";
  $("#app").appendChild(ring);
  setTimeout(() => {
    ring.style.animation = "fokusOut .5s ease-out .6s forwards";
    setTimeout(() => ring.remove(), 1200);
  }, 600);
}

$("#video").addEventListener("click", async ev => {
  enableOrientation();
  if (!S.track || S.track.readyState !== "live") {
    console.warn("Track not available for focus");
    return;
  }

  const v = ev.currentTarget, r = v.getBoundingClientRect(), W = v.videoWidth, H = v.videoHeight;
  if (!W || !H) return;

  // Berechne normalisierte Koordinaten (0–1)
  const s = Math.max(r.width / W, r.height / H), dx = (r.width - W * s) / 2, dy = (r.height - H * s) / 2;
  const x = Math.min(1, Math.max(0, (ev.clientX - r.left - dx) / (W * s)));
  const y = Math.min(1, Math.max(0, (ev.clientY - r.top - dy) / (H * s)));

  // Speichere Fokus-Punkt
  S.focusX = x;
  S.focusY = y;

  // Zeige visuellen Fokus-Ring an Tippen-Position
  showFocusRing(ev.clientX - r.left, ev.clientY - r.top);

  const caps = S.track.getCapabilities ? S.track.getCapabilities() : {};
  const sup = navigator.mediaDevices.getSupportedConstraints ? navigator.mediaDevices.getSupportedConstraints() : {};

  const adv = {};

  // Auto-Fokus auf Tippen-Position
  if (sup.pointsOfInterest && caps.pointsOfInterest) {
    adv.pointsOfInterest = [{ x, y }];
  }

  // Trigger single-shot Fokus wenn verfügbar
  if (caps.focusMode && caps.focusMode.includes("single-shot")) {
    adv.focusMode = "single-shot";
  } else if (caps.focusMode && caps.focusMode.includes("continuous")) {
    // Für continuous: Fokus nach einem Moment durchrechnen lassen
    if (sup.pointsOfInterest) {
      adv.pointsOfInterest = [{ x, y }];
    }
  }

  if (Object.keys(adv).length > 0) {
    S.track.applyConstraints({ advanced: [adv] }).catch(e => console.warn("Focus constraint error:", e));
  }
});

/* ---------- Anzeige ---------- */
function render() {
  const E = S.cur, st = STEPS[E.step];
  $("#num").textContent = E.step + 1;
  $("#title").textContent = st.title;
  $("#line").textContent = st.req ? "" : "optional";
  $("#right").classList.toggle("hidden", st.req);
  $("#left").textContent = S.sysMode ? "Live-Kamera" : "Systemkamera";
  $("#video").classList.toggle("hidden", S.sysMode);
  if (S.sysMode) { $("#blocked").classList.add("on"); $("#blockedTxt").textContent = "Systemkamera: Auslöser drücken, die normale Kamera öffnet sich (volle Auflösung, Fokus per Tippen)."; $("#camBtn").classList.add("hidden"); }
  else if (S.stream) $("#blocked").classList.remove("on");
  $("#strip").innerHTML = STEPS.map((s, i) => {
    const sl = E.slots[s.k];
    return `<button class="slot ${i === E.step ? "cur" : ""} ${sl && !sl.skipped ? "done" : ""}" data-i="${i}">${sl && sl.url ? `<img src="${sl.url}" alt="">` : ""}<b>${i + 1}${sl && sl.skipped ? " –" : ""}</b></button>`;
  }).join("");
  document.querySelectorAll("#strip .slot").forEach(b => b.addEventListener("click", () => {
    E.step = +b.dataset.i; render(); toast(`Foto ${E.step + 1} neu aufnehmen`);
  }));
  drawLevel(); renderCloud();
}
function renderCloud() {
  const c = $("#cloud"), n = S.queue.length; c.classList.remove("warn");
  if (DEMO) { c.textContent = `📱 Demo · ${n} auf dem Handy`; c.classList.add("warn"); return; }
  if (!sb) { c.textContent = "⚠ keine Cloud"; c.classList.add("warn"); return; }
  if (n && S.lastError) { c.textContent = `⚠ ${n} warten`; c.classList.add("warn"); return; }
  c.textContent = (n ? `☁ lädt … ${n}` : `☁ ✓ ${S.uploadedCount}`) + (S.broken ? ` · ${S.broken} defekt` : "");
}
$("#cloud").addEventListener("click", () => {
  if (S.lastError) toast("Letzter Fehler: " + S.lastError + " – versuche erneut …", 4000);
  else toast(S.queue.length ? `${S.queue.length} Foto(s) werden hochgeladen` : `${S.uploadedCount} Fotos von diesem Handy hochgeladen`);
  S.lastError = null; pump();
});

/* ---------- Aufnehmen ---------- */
function flash() { const f = $("#flash"); f.classList.add("on"); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove("on"))); }
async function captureLive() {
  const v = $("#video");
  for (let i = 0; i < 20 && !(v.videoWidth && v.readyState >= 2); i++) await sleep(100);
  const W = v.videoWidth, H = v.videoHeight;
  if (!W) { toast("Kamera startet noch … nochmal auslösen"); return; }
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  c.getContext("2d").drawImage(v, 0, 0, W, H);
  flash();
  const tilt = tiltInfo();
  await saveShot({ blob: await toBlob(c, 0.92), src: c, W, H, tilt, source: "live" });
}
async function captureFile(file) {
  const tilt = tiltInfo();
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("Bild nicht lesbar")); im.src = URL.createObjectURL(file); }); }
  const W = bmp.width || bmp.naturalWidth, H = bmp.height || bmp.naturalHeight;
  let blob = file;
  if (file.type !== "image/jpeg" || file.size > 19.5 * 1048576) {
    const s = Math.min(1, Math.sqrt(16e6 / (W * H))), c = document.createElement("canvas");
    c.width = Math.round(W * s); c.height = Math.round(H * s); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    blob = await toBlob(c, 0.92);
  }
  await saveShot({ blob, src: bmp, W, H, tilt, source: "system" });
}
async function saveShot({ blob, src, W, H, tilt, source }) {
  const E = S.cur, st = STEPS[E.step];
  const q = analyse(src, W, H), thumb = await thumbOf(src, W, H);
  const old = E.slots[st.k];
  if (old && old.photoId && S.queue.some(x => x.id === old.photoId)) await idb.del(old.photoId).catch(() => {});
  const photoId = uuid();
  await idb.put({
    id: photoId, entryId: E.entryId, shot: st.k, buf: await blob.arrayBuffer(), tbuf: await thumb.arrayBuffer(),
    meta: { hall: HALL, plate: null, device_id: S.device, taken_at: new Date().toISOString(), width: W, height: H, bytes: blob.size,
            source, quality: q, tilt, app_version: APP_VERSION, retake: !!(old && !old.skipped) }
  });
  E.slots[st.k] = { photoId, url: URL.createObjectURL(thumb) };
  const h = hints(q);
  nextStep(h.length ? "⚠︎ " + h.join(", ") + " – Bild antippen zum Wiederholen" : null);
  await loadQueue(); pump();
}
function nextStep(msg) {
  const E = S.cur, next = STEPS.findIndex(s => !E.slots[s.k]);
  if (next === -1) {
    // Fleck fertig: Kamera neu starten bevor nächster Fleck beginnt
    if (!S.sysMode && S.stream) {
      stopStream();
      setTimeout(() => startStream().catch(e => console.warn("Stream restart failed:", e)), 300);
    }
    S.cur = newEntry(); render();
    toast(msg ? msg : "Fleck fertig ✓ – nächster Fleck", msg ? 3500 : 2000);
    return;
  }
  E.step = next; render();
  if (msg) toast(msg, 3500);
}

$("#shutter").addEventListener("click", async () => {
  if (S.busy) return;
  if (!S.oriAsked) { await enableOrientation(); if (needsOriPermission()) { toast("Winkelanzeige an – jetzt auslösen"); return; } }
  if (S.sysMode) { const f = $("#fileCam"); f.value = ""; f.click(); return; }
  S.busy = true; $("#shutter").disabled = true;
  try { await captureLive(); } catch (e) { toast("Fehler: " + e.message, 4000); }
  finally { S.busy = false; $("#shutter").disabled = false; }
});
$("#fileCam").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; if (f) captureFile(f).catch(err => toast("Fehler: " + err.message, 4000)); });
$("#right").addEventListener("click", () => { const E = S.cur, st = STEPS[E.step]; if (st.req) return; E.slots[st.k] = { skipped: true }; nextStep(null); });
$("#left").addEventListener("click", async () => {
  S.sysMode = !S.sysMode;
  if (S.sysMode) stopStream(); else if (!(await startStream())) { S.sysMode = true; toast("Live-Kamera nicht verfügbar."); }
  render();
});

/* ---------- Upload (wie v1) ---------- */
async function loadQueue() {
  try { const all = await idb.all(); S.broken = all.filter(x => x.broken).length; S.queue = all.filter(x => !x.broken).sort((a, b) => a.meta.taken_at.localeCompare(b.meta.taken_at)); } catch { S.queue = []; }
  renderCloud();
}
const isExists = err => err && (String(err.statusCode) === "409" || /exist|duplicate/i.test(err.message || ""));
// iPhone/Safari: Blobs aus IndexedDB kommen beim Upload leer an ("No content provided").
// Deshalb die Bytes immer erst auslesen und einen frischen Blob bauen.
async function bytesOf(buf, blob) {
  if (buf && buf.byteLength) return buf;
  if (blob) { try { const b = await blob.arrayBuffer(); if (b && b.byteLength) return b; } catch {} }
  return null;
}
async function uploadOne(it) {
  const base = `${it.entryId}/${it.shot}-${it.id}`;
  const img = await bytesOf(it.buf, it.blob), th = await bytesOf(it.tbuf, it.thumb);
  if (!img) { const e = new Error("Bilddaten auf dem Handy leer"); e.broken = true; throw e; }
  const up1 = await sb.storage.from(BUCKET).upload(base + ".jpg", new Blob([img], { type: "image/jpeg" }), { contentType: "image/jpeg", upsert: false });
  if (up1.error && !isExists(up1.error)) throw up1.error;
  const up2 = th ? await sb.storage.from(BUCKET).upload(base + "_thumb.jpg", new Blob([th], { type: "image/jpeg" }), { contentType: "image/jpeg", upsert: false }) : {};
  if (up2.error && !isExists(up2.error)) throw up2.error;
  const row = Object.assign({ id: it.id, entry_id: it.entryId, shot: it.shot, storage_path: base + ".jpg", thumb_path: th ? base + "_thumb.jpg" : null }, it.meta);
  if (!row.hall) row.hall = HALL;   // alte Einträge aus v1 ohne Halle
  let ins = await sb.from("photos").insert(row);
  if (ins.error && /vorlabel/i.test(ins.error.message || "")) { delete row.vorlabel; ins = await sb.from("photos").insert(row); }
  if (ins.error && ins.error.code !== "23505") throw ins.error;
}
async function pump() {
  if (DEMO || !sb || S.uploading) return;
  S.uploading = true;
  try {
    await loadQueue();
    const todo = S.queue.slice(); let fails = 0;
    for (const it of todo) {
      if (!navigator.onLine) { S.lastError = "kein Internet"; break; }
      try { await uploadOne(it); await idb.del(it.id); S.uploadedCount++; store.set("uploaded", S.uploadedCount); }
      catch (e) {
        console.warn(e); fails++;
        S.lastError = (e && e.message) || "Upload fehlgeschlagen";
        if (e && e.broken) { it.broken = true; await idb.put(it).catch(() => {}); }   // nicht löschen, aber nicht mehr blockieren
        if (fails >= 5 && !e.broken) break;                                           // echtes Netz-/Serverproblem: später nochmal
      }
      renderCloud();
    }
    if (!fails) S.lastError = null;
  } finally {
    S.uploading = false; await loadQueue();
    if (S.queue.length) setTimeout(pump, 20000);
  }
}
window.addEventListener("online", () => { S.lastError = null; pump(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (!S.sysMode) stopStream();
    return;
  }
  pump();
  // Nach App-Rückkehr: Stream neu starten wenn nötig
  if (!S.sysMode && (!S.stream || !S.track || S.track.readyState !== "live")) {
    console.log("Stream down on return, restarting...");
    stopStream();
    setTimeout(() => bootCamera(), 300);
  }
});

/* ---------- Start ---------- */
S.oriNeedsTap = needsOriPermission();
if (!S.oriNeedsTap) enableOrientation();
render();
bootCamera();
loadQueue().then(pump);
})();
