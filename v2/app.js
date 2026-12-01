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
  ], { duration: 300, easing: "ease-in" });
  a.onfinish = () => {
    b.remove(); if (!hit) return;
    if (navigator.vibrate) navigator.vibrate([80, 40, 120]);
    const m = document.createElement("div"); m.className = "boom"; m.textContent = "💥"; m.style.left = x1 + "px"; m.style.top = y1 + "px";
    document.body.appendChild(m); setTimeout(() => m.remove(), 650);
    for (let i = 0; i < 12; i++) {   // Funken fliegen in alle Richtungen
      const p = document.createElement("div"); p.className = "shot"; p.textContent = ["🔥", "✨", "💥"][i % 3];
      p.style.left = x1 + "px"; p.style.top = y1 + "px"; p.style.fontSize = "26px"; document.body.appendChild(p);
      const ang = i / 12 * 2 * Math.PI + Math.random() * .4, dist = 90 + Math.random() * 90;
      p.animate([{ transform: "translate(0,0) scale(.4)", opacity: 1 }, { transform: `translate(${Math.cos(ang) * dist}px,${Math.sin(ang) * dist}px) scale(1.2)`, opacity: 0 }],
        { duration: 650, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => p.remove();
    }
    $("#app").animate([{ transform: "translate(0,0)" }, { transform: "translate(-8px,5px)" }, { transform: "translate(7px,-6px)" }, { transform: "translate(-4px,3px)" }, { transform: "translate(0,0)" }], { duration: 300 });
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
  const h = hints(q);
  // Ansicht (Gesicht, schräge 3D-Ansicht) bleibt 1 s stehen, bis Ball und Explosion durch sind
  S.hold = true;
  setTimeout(() => { S.hold = false; newFace(); nextStep(h.length ? "⚠︎ " + h.join(", ") + " – Bild antippen zum Wiederholen" : null); }, faceOk ? 1000 : 0);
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
  if (S.busy || S.hold) return;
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
// 48×64-Graustufen-Vorschau des Mannschaftsfotos (niemand erkennbar), um das Foto in einem Screenshot zu finden
const TEAM_SIG = "fefefefefefefefefefffeb28a807c7b7a7a7a7c7d7e7f7f7f808080807f80807e807e7e7e7d7d7d7d7c7c7d7d7d7c7afefefefefefefefefefffddc9286807f7e7e7e8081828383848485848484858482838282818282818080808181838383fefefefefefefefefefefefaa08b83817f80818284858586868687878686868585848585858584848383828384858888fefefefefefefefefefefefec69186838182838486868788888889888888888588868787878787868586858686878a8cfefefefefefefefefefefefdea988a858383858687888989898a8a8a89898987888888888888888888888889898a8c8ffefefefefefefefefefefefefdad8e8684858688898a8a8a8b8a8b8b8b8a89898989898a8989898989898a8b8b8c8e90fdfefefefefefefefefefefefdd39287868788888a8a8a8b8c8c8d8c8c8c898b8a8b8b8a8a8a8b8c8c8c8c8d8d8f9095f4f8fbfcfcfcfcfdfdfdfdfdfbf69788888888898b8c8d8d8e8d8d8e8d8d8a8b8c8c8b8b8c8c8d8e8d8d8d8d8e8f90c48c9295989b9ea2a5a9acb0b5b7b595888788898a8c8c8c8d8e8d8d8c8b898b898a8c8d8d8d8d8d8d8d8e8e8e8d8a94a28285888a8b8c8d8f90919291918f8b88898b8c8d8e8e8f8f8f8f9090908b8f8f8f8f8f8f8f8f8f8f8e8f8f8e8b8f92958081848687898a8a8b8c8d8d8d8c8b898b8c8d8e8f90909090909091918f909090908f8f8f8f8f8f90908f8c8e8f90917e808184858687888888898a8a8b8c8a8c8d8e8f90909191919191919190919190908f8f8f8f909190908c8e8d8e8e8f7e818384858687888889898a8b8c8c8b8c8e90919192929292929292919291919190909090909191908c8d8d8c8c8b8b80828586868688898a8a8a8b8c8c8d8c8b8e909192929393939393939192929190908f8f909090908d8d8d8c8a8989888082848687868587898a8a8a8b8b8b8b898d8f9091919292929393928f908f90908e8e8e8e8e8d8986888888868686858386888a8b8c8b8c8d8e8f8f908f8f8f908e91919393939394959593919191908f8f8e8e8e8e89898a8988878685848183878a8c8d8e8e8e8f909091919090909190919393939494959595939292918f8f8e8e8e8e8a8b8a898887858482807a8184888b8d8e8e8f8f919292929291919292919293939494959595939392908f8e8d8d8d898a8b8a88878583807c7c7c8385898b8d8f9091919090929393929393929091929293939493928e908f8d8c8b8b8c8a8c8c8b89878582807d7d7c7c8085878a8e9091929394929396999b9c9d9d9994929292939494939291908e8d8d8e9297989794908b8784828080818454788386898c8f9193949391adcdd0d0cfcec99d9291918f91908f8e8e8d8c8d8f9bd0d6d4d2d1ceb2888584858a928a3a3751738083878b8e9192949fe1fdfdfdfdfdbf9592918f8f8e8d8c8b8b8c8f97e3fcfbfbfcf8c59086878d94929bb142413e3e4f6874787b8082858a96a1a8abacab9c8c8a8988868584848384848388959b9d9c9890837e8286879abacacd464746494638415b6a6e6f70717577797d7d7c79777776767573757576777676787b7d7d7b7a777672718bb1c6bf956b484a4b5050423730476e7381858a93979395948f8588837e827f8a8f918c90908e8b8e8c909d997b7894a88c633f3c3c4e505055534740425c857d5e76787b878e848b8b8882888480838788828a8c87838880a7cac4bfa87252383c424b55565a595a5a534a475a728f835a555667696e726f7376737573707473727474766d6b645fa7c99f6544474d575a595b5c5f63636261575155667e94845c563f5c6770757c7c817e7d7c797c7b7d7a79806d6d7264aaa9988f6b64626668696c73816c6b66665b5c64738592855c5a447f6c4c657671777c797c797d7b7c7883917e69816894b6a69c807072737572757e9c6f736e6b65656d6c9693845e6263c36f6f8dc06e9881594d62817c7c979ea17358877b99af9d9ca486774747687d93d0727975716f706a7bb4918163806f9c7bb2957570a5a097a0a1af87a79489749b5d4f69625d9cb6b2958fa2a9988b9fc07a7d7a73746d5c6797959a5c933951738174675f6460679783a25c7784719c3c25413234586d67aa76589eb164567fc07e807e7155201d4c646fab5c6f5c8673575394774f785e60716c40464b53675f3c303e3e4037333e99749cae6f8a9fc1808281611c152d3a4525298c728930473d51314351684165683e463c38424332261d2a33313b341b6b66a0aa4d467dc1858a774c4c1b577a5712181d3b1e131d2f22122246451692a379442e1d22123013152a2e3227624e6f53757b5a6c93c08891684249141c29432d14272e171516281e121d323e417c7748343424421723182e7e2738237527246b818687828fbe8b92663f37131f2b4c5915282c15151b2425241b1d5233605135254a63806911151b391a281c140e508f8d8f7d7583908e8f663a2f1a1d294e52151b221b1d20201f251c46636f22291f4690947e730c0d0d1e151c181b173d6c85928e8c7f8a8d8c603725231a1e485f181625284a211b202a404771371d5128358f52496837210a121e2421181653685e545b73807c8b8c5c332b3f1a23675d482c404f5b21171f3b43132517194f56302c17293d25221108231115182069705a55614e424d888a4f321e48291d63514f2c345f361c1233293120340f0a0c152c1012177140111508470f151b26554c5a705b4851558988443324572a2d664b54342b69401b174d34233d3f260d12211830241047782418086a111017294c4d484056705e4c8e853c353040273060424c412e64332c11592e162626181e1318121c9e0b210b0c20086c1e0f1e3a67635f5b554b62918f803e341e321e395f41463a285a3326152c230f2a161d473c48112665210f0b09620b5d430c17498a8077706e5c4f588f743f2f2b38203e51335335394c2828374621324a164a5f674d194a332c28261b5d155c650b143f9b988f867d7767538b6a3b2d32462e42583f453a5a39272f4d5d234757147042425f141b15252a3e2651556e84101646a2a09d968f88817b815f3e2f394783a3556766617647575c70694b798e1f655952621719134f2f31353a6881771f1448a49e9d9c9b958f867c524a75a2838da57e97b49869656a95b6b180aca854779792873023192a2227412f465e561b1549809e9c9d9c9a958f7a6f6ec0b5a7aeb4bbbdb06b6d7076b7b6b3afafa670809b919a51472b392927452e343227152147606b9691949597978d96879caca9b3bcbebc7b6e71719abebdb9b7b6a15a7ba296af4f6e776f5d331f3646625f41323f545a638b8b8b909093959fa0a5abbbbfc09370737479bac1c3c1beb8a5977491ac9e74968d92969f94976b7273532e546f69646380888b9092a1a3a0a7b8bfbfac6f74777698bec1c0bebcb5a9928f74706f74a99ba0a9b0b4b0917c7d6c6382878079726d8a9c95a4a6a0a4b3bcbdb77572747a78b6bec0bebbb8b99b8c756e6c6c6d9aada1a7aeb3b5af897e72706f909089817b7993a9a6a6a4b1bcbcb97f7276787694babdbebcb9b6b6958b6a6a6a6a6a88b1a1a4abb1b4b29d7c7674727998938e88848396a6a4b1bbbaba956c73777676b3babbbbb9b8b4b9908769676867687fbaa1a4a8afb2b1ae8077777872819796928d8c8ba5afb8bab9a86b6d76777292b6b9babab8b8b3bf8e88756c6967697bbfa1a3a3aaafb0af9c74757977718a979694918faeb7b9b8b3756c6f757772b1b6b8babab8b9b2be8d96a1714c586b81b2aaa1a2a4aaacaeac8575757a74719096989590b3b7b8b6876c6f7475738fb2b6b7bbbab5b6b1b38d9aa7823f606d879fb09c9fa0a3a8acaea476777879737491999793b7b7b6996a6d73717574b0b5babbbcb6afb1afa18f89776a324a657696ab949a9da0a5a9aaaa8c74787b766f7a969995b4b5a86d6b6d7170728fb5babebbbab2b0b0bb9e917f5d5d565c5f628fbd8e989d9ea3a7a8a8a477737779736f819a95b4b378696b716e7173b2b7bbbebeb9b3b1b0c39a91725555565656588eb795969b9da1a5a3a5a69072727578716f8a98bb8e68696d6e6f7392b9babebebfb9b5b5b2c694906c5054575252548ba2a992999da1a6a9a5a6a77a72727473717190a76b696a6d6a6e73b5bbbebebfbeb9b4b3afca8b8f644e5e7d544f518597b790969da1a6aaaca9ab9b747172747372747468686b6b6b6c8ebcbcbfbebebab5b5b3b3c3898d5d46494f4c4a4c7f8ec08d959ca1a8aaadacacad8773737473716d";
function locateTeam(img) {
  const W = img.naturalWidth, H = img.naturalHeight, SW = 48, SH = 64, n = SW * SH;
  const sig = new Float32Array(n); let m = 0;
  for (let i = 0; i < n; i++) { sig[i] = parseInt(TEAM_SIG.substr(i * 2, 2), 16); m += sig[i]; }
  m /= n; let ss = 0; for (let i = 0; i < n; i++) { sig[i] -= m; ss += sig[i] * sig[i]; } ss = Math.sqrt(ss);
  let best = { r: -1 };
  for (const f of [1, .97, .94, .91, .88, .85, .82, .79, .76, .73, .7]) {
    const pw = W * f; if (pw * 4 / 3 > H * 1.005) continue;
    const k = SW / pw, cw = Math.round(W * k), ch = Math.round(H * k);
    const c = document.createElement("canvas"); c.width = cw; c.height = ch;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, cw, ch);
    const d = g.getImageData(0, 0, cw, ch).data, Y = new Float32Array(cw * ch);
    for (let i = 0; i < cw * ch; i++) Y[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const xc = Math.round((cw - SW) / 2);
    for (let x0 = Math.max(0, xc - 2); x0 <= Math.min(cw - SW, xc + 2); x0++)
      for (let y0 = 0; y0 <= ch - SH; y0++) {
        let mm = 0; for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) mm += Y[(y0 + y) * cw + x0 + x];
        mm /= n; let num = 0, s2 = 0;
        for (let y = 0, i = 0; y < SH; y++) for (let x = 0; x < SW; x++, i++) { const v = Y[(y0 + y) * cw + x0 + x] - mm; num += v * sig[i]; s2 += v * v; }
        const r = num / (Math.sqrt(s2) * ss + 1e-6);
        if (r > best.r) best = { r, x: x0 / k, y: y0 / k, w: pw };
      }
  }
  // Feinsuche: Ausschnitt direkt aus dem Original auf 48×64 verkleinern und Position/Größe nachjustieren
  if (best.r > 0.5) {
    const c = document.createElement("canvas"); c.width = SW; c.height = SH;
    const g = c.getContext("2d", { willReadFrequently: true });
    const score = (x, y, w) => {
      g.drawImage(img, x, y, w, w * 4 / 3, 0, 0, SW, SH);
      const d = g.getImageData(0, 0, SW, SH).data, Y = new Float32Array(n); let mm = 0;
      for (let i = 0; i < n; i++) { Y[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; mm += Y[i]; }
      mm /= n; let num = 0, s2 = 0; for (let i = 0; i < n; i++) { const v = Y[i] - mm; num += v * sig[i]; s2 += v * v; }
      return num / (Math.sqrt(s2) * ss + 1e-6);
    };
    for (const step of [best.w / 96, best.w / 384]) {
      const b0 = { ...best };
      for (const ws of [0.98, 1, 1.02]) for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
        const w = b0.w * ws, x = b0.x + i * step - (w - b0.w) / 2, y = b0.y + j * step - (w - b0.w) * 2 / 3, r = score(x, y, w);
        if (r > best.r) best = { r, x, y, w };
      }
    }
  }
  console.log("Mannschaftsfoto-Abgleich", best);
  return best.r > 0.6 ? best : null;
}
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
    const loc = locateTeam(P.img);   // Mannschaftsfoto (auch als Screenshot) wiedererkennen → Gesichter automatisch
    if (loc) {
      const k = loc.w / 1200;
      const list = TEAM_BOXES.map(([x, y, w]) => cropFace(P.img, loc.x + (x + w / 2) * k, loc.y + (y + w / 2) * k, w * 1.6 * k));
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
