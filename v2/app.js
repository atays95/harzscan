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

const APP_VERSION = "web-2.0";   // 2.0: nur Kamera, keine Eingaben (Halle/Marker/Label entfallen)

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
const FLAT_OK = 10;                // Grad Abweichung von waagerecht, ab der es grün wird
const OBL_MIN = 20, OBL_MAX = 40;  // Grad zum Boden für das Schrägfoto
const HALL = "ohne Angabe";        // Halle wird später über Datum/Boden zugeordnet

/* Zielscheibe: zufälliges Gesicht, Handball draufzielen.
   Gesichter wählt jeder über 👥 auf dem eigenen Handy aus (bleiben nur dort, localStorage).
   Ohne Gesichter bleibt die normale Wasserwaage. */
let FACES = [], faceOk = false, faceIdx = -1;
function initFaces() {
  FACES = store.get("faces", []);
  faceOk = FACES.length > 0;
  if (!faceOk) { $("#ring").classList.remove("faces"); $("#angle").classList.remove("faces"); return; }
  newFace();
}
function newFace() {
  if (!faceOk) return;
  let i; do { i = Math.floor(Math.random() * FACES.length); } while (FACES.length > 1 && i === faceIdx);
  faceIdx = i;
  $("#face").style.backgroundImage = $("#face3d").style.backgroundImage = `url("${FACES[i]}")`;
  $("#ring").classList.add("faces"); $("#angle").classList.add("faces");
}
/* Handball abschießen: grün = Treffer ins Gesicht, sonst daneben. Nur Show, das Foto wird sofort gemacht. */
function shoot() {
  if (!faceOk || !S.ori) return;
  const obl = STEPS[S.cur.step].target === "oblique";
  const tgt = obl ? $("#face3d") : $("#face"), hit = $(obl ? "#angle" : "#ring").classList.contains(obl ? "good3d" : "good");
  const r = tgt.getBoundingClientRect(), sh = $("#shutter").getBoundingClientRect();
  const x0 = sh.left + sh.width / 2, y0 = sh.top, x1 = r.left + r.width / 2, y1 = r.top + r.height / 2;
  const tx = hit ? x1 : x1 + (Math.random() < .5 ? -1 : 1) * (120 + Math.random() * 80), ty = hit ? y1 : y1 - 60 - Math.random() * 120;
  const b = document.createElement("div"); b.className = "shot"; b.textContent = "🏐"; b.style.left = x0 + "px"; b.style.top = y0 + "px";
  document.body.appendChild(b);
  const dx = tx - x0, dy = ty - y0, arc = obl ? -140 : -40;   // schräg: Bogenwurf
  const a = b.animate([
    { transform: "translate(0,0) scale(1.4) rotate(0)" },
    { transform: `translate(${dx * .5}px,${dy * .5 + arc}px) scale(1.1) rotate(360deg)`, offset: .5 },
    { transform: `translate(${dx}px,${dy}px) scale(${hit ? .7 : .5}) rotate(720deg)`, opacity: hit ? 1 : 0 }
  ], { duration: 450, easing: "ease-in" });
  a.onfinish = () => {
    b.remove(); if (!hit) return;
    if (navigator.vibrate) navigator.vibrate(60);
    const m = document.createElement("div"); m.className = "boom"; m.textContent = "💥"; m.style.left = x1 + "px"; m.style.top = y1 + "px";
    document.body.appendChild(m); setTimeout(() => m.remove(), 650);
    tgt.classList.remove("hit"); void tgt.offsetWidth; tgt.classList.add("hit");
  };
}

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
  queue: [], uploading: false, lastError: null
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
  box.classList.toggle("oblique", st.target === "oblique");
  $("#oriBtn").classList.toggle("hidden", !S.oriNeedsTap);
  const t = tiltInfo();
  if (!t) { tx.textContent = S.oriNeedsTap ? "Winkel aus" : "–"; tx.className = ""; ring.classList.remove("good"); b.style.transform = ""; return; }
  let good;
  if (st.target === "flat") {
    const cl = v => Math.max(-1, Math.min(1, v / 25)) * 85;   // 25° = Ball am Rand, ≤10° = im Gesicht
    b.style.transform = `translate(${cl(S.ori.gamma)}px, ${cl(S.ori.beta)}px)`;
    good = t.offFlat <= FLAT_OK;
    $("#face").style.setProperty("--red", good ? 0.75 : Math.max(0, 1 - t.offFlat / 25) * 0.45);   // läuft rot an, je näher der Ball
    tx.textContent = good ? "waagerecht ✓" : `${t.offFlat}° schief`;
  } else {
    good = t.camDown >= OBL_MIN && t.camDown <= OBL_MAX;
    // Gesicht liegt auf dem Boden: bei 90° (senkrecht drauf) flach von vorn, je flacher das Handy, desto mehr kippt es weg
    const tiltX = Math.max(0, Math.min(80, 90 - t.camDown)), f3 = $("#face3d");
    f3.style.setProperty("--base", `rotateX(${tiltX}deg) rotateZ(${-S.ori.gamma}deg)`);
    f3.style.transform = `rotateX(${tiltX}deg) rotateZ(${-S.ori.gamma}deg)`;
    f3.style.setProperty("--red", good ? 0.7 : 0);
    box.classList.toggle("good3d", good);
    tx.textContent = `${t.camDown}°` + (good ? " ✓" : t.camDown > OBL_MAX ? " ↑ flacher" : " ↓ steiler");
  }
  ring.classList.toggle("good", good); tx.className = good ? "good" : "";
}
$("#oriBtn").addEventListener("click", enableOrientation);

/* ---------- Kamera ---------- */
async function startStream() {
  if (S.stream) return true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 4032 }, height: { ideal: 3024 } } });
    const v = $("#video"); v.srcObject = S.stream; await v.play().catch(() => {});
    S.track = S.stream.getVideoTracks()[0] || null;
    const caps = S.track && S.track.getCapabilities ? S.track.getCapabilities() : {};
    if (caps.focusMode && caps.focusMode.includes("continuous")) S.track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
    return true;
  } catch (e) { console.warn(e); return false; }
}
function stopStream() { if (S.stream) S.stream.getTracks().forEach(t => t.stop()); S.stream = null; S.track = null; $("#video").srcObject = null; }
async function bootCamera() {
  const ok = await startStream();
  const bl = $("#blocked");
  if (ok) { bl.classList.remove("on"); return; }
  bl.classList.add("on");
  $("#blockedTxt").textContent = "Kamera ist nicht freigegeben. iPhone: Einstellungen → Safari → Kamera → „Erlauben“, dann hier tippen.";
  $("#camBtn").classList.remove("hidden");
}
$("#camBtn").addEventListener("click", async () => { enableOrientation(); await bootCamera(); });

/* Fokus per Tippen (nur Android/Chrome; Safari erlaubt das nicht) */
$("#video").addEventListener("click", async ev => {
  enableOrientation();
  if (!S.track) return;
  const caps = S.track.getCapabilities ? S.track.getCapabilities() : {};
  const sup = navigator.mediaDevices.getSupportedConstraints ? navigator.mediaDevices.getSupportedConstraints() : {};
  if (!sup.pointsOfInterest && !(caps.focusMode && caps.focusMode.includes("single-shot"))) return;
  const v = ev.currentTarget, r = v.getBoundingClientRect(), W = v.videoWidth, H = v.videoHeight;
  const s = Math.max(r.width / W, r.height / H), dx = (r.width - W * s) / 2, dy = (r.height - H * s) / 2;
  const x = Math.min(1, Math.max(0, (ev.clientX - r.left - dx) / (W * s))), y = Math.min(1, Math.max(0, (ev.clientY - r.top - dy) / (H * s)));
  const adv = { pointsOfInterest: [{ x, y }] }; if (caps.focusMode && caps.focusMode.includes("single-shot")) adv.focusMode = "single-shot";
  S.track.applyConstraints({ advanced: [adv] }).catch(() => {});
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
  c.textContent = n ? `☁ lädt … ${n}` : `☁ ✓ ${S.uploadedCount}`;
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
    id: photoId, entryId: E.entryId, shot: st.k, blob, thumb,
    meta: { hall: HALL, plate: null, device_id: S.device, taken_at: new Date().toISOString(), width: W, height: H, bytes: blob.size,
            source, quality: q, tilt, app_version: APP_VERSION, retake: !!(old && !old.skipped) }
  });
  E.slots[st.k] = { photoId, url: URL.createObjectURL(thumb) };
  newFace();
  const h = hints(q);
  nextStep(h.length ? "⚠︎ " + h.join(", ") + " – Bild antippen zum Wiederholen" : null);
  await loadQueue(); pump();
}
function nextStep(msg) {
  const E = S.cur, next = STEPS.findIndex(s => !E.slots[s.k]);
  if (next === -1) {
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
  shoot();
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
  try { S.queue = (await idb.all()).sort((a, b) => a.meta.taken_at.localeCompare(b.meta.taken_at)); } catch { S.queue = []; }
  renderCloud();
}
const isExists = err => err && (String(err.statusCode) === "409" || /exist|duplicate/i.test(err.message || ""));
async function uploadOne(it) {
  const base = `${it.entryId}/${it.shot}-${it.id}`;
  const up1 = await sb.storage.from(BUCKET).upload(base + ".jpg", it.blob, { contentType: "image/jpeg", upsert: false });
  if (up1.error && !isExists(up1.error)) throw up1.error;
  const up2 = await sb.storage.from(BUCKET).upload(base + "_thumb.jpg", it.thumb, { contentType: "image/jpeg", upsert: false });
  if (up2.error && !isExists(up2.error)) throw up2.error;
  const row = Object.assign({ id: it.id, entry_id: it.entryId, shot: it.shot, storage_path: base + ".jpg", thumb_path: base + "_thumb.jpg" }, it.meta);
  if (!row.hall) row.hall = HALL;   // alte Einträge aus v1 ohne Halle
  let ins = await sb.from("photos").insert(row);
  if (ins.error && /vorlabel/i.test(ins.error.message || "")) { delete row.vorlabel; ins = await sb.from("photos").insert(row); }
  if (ins.error && ins.error.code !== "23505") throw ins.error;
}
async function pump() {
  if (DEMO || !sb || S.uploading) return;
  S.uploading = true;
  try {
    while (true) {
      await loadQueue();
      const it = S.queue[0]; if (!it) { S.lastError = null; break; }
      if (!navigator.onLine) { S.lastError = "kein Internet"; break; }
      try { await uploadOne(it); await idb.del(it.id); S.uploadedCount++; store.set("uploaded", S.uploadedCount); S.lastError = null; }
      catch (e) { console.warn(e); S.lastError = (e && e.message) || "Upload fehlgeschlagen"; break; }
    }
  } finally {
    S.uploading = false; await loadQueue();
    if (S.queue.length) setTimeout(pump, 20000);
  }
}
window.addEventListener("online", () => { S.lastError = null; pump(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  pump();
  if (!S.sysMode && S.track && S.track.readyState === "ended") { stopStream(); bootCamera(); }   // Kamera nach App-Wechsel neu starten
});

/* ---------- Gesichter auswählen (👥) ---------- */
const P = { img: null, list: [] };
// Gesichtspositionen im Mannschaftsfoto (x, y, Breite in px bei 1200×1600, per OpenCV ermittelt)
const TEAM_BOXES = [[170,739,55],[280,761,49],[334,737,48],[390,748,52],[439,719,47],[490,732,48],[605,752,48],[693,729,51],[739,717,51],[805,703,49],[874,722,55],[574,837,55],[717,904,57]];
function cropFace(src, cx, cy, side) {
  const c = document.createElement("canvas"); c.width = c.height = 240;
  c.getContext("2d").drawImage(src, cx - side / 2, cy - side / 2, side, side, 0, 0, 240, 240);
  return c.toDataURL("image/jpeg", 0.8);
}
function saveFaces(list) {
  try { localStorage.setItem("hs_faces", JSON.stringify(list)); } catch { toast("Zu viele Gesichter – Speicher voll."); return; }
  initFaces();
}
function renderPicker() { $("#pkCount").textContent = `${P.list.length} Gesicht(er)`; }
$("#faceBtn").addEventListener("click", () => { const f = $("#faceFile"); f.value = ""; f.click(); });
$("#faceFile").addEventListener("change", async e => {
  const files = [...(e.target.files || [])]; if (!files.length) return;
  const load = f => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("Bild nicht lesbar")); im.src = URL.createObjectURL(f); });
  try {
    if (files.length > 1) {   // mehrere Einzelbilder: jedes Bild = ein Gesicht (quadratisch aus der Mitte)
      const list = [];
      for (const f of files.slice(0, 30)) { const im = await load(f), s = Math.min(im.naturalWidth, im.naturalHeight); list.push(cropFace(im, im.naturalWidth / 2, im.naturalHeight / 2, s)); }
      saveFaces(list); toast(`${list.length} Gesichter übernommen 🏐`); return;
    }
    P.img = await load(files[0]); P.list = [];
    const W = P.img.naturalWidth, H = P.img.naturalHeight;
    if (Math.abs(W / H - 0.75) < 0.01) {   // bekanntes Mannschaftsfoto (3:4): Gesichter automatisch – nur Koordinaten, keine Bilder im Code
      const list = TEAM_BOXES.map(([x, y, w]) => cropFace(P.img, (x + w / 2) / 1200 * W, (y + w / 2) / 1600 * H, w * 1.6 / 1200 * W));
      saveFaces(list); toast(`${list.length} Gesichter übernommen 🏐`); return;
    }
    $("#pkImg").src = P.img.src; $("#pkMarks").innerHTML = ""; renderPicker();
    $("#picker").classList.add("on"); toast(`Foto geladen (${P.img.naturalWidth}×${P.img.naturalHeight}) – jetzt auf die Gesichter tippen, dann Fertig`, 4000);
  } catch (err) { toast("Fehler: " + err.message); }
});
$("#pkImg").addEventListener("click", ev => {
  const im = $("#pkImg"), r = im.getBoundingClientRect(), k = P.img.naturalWidth / r.width;
  const side = P.img.naturalWidth * (+$("#pkSize").value / 100);
  P.list.push(cropFace(P.img, (ev.clientX - r.left) * k, (ev.clientY - r.top) * k, side));
  const m = document.createElement("div"); m.className = "pkm";
  const d = side / k; Object.assign(m.style, { left: ev.clientX - r.left - d / 2 + "px", top: ev.clientY - r.top - d / 2 + "px", width: d + "px", height: d + "px" });
  $("#pkMarks").appendChild(m); renderPicker();
});
$("#pkUndo").addEventListener("click", () => { P.list.pop(); const ms = $("#pkMarks"); if (ms.lastChild) ms.lastChild.remove(); renderPicker(); });
$("#pkDone2").addEventListener("click", () => $("#pkDone").click());
$("#pkDone").addEventListener("click", () => { $("#picker").classList.remove("on"); if (P.list.length) { saveFaces(P.list); toast(`${P.list.length} Gesichter übernommen 🏐`); } });
$("#pkClear").addEventListener("click", () => { $("#picker").classList.remove("on"); localStorage.removeItem("hs_faces"); initFaces(); toast("Gesichter gelöscht – normale Wasserwaage"); });

/* ---------- Start ---------- */
initFaces();
S.oriNeedsTap = needsOriPermission();
if (!S.oriNeedsTap) enableOrientation();
/* Testmodus am Laptop: ?sim → Maus = Handyneigung (Mitte = waagerecht), ?sim=b,g → feste Werte */
const SIM = new URLSearchParams(location.search).get("sim");
if (SIM !== null) {
  S.oriNeedsTap = false; S.oriAsked = true;
  const [b0, g0] = SIM.split(",").map(Number);
  if (SIM && !isNaN(b0)) S.ori = { beta: b0, gamma: g0 || 0 };
  window.addEventListener("mousemove", e => { if (e.target.closest && e.target.closest("#bottom")) return;   // über Auslöser-Leiste: Winkel einfrieren
    S.ori = { beta: (e.clientY / innerHeight - .5) * 160, gamma: (e.clientX / innerWidth - .5) * 40 }; drawLevel(); });
  const st = new URLSearchParams(location.search).get("step"); if (st) S.cur.step = +st;
}
render();
bootCamera();
loadQueue().then(pump);
})();
