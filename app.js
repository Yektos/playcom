/* playcom — bağımsız, hafif oyun kütüphanesi */
(() => {
"use strict";

const $ = s => document.querySelector(s);
const isLite = () => false; /* ⚡ katalog modu kaldırıldı */
const isWeak = () => document.documentElement.classList.contains("weak");
const pageSize = () => isWeak() ? 24 : 60;

const POWER_GAMES = window.COMPLAY_POWER.games;
const state = { q:"", plat:"", tag:"", sort:"pop", shown:pageSize(), power:new URLSearchParams(location.search).get("power") === "1" };
let GAMES = [], TAGS = [], DESCS = null;

/* ---------- helpers ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const PLAT = { web:"Web", pc:"PC", console:"Konsol", fan:"Fan", tool:"Araç" };
const K = { gb:"GB", gba:"GBA", gc:"GameCube", genesis:"Mega Drive", n64:"N64", nds:"DS", nes:"NES",
            ps1:"PS1", ps2:"PS2", ps3:"PS3", psp:"PSP", xbox:"Xbox", other:"Diğer" };
const norm = s => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g,"");

/* hafif modda daha küçük kapaklar */
function coverSrc(url){
  if (!url) return url;
  /* HD 5500 ısınmasın: kapaklar her zaman küçük variant */
  url = url.replace(/t_cover_big/g, "t_thumb");
  url = url.replace(/library_600x900(_2x)?\.jpg/g, "header.jpg");
  return url;
}

function coverHTML(g, cls=""){
  const alt = esc(g.n);
  if (g.c) return `<img class="${cls}" src="${esc(coverSrc(g.c))}" alt="${alt}" loading="lazy" decoding="async"
      data-cover>`;
  const ini = esc((g.a || g.n).replace(/[^A-Za-z0-9 ]/g,"").trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase() || "?");
  return `<div class="noimg ${cls}">${ini}</div>`;
}
document.addEventListener("error", event => {
  const image = event.target;
  if (image.tagName !== "IMG" || !image.hasAttribute("data-cover")) return;
  const fallback = document.createElement("div");
  fallback.className = "noimg";
  fallback.textContent = (image.alt || "?").trim().split(/\s+/).slice(0,2).map(w=>w[0]).join("").toUpperCase();
  image.replaceWith(fallback);
}, true);
function stars(g){ return g.rn ? `★ ${g.r.toFixed(1)}` : ""; }
function tagline(g){
  const bits = [];
  if (g.k && g.o === "console") bits.push(K[g.k] || g.k);
  else bits.push(PLAT[g.o] || g.o || "");
  if (g.t[0]) bits.push(g.t[0]);
  return bits.filter(Boolean).join(" · ");
}

/* ---------- filtering ---------- */
function filtered(){
  const q = norm(state.q.trim());
  let out = GAMES.filter(g => {
    if (state.power && !POWER_GAMES[g.s]) return false;
    if (state.plat && g.o !== state.plat) return false;
    if (state.tag && !g.t.includes(state.tag)) return false;
    if (q && !(norm(g.n).includes(q) || (g.f && norm(g.f).includes(q)) || g.t.some(t=>t.includes(q)))) return false;
    return true;
  });
  const s = state.sort;
  out.sort((a,b) =>
    s==="az"  ? a.n.localeCompare(b.n,"tr") :
    s==="new" ? (b.ts||0)-(a.ts||0) :
    s==="rate"? ((b.rn?b.r:0)-(a.rn?a.r:0)) || (b.rn||0)-(a.rn||0) :
                (b.p||0)-(a.p||0) || (b.rn||0)-(a.rn||0)
  );
  return out;
}

/* ---------- render ---------- */
const PLAY = s => location.hostname.endsWith(".netlify.app") ? `/play/${encodeURIComponent(s)}` : `play.html?s=${encodeURIComponent(s)}`;

function cardHTML(g,i){
  const st = stars(g);
  const delay = isLite() ? "" : ` style="animation-delay:${Math.min(i,24)*14}ms"`;
  return `<div class="card" data-s="${esc(g.s)}" role="button" tabindex="0"${delay} aria-label="${esc(g.n)}">
    <div class="shot">
      ${g.o ? `<span class="badge">${esc(PLAT[g.o]||g.o)}</span>` : ""}
      ${g.k && g.o==="console" ? `<span class="badge k">${esc(K[g.k]||g.k)}</span>` : ""}
      ${coverHTML(g)}
      ${POWER_GAMES[g.s] ? `<span class="power-badge"><i></i> Serin profil</span>` : ""}
      <span class="play" data-play="${esc(g.s)}" title="Oyna" aria-hidden="true">▶</span>
    </div>
    <div class="info">
      <div class="name">${esc(g.n)}</div>
      <div class="sub"><span class="tagline">${esc(tagline(g))}</span>${st?`<span class="stars">${st}</span>`:""}</div>
    </div>
  </div>`;
}

function render(){
  const list = filtered();
  $("#power-filter").setAttribute("aria-pressed", String(state.power));
  $("#power-filter-label").textContent = state.power ? "Tüm oyunları göster" : `${Object.keys(POWER_GAMES).length} oyunu göster`;
  $("#active-power").hidden = !state.power;
  const grid = $("#grid");
  $("#count").textContent = list.length
    ? `${list.length} oyun${state.q||state.plat||state.tag||state.power ? " bulundu" : ""}`
    : "";
  $("#empty").hidden = list.length > 0;
  grid.innerHTML = list.slice(0, state.shown).map(cardHTML).join("");
  $("#more").hidden = list.length <= state.shown;
}

/* ---------- detail sheet ---------- */
async function loadDescs(){
  if (DESCS) return;
  try { DESCS = await fetch("desc.json").then(r => r.json()); }
  catch { DESCS = {}; }
}

async function openSheet(slug){
  const g = GAMES.find(x => x.s === slug); if (!g) return;
  $("#sheet-hero").innerHTML = (g.b||g.c) ? `<img src="${esc(coverSrc(g.b||g.c))}" alt="" onerror="this.remove()">` : "";
  $("#sheet-cover").innerHTML = coverHTML(g);
  $("#sheet-title").textContent = g.n;
  $("#sheet-alt").textContent = (g.f && g.f !== g.n) ? g.f : "";
  $("#sheet-tags").innerHTML = g.t.map(t=>`<span>${esc(t.replace(/-/g," "))}</span>`).join("");
  const stats = [];
  if (g.rn) stats.push(`<b style="color:#ffc857">★ ${g.r.toFixed(1)}</b> <span>(${g.rn} oy)</span>`);
  stats.push(`<span>${esc(PLAT[g.o]||g.o||"")}</span>`);
  if (g.k && g.o==="console") stats.push(`<span>${esc(K[g.k]||g.k)}</span>`);
  if (POWER_GAMES[g.s]) {
    const pt = POWER_GAMES[g.s].passthrough;
    stats.push(pt
      ? `<span class="sheet-power">★ İlk paket · Serin profil çizim alanını 480p'ye düşürür</span>`
      : `<span class="sheet-power">✓ Oyun içi serin profil · 30 FPS / 480p hedefi</span>`);
  }
  if (g.p) stats.push(`<span><b>${g.p.toLocaleString("tr-TR")}</b> popülerlik</span>`);
  $("#sheet-stats").innerHTML = stats.join("");
  $("#sheet-play").href = PLAY(g.s);
  $("#sheet-desc").textContent = "Yükleniyor…";
  $("#sheet-back").hidden = false;
  document.body.style.overflow = "hidden";
  $("#sheet-x").focus();
  await loadDescs();
  if ($("#sheet-title").textContent === g.n) {
    $("#sheet-desc").textContent = DESCS[g.s] || "Açıklama yok.";
  }
  const play = $("#sheet-play");
  play.href = PLAY(g.s);
  play.setAttribute("aria-label", `${g.n} — oyna`);
}
function closeSheet(){ $("#sheet-back").hidden = true; document.body.style.overflow = ""; }

/* ---------- events ---------- */
$("#grid").addEventListener("click", e => {
  const p = e.target.closest("[data-play]");
  if (p) { e.stopPropagation(); location.href = PLAY(p.dataset.play); return; }
  const c = e.target.closest(".card"); if (c) openSheet(c.dataset.s);
});
$("#grid").addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const p = e.target.closest("[data-play]");
  if (p) { e.preventDefault(); e.stopPropagation(); location.href = PLAY(p.dataset.play); return; }
  const c = e.target.closest(".card");
  if (c) { e.preventDefault(); openSheet(c.dataset.s); }
});
$("#sheet-x").addEventListener("click", closeSheet);
$("#sheet-back").addEventListener("click", e => { if (e.target.id === "sheet-back") closeSheet(); });
addEventListener("keydown", e => {
  if (e.key === "Escape") closeSheet();
  if (e.key === "/" && document.activeElement !== $("#q")) { e.preventDefault(); $("#q").focus(); }
});

let t;
$("#q").addEventListener("input", e => {
  clearTimeout(t);
  t = setTimeout(() => { state.q = e.target.value; state.shown = pageSize(); render(); }, 120);
});
$("#sort").addEventListener("change", e => { state.sort = e.target.value; state.shown = pageSize(); render(); });

$("#plat-chips").addEventListener("click", e => {
  const b = e.target.closest(".chip"); if (!b) return;
  state.plat = b.dataset.plat; state.shown = pageSize();
  [...e.currentTarget.children].forEach(c => c.classList.toggle("on", c === b));
  render();
});
$("#tag-chips").addEventListener("click", e => {
  const b = e.target.closest(".chip"); if (!b) return;
  const tag = b.dataset.tag;
  state.tag = (state.tag === tag) ? "" : tag; state.shown = pageSize();
  [...e.currentTarget.children].forEach(c => c.classList.toggle("on", c.dataset.tag === state.tag));
  render();
});
$("#more").addEventListener("click", () => { state.shown += pageSize(); render(); });
$("#reset").addEventListener("click", () => {
  state.q=""; state.plat=""; state.tag=""; state.power=false; state.shown=pageSize();
  $("#q").value=""; $("#sort").value="pop"; state.sort="pop";
  [...$("#plat-chips").children].forEach((c,i)=>c.classList.toggle("on", i===0));
  [...$("#tag-chips").children].forEach(c=>c.classList.remove("on"));
  render();
});

/* ---------- eski PC: tam performansa geç ---------- */
const weakBtn=$("#weak-full");
if(weakBtn) weakBtn.addEventListener("click",()=>{
  try{localStorage.setItem("playcom-perf","full");}catch(_){}
  document.documentElement.classList.remove("weak");
  const bar=$("#weak-bar"); if(bar) bar.remove();
  state.shown=pageSize(); render();
});

/* ---------- son oynananlar ---------- */
function renderRecent(){
  let arr=[];
  try{arr=JSON.parse(localStorage.getItem("playcom-recent")||"[]");}catch(_){}
  const box=$("#recent"), row=$("#recent-row");
  if(!box||!row) return;
  const items=arr.map(s=>GAMES.find(g=>g.s===s)).filter(Boolean).slice(0,8);
  if(!items.length){box.hidden=true;return;}
  box.hidden=false;
  row.innerHTML=items.map(g=>`
    <button class="recent-card" data-s="${esc(g.s)}" type="button">
      ${g.c?`<img src="${esc(coverSrc(g.c))}" alt="" loading="lazy" decoding="async">`:`<span class="noimg">${esc((g.n||"?").slice(0,2).toUpperCase())}</span>`}
      <span class="recent-name">${esc(g.n)}</span>
    </button>`).join("");
  row.querySelectorAll(".recent-card").forEach(el=>el.addEventListener("click",()=>{
    location.href=PLAY(el.dataset.s);
  }));
}

/* ---------- motor profili filtresi ---------- */
function setPowerFilter(on){
  state.power=on; state.q=""; state.plat=""; state.tag=""; state.shown=pageSize();
  $("#q").value="";
  [...$("#plat-chips").children].forEach((c,i)=>c.classList.toggle("on",i===0));
  [...$("#tag-chips").children].forEach(c=>c.classList.remove("on"));
  const url=new URL(location.href);
  if(on)url.searchParams.set("power","1");else url.searchParams.delete("power");
  history.replaceState(null,"",url.pathname+url.search);
  render();
}
$("#power-filter").addEventListener("click",()=>setPowerFilter(!state.power));
$("#clear-power").addEventListener("click",()=>setPowerFilter(false));

/* ---------- boot ---------- */
fetch("games.json")
  .then(r => { if(!r.ok) throw new Error(r.status); return r.json(); })
  .then(data => {
    GAMES = data;
    const counts = {};
    GAMES.forEach(g => g.t.forEach(t => counts[t] = (counts[t]||0)+1));
    TAGS = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
    $("#tag-chips").innerHTML = TAGS.map(([t,n]) =>
      `<button class="chip" data-tag="${esc(t)}" title="${n} oyun">${esc(t.replace(/-/g," "))}</button>`).join("");
    renderRecent();
    render();
  })
  .catch(err => {
    $("#count").textContent = "";
    $("#empty").hidden = false;
    $("#empty p").textContent = "Veri yüklenemedi. (games.json)";
    console.error(err);
  });

/* desktop kbd hint */
if (matchMedia("(pointer:fine)").matches) $("#kbd").style.display = "";
else $("#kbd").style.display = "none";
})();
