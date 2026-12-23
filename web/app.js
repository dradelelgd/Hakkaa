// حكّاء — واجهة واحدة للكتب المسموعة
const VERSION = "1";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
$("#ver").textContent = "v" + VERSION;

// ---------- storage ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("hakkaa." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("hakkaa." + k, JSON.stringify(v)); } catch {} }
};
let library = store.get("library", {});    // key -> book
let progress = store.get("progress", {});  // key -> {track, pos, dur, updated, book}
const bookKey = b => b.source + ":" + b.id;

// ---------- network (through the app's own proxy, so no CORS problems) ----------
async function getText(url) {
  const r = await fetch("/api/fetch?url=" + encodeURIComponent(url));
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}
async function getJSON(url) { return JSON.parse(await getText(url)); }

// ---------- sources ----------
const Archive = {
  async search(q) {
    const query = `(${q}) AND mediatype:(audio) AND NOT collection:(etree OR georgeblood OR 78rpm)`;
    const url = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(query) +
      "&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=downloads&rows=40&page=1&output=json";
    const j = await getJSON(url);
    return (j.response?.docs || []).map(d => ({
      source: "archive", id: d.identifier,
      title: Array.isArray(d.title) ? d.title[0] : (d.title || d.identifier),
      author: Array.isArray(d.creator) ? d.creator.join("، ") : (d.creator || ""),
      thumb: "https://archive.org/services/img/" + d.identifier,
      extra: d.downloads ? d.downloads.toLocaleString("ar-EG") + " تحميل" : ""
    }));
  },
  async tracks(book) {
    const j = await getJSON("https://archive.org/metadata/" + encodeURIComponent(book.id));
    const files = (j.files || []).filter(f => /mp3/i.test(f.format || "") || /\.mp3$/i.test(f.name));
    if (!files.length) return [];
    // keep one MP3 flavour only (the most common one) so chapters don't repeat
    const count = {};
    files.forEach(f => count[f.format] = (count[f.format] || 0) + 1);
    const best = Object.keys(count).sort((a, b) => count[b] - count[a] ||
      (/vbr/i.test(b) - /vbr/i.test(a)))[0];
    const host = j.server ? "https://archive.org" : "https://archive.org";
    return files.filter(f => f.format === best)
      .sort((a, b) => (parseInt(a.track) || 0) - (parseInt(b.track) || 0) ||
        a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map(f => ({
        title: f.title || f.name.replace(/\.mp3$/i, "").split("/").pop(),
        url: host + "/download/" + encodeURIComponent(book.id) + "/" + f.name.split("/").map(encodeURIComponent).join("/"),
        dur: parseDur(f.length)
      }));
  }
};

const YouTube = {
  async search(q) {
    if ($("#ytSuffix").checked && !/مسموع|صوتي/.test(q)) q += " كتاب مسموع";
    const html = await getText("https://www.youtube.com/results?hl=ar&search_query=" + encodeURIComponent(q));
    const m = html.match(/var ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s) ||
              html.match(/ytInitialData"\]\s*=\s*(\{.*?\});/s);
    if (!m) throw new Error("youtube format");
    const data = JSON.parse(m[1]);
    const out = [];
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (o.videoRenderer?.videoId) { out.push(o.videoRenderer); return; }
      for (const k in o) walk(o[k]);
    })(data);
    return out.map(v => ({
      source: "youtube", id: v.videoId,
      title: v.title?.runs?.map(r => r.text).join("") || v.title?.simpleText || "",
      author: v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || "",
      thumb: "https://i.ytimg.com/vi/" + v.videoId + "/mqdefault.jpg",
      extra: v.lengthText?.simpleText || ""
    }));
  },
  async tracks(book) { return [{ title: book.title, yt: book.id }]; }
};
const SOURCES = { archive: Archive, youtube: YouTube };

// ---------- helpers ----------
function parseDur(s) {
  if (s == null) return 0;
  s = String(s);
  if (s.includes(":")) return s.split(":").reduce((a, p) => a * 60 + parseFloat(p || 0), 0);
  return parseFloat(s) || 0;
}
function fmt(t) {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
}
const SRC_NAME = { archive: "أرشيف", youtube: "يوتيوب" };

function itemHTML(b, opts = {}) {
  const k = bookKey(b), fav = !!library[k], p = progress[k];
  const pct = p && p.dur ? Math.min(100, 100 * p.pos / p.dur) : 0;
  return `<div class="item" data-key="${esc(k)}">
    <img loading="lazy" src="${esc(b.thumb)}" onerror="this.style.visibility='hidden'">
    <div class="meta">
      <div class="t">${esc(b.title)}</div>
      <div class="s"><span class="badge ${b.source}">${SRC_NAME[b.source]}</span>${esc(b.author)}${b.extra ? " · " + esc(b.extra) : ""}</div>
      ${opts.progress && p ? `<div class="s">الفصل ${p.track + 1} · ${fmt(p.pos)}</div><div class="bar"><i style="width:${pct}%"></i></div>` : ""}
    </div>
    ${opts.remove ? `<button class="del" title="شيل من القائمة">✕</button>` : `<button class="star ${fav ? "on" : ""}" title="مكتبتي">★</button>`}
  </div>`;
}
function bindList(el, books, opts = {}) {
  const map = {}; books.forEach(b => map[bookKey(b)] = b);
  el.onclick = e => {
    const it = e.target.closest(".item"); if (!it) return;
    const b = map[it.dataset.key];
    if (e.target.classList.contains("star")) {
      if (library[it.dataset.key]) delete library[it.dataset.key]; else library[it.dataset.key] = b;
      store.set("library", library); e.target.classList.toggle("on"); return;
    }
    if (e.target.classList.contains("del")) { opts.onRemove?.(it.dataset.key); return; }
    openBook(b);
  };
}

// ---------- tabs ----------
let lastTab = "search";
function showTab(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.id === "tab-" + name || t.id === name));
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  if (name !== "details") lastTab = name;
  if (name === "library") renderLibrary();
  if (name === "continue") renderContinue();
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => showTab(b.dataset.tab));
$("#backBtn").onclick = () => showTab(lastTab);

function renderLibrary() {
  const books = Object.values(library);
  $("#libraryList").innerHTML = books.length ? books.map(b => itemHTML(b)).join("")
    : `<div class="empty">مكتبتك فاضية.<br>دوس ★ جنب أي كتاب عشان تحفظه هنا.</div>`;
  bindList($("#libraryList"), books);
}
function renderContinue() {
  const list = Object.entries(progress).sort((a, b) => b[1].updated - a[1].updated).map(([k, p]) => p.book);
  $("#continueList").innerHTML = list.length ? list.map(b => itemHTML(b, { progress: true, remove: true })).join("")
    : `<div class="empty">لسه ما سمعتش حاجة.<br>أي كتاب تبدأ تسمعه هيظهر هنا وتكمّل من مكان ما وقفت.</div>`;
  bindList($("#continueList"), list, { remove: true, onRemove: k => { delete progress[k]; store.set("progress", progress); renderContinue(); } });
}

// ---------- search ----------
$("#searchForm").onsubmit = async e => {
  e.preventDefault();
  const q = $("#q").value.trim(); if (!q) return;
  $("#q").blur();
  const chosen = [];
  if ($("#srcArchive").checked) chosen.push("archive");
  if ($("#srcYoutube").checked) chosen.push("youtube");
  if (!chosen.length) { $("#status").textContent = "اختار مصدر واحد على الأقل."; return; }
  $("#status").textContent = "بدوّر…"; $("#results").innerHTML = "";
  const results = await Promise.all(chosen.map(s => SOURCES[s].search(q).then(r => ({ s, r }), err => ({ s, err }))));
  const books = [], msgs = [];
  // interleave sources so both show near the top
  const lists = results.filter(x => x.r).map(x => x.r);
  for (let i = 0; lists.some(l => i < l.length); i++) lists.forEach(l => l[i] && books.push(l[i]));
  results.forEach(x => {
    if (x.err) msgs.push("تعذّر البحث في " + SRC_NAME[x.s]);
    else msgs.push(SRC_NAME[x.s] + ": " + x.r.length);
  });
  $("#status").textContent = msgs.join(" · ");
  $("#results").innerHTML = books.length ? books.map(b => itemHTML(b)).join("") : `<div class="empty">مفيش نتايج. جرّب كلمة تانية.</div>`;
  bindList($("#results"), books);
};

// ---------- book details ----------
let current = null; // {book, tracks, index}
async function openBook(book) {
  showTab("details");
  $("#detailsHead").innerHTML = `<div class="dhead"><img src="${esc(book.thumb)}" onerror="this.style.visibility='hidden'">
    <div><h2>${esc(book.title)}</h2><div class="s"><span class="badge ${book.source}">${SRC_NAME[book.source]}</span>${esc(book.author)}</div></div></div>`;
  $("#tracks").innerHTML = `<div class="status">بحمّل الفصول…</div>`;
  let tracks;
  try { tracks = await SOURCES[book.source].tracks(book); }
  catch { $("#tracks").innerHTML = `<div class="empty">تعذّر تحميل الكتاب. اتأكد من النت وجرّب تاني.</div>`; return; }
  if (!tracks.length) { $("#tracks").innerHTML = `<div class="empty">الكتاب ده مافيهوش ملفات صوت.</div>`; return; }
  const p = progress[bookKey(book)];
  $("#tracks").innerHTML = tracks.map((t, i) => `<div class="track" data-i="${i}">
      <span class="n">${i + 1}</span><span class="tt">${esc(t.title)}</span><span class="d">${t.dur ? fmt(t.dur) : ""}</span></div>`).join("");
  $("#tracks").onclick = e => { const t = e.target.closest(".track"); if (t) play(book, tracks, +t.dataset.i, 0); };
  if (p) {
    $("#tracks").insertAdjacentHTML("afterbegin",
      `<button class="track" id="resumeBtn" style="border:0;color:var(--acc);font-weight:700">▶ كمّل من الفصل ${p.track + 1} عند ${fmt(p.pos)}</button>`);
    $("#resumeBtn").onclick = ev => { ev.stopPropagation(); play(book, tracks, p.track, p.pos); };
  }
  markPlaying();
}
function markPlaying() {
  document.querySelectorAll("#tracks .track[data-i]").forEach(el =>
    el.classList.toggle("playing", !!current && $("#detailsHead h2")?.textContent === current.book.title && +el.dataset.i === current.index));
}

// ---------- player (audio element or YouTube iframe behind one interface) ----------
const audio = $("#audio");
let yt = null, ytReady = null, mode = "audio";
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
let speed = store.get("speed", 1);

function loadYT() {
  if (ytReady) return ytReady;
  ytReady = new Promise(res => {
    window.onYouTubeIframeAPIReady = () => {
      yt = new YT.Player("ytPlayer", {
        width: "100%", height: "100%",
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: { onReady: () => res(), onStateChange: ytState }
      });
    };
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(s);
  });
  return ytReady;
}
function ytState(e) {
  if (e.data === 0) next(); // ended
  updatePlayBtn();
}

const P = {
  playing() { return mode === "audio" ? !audio.paused : yt && yt.getPlayerState?.() === 1; },
  time() { return mode === "audio" ? audio.currentTime : yt?.getCurrentTime?.() || 0; },
  dur() { return mode === "audio" ? (audio.duration || current?.tracks[current.index]?.dur || 0) : yt?.getDuration?.() || 0; },
  seek(t) { if (mode === "audio") audio.currentTime = t; else yt?.seekTo(t, true); },
  toggle() { if (mode === "audio") audio.paused ? audio.play() : audio.pause(); else P.playing() ? yt.pauseVideo() : yt.playVideo(); },
  rate(r) { audio.playbackRate = r; yt?.setPlaybackRate?.(r); }
};

async function play(book, tracks, index, startAt) {
  saveProgress();
  current = { book, tracks, index };
  const t = tracks[index];
  $("#player").classList.remove("hidden");
  $("#pTitle").textContent = book.title;
  $("#pSub").textContent = tracks.length > 1 ? `الفصل ${index + 1} من ${tracks.length} · ${t.title}` : (book.author || "");
  if (t.yt) {
    mode = "youtube"; audio.pause();
    $("#ytBox").classList.remove("hidden"); $("#ytToggle").classList.remove("hidden");
    await loadYT();
    yt.loadVideoById({ videoId: t.yt, startSeconds: startAt || 0 });
    yt.setPlaybackRate(speed);
  } else {
    mode = "audio"; yt?.pauseVideo?.();
    $("#ytBox").classList.add("hidden"); $("#ytToggle").classList.add("hidden");
    audio.src = t.url;
    audio.playbackRate = speed;
    audio.onloadedmetadata = () => { if (startAt) audio.currentTime = startAt; audio.playbackRate = speed; };
    audio.play().catch(() => {});
  }
  markPlaying(); updatePlayBtn();
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: book.author, album: book.title,
      artwork: [{ src: book.thumb, sizes: "512x512" }] });
    navigator.mediaSession.setActionHandler("nexttrack", next);
    navigator.mediaSession.setActionHandler("previoustrack", prev);
    navigator.mediaSession.setActionHandler("seekforward", () => P.seek(P.time() + 30));
    navigator.mediaSession.setActionHandler("seekbackward", () => P.seek(P.time() - 30));
  }
}
function next() { if (current && current.index < current.tracks.length - 1) play(current.book, current.tracks, current.index + 1, 0); }
function prev() { if (current && current.index > 0) play(current.book, current.tracks, current.index - 1, 0); }

function saveProgress() {
  if (!current) return;
  const pos = P.time(); if (!pos) return;
  progress[bookKey(current.book)] = { book: current.book, track: current.index, pos, dur: P.dur(), updated: Date.now() };
  store.set("progress", progress);
}
setInterval(() => { if (P.playing()) saveProgress(); }, 5000);
addEventListener("beforeunload", saveProgress);
document.addEventListener("visibilitychange", saveProgress);

function updatePlayBtn() { $("#playBtn").textContent = P.playing() ? "⏸" : "▶"; }
audio.onplay = audio.onpause = updatePlayBtn;
audio.onended = next;
audio.onerror = () => { if (audio.src) $("#pSub").textContent = "تعذّر تشغيل الملف ده"; };

let dragging = false;
$("#seekBar").oninput = () => { dragging = true; $("#tCur").textContent = fmt($("#seekBar").value / 1000 * P.dur()); };
$("#seekBar").onchange = () => { P.seek($("#seekBar").value / 1000 * P.dur()); dragging = false; };
setInterval(() => {
  if (!current || dragging) return;
  const d = P.dur(), t = P.time();
  $("#tCur").textContent = fmt(t); $("#tDur").textContent = fmt(d);
  $("#seekBar").value = d ? t / d * 1000 : 0;
  if (mode === "youtube") updatePlayBtn();
}, 500);

$("#playBtn").onclick = () => P.toggle();
$("#back30").onclick = () => P.seek(Math.max(0, P.time() - 30));
$("#fwd30").onclick = () => P.seek(P.time() + 30);
$("#nextBtn").onclick = next;
$("#prevBtn").onclick = prev;
$("#ytToggle").onclick = () => $("#ytBox").classList.toggle("mini");
function showSpeed() { $("#speedBtn").textContent = speed + "×"; }
$("#speedBtn").onclick = () => {
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] || 1;
  store.set("speed", speed); P.rate(speed); showSpeed();
};
showSpeed();

// keep the Windows helper alive while the window is open
setInterval(() => fetch("/api/ping").catch(() => {}), 5000);

$("#q").focus();
