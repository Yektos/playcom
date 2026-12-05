/* playcom player — only confirmed engine adapters get power controls. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const powerConfig = window.COMPLAY_POWER;
  const profiles = powerConfig.profiles;
  let slug = "";
  try {slug=decodeURIComponent((location.pathname.match(/^\/play\/(.+?)\/?$/)||[])[1]||"");}catch(_){}
  if (!slug) slug = new URLSearchParams(location.search).get("s") || "";
  const entry = powerConfig.games[slug];
  const adapter = entry && !entry.passthrough ? entry : null;
  const sized = !!(entry && entry.passthrough);
  const listed = !!entry;
  const canPower = !!(adapter || sized);
  const PLAT = {web:"Web",pc:"PC",console:"Konsol",fan:"Fan"};
  const frame = $("frame");
  let src = null, current = {ready:false,paused:false,profile:"cool"}, timeout = null, toastTimer = null;
  const weakPC = document.documentElement.classList.contains("weak");
  try {
    const saved=localStorage.getItem(powerConfig.storageKey);
    /* Eski PC'de kayıtlı olsa bile Serin dışına çıkma (native/balanced → cool) */
    if(saved && profiles[saved] && !(weakPC && saved!=="cool")) current.profile=saved;
    else if(weakPC) current.profile="cool";
  } catch(_){}
  if (weakPC) { try {localStorage.setItem(powerConfig.storageKey,"cool");} catch(_){} }
  $("power-supported").hidden = !canPower;
  $("power-unsupported").hidden = !!canPower;
  if (sized) {
    $("power-intro").textContent = "Bu oyunun motoru uzaktan kilitlenemez. Serin profil çizim alanını 480p'ye düşürür — GPU yükü ve ısınma gerçekten azalır.";
    $("pause-game").hidden = true;
    $("engine-status").textContent = "Çizim alanı profili hazır";
  } else {
    $("pause-game").hidden = !adapter;
  }
  $("power").classList.toggle("available",canPower);
  $("power-label").textContent = canPower ? `${profiles[current.profile].name} · hazırlanıyor` : "Profil bilgisi";
  if (adapter) $("power-intro").textContent = "Bu ayarlar menüyü değil, oyunun gerçek çizim çözünürlüğünü ve motor döngüsünü değiştirir. Tercihin bu PC oyunlarında hatırlanır.";
  syncRadios();

  function applySizeProfile(profile) {
    let p = profiles[profile];
    if (!p || !frame) return;
    /* Eski PC: 480p bile ağırsa bir kademe daha düş */
    if (weakPC && p.height === 480) p = {width:640, height:360, name:p.name, fps:p.fps, description:p.description};
    if (!p.height) {
      frame.style.width = "100%"; frame.style.height = "100%";
      frame.style.maxWidth = ""; frame.style.maxHeight = "";
      $("render-size").textContent = "yerel";
      $("engine-status").textContent = "Çizim alanı: sınırsız";
    } else {
      frame.style.width = p.width + "px";
      frame.style.height = p.height + "px";
      frame.style.maxWidth = "100%"; frame.style.maxHeight = "100%";
      $("render-size").textContent = `${p.width} × ${p.height}`;
      $("engine-status").textContent = `Çizim alanı: en fazla ${p.height}p`;
    }
    $("engine-status").classList.add("ready");
    $("aa-status").textContent = p.height ? "Çizim çözünürlüğü profille sınırlı" : "Çizim çözünürlüğü yerel";
    $("power-label").textContent = `${p.name} · çizim alanı`;
  }

  function syncRadios() {
    document.querySelectorAll('[name="power-profile"]').forEach(input => {input.checked=input.value===current.profile;});
  }
  function tell(type,extra={}) {
    if(adapter && frame.contentWindow) frame.contentWindow.postMessage({source:"playcom-player",type,...extra},location.origin);
  }
  function panel(open) {
    $("power-panel").hidden=!open;
    $("power").setAttribute("aria-expanded",String(open));
    if(open) {tell("status");$("power-close").focus();}
    else $("power").focus();
  }
  function message(text) {
    $("toast").textContent=text;$("toast").hidden=false;
    clearTimeout(toastTimer);toastTimer=setTimeout(() => {$("toast").hidden=true;},4000);
  }
  function failed(title,why) {
    clearTimeout(timeout);
    $("veil").hidden=true;$("nope").hidden=false;
    $("nope-title").textContent=title;$("nope-why").textContent=why;
    $("try-again").hidden=!src;
    frame.classList.remove("on");frame.src="about:blank";
    current.ready=false;
    $("pause-game").disabled=true;
  }
  function load() {
    if (!src) return;
    clearTimeout(timeout);
    $("nope").hidden=true;$("veil").hidden=false;
    frame.classList.remove("on");current.ready=false;current.paused=false;
    $("pause-game").disabled=true;
    if(adapter) {
      $("engine-status").textContent="Motorun başlaması bekleniyor…";
      $("engine-status").classList.remove("ready");
      $("measured-fps").textContent="—";$("render-size").textContent="—";
      $("power-label").textContent=`${profiles[current.profile].name} · hazırlanıyor`;
    }
    frame.onload=() => {
      if(frame.getAttribute("src")==="about:blank") return;
      clearTimeout(timeout);frame.classList.add("on");$("veil").hidden=true;
      if(adapter) tell("profile",{profile:current.profile});
      if(sized) applySizeProfile(current.profile);
      try {
        const key="playcom-recent";
        let arr=JSON.parse(localStorage.getItem(key)||"[]");
        arr=arr.filter(s=>s!==slug); arr.unshift(slug);
        localStorage.setItem(key,JSON.stringify(arr.slice(0,12)));
      } catch(_){}
    };
    let finalSrc = resolveGameSrc(src);
    /* PS2.playtab CSP ile iframe'i yasaklıyor — tam sayfada aç, oyun çalışsın */
    if (src.startsWith("/ps2/") || finalSrc.includes("ps2.playtab.fun")) {
      $("veil").hidden = true;
      message("Konsol oyunu açılıyor… (site kısıtı nedeniyle tam sayfa)");
      setTimeout(() => { location.href = finalSrc; }, 350);
      return;
    }
    frame.src = finalSrc;
    timeout=setTimeout(() => failed("Oyun kaynağı yanıt vermedi","Bağlantını kontrol edip yeniden deneyebilirsin. Ağır oyunlarda ilk açılış uzun sürebilir."),45000);
  }
  function update(status) {
    if(!profiles[status.profile])return;
    current={...current,...status};syncRadios();
    const p=profiles[current.profile];
    $("pause-game").disabled=!current.ready;
    $("pause-game").title=current.paused?"Oyuna devam et":"Oyunu duraklat";
    $("pause-game").setAttribute("aria-label",$("pause-game").title);
    $("pause-symbol").textContent=current.paused?"▶":"Ⅱ";
    $("power-label").textContent=current.paused ? "Oyun duraklatıldı" : `${p.name}${current.ready?(p.fps?` · ${p.fps} FPS`:" · sınır yok"):" · hazırlanıyor"}`;
    $("engine-status").textContent=current.paused?"Motor döngüsü duraklatıldı":current.ready?"Motor profili uygulanıyor":"Motorun başlaması bekleniyor…";
    $("engine-status").classList.toggle("ready",!!current.ready);
    $("measured-fps").textContent=current.ready && Number.isFinite(current.fps)?String(current.fps):"—";
    $("render-size").textContent=current.ready?`${current.width} × ${current.height}`:"—";
    $("aa-status").textContent=current.ready?(current.antialias?"MSAA durumu: açık":"MSAA kapalı"):"MSAA kapatılacak";
  }

  addEventListener("message",event => {
    if(!adapter || event.source!==frame.contentWindow || event.origin!==location.origin || event.data?.source!=="playcom-power") return;
    update(event.data);
    if(event.data.type==="error") {
      $("engine-status").textContent="Oyun motoru başlatılamadı";
      $("engine-status").classList.remove("ready");
      $("power-label").textContent="Profil başlatılamadı";
    }
  });
  $("power").addEventListener("click",() => panel($("power-panel").hidden));
  $("power-close").addEventListener("click",() => panel(false));
  document.addEventListener("pointerdown",event => {if(!$("power-panel").hidden && !event.target.closest("#power-panel,#power")) panel(false);});
  addEventListener("keydown",event => {if(event.key==="Escape"&&!$("power-panel").hidden){event.preventDefault();panel(false);}});
  document.querySelectorAll('[name="power-profile"]').forEach(input => input.addEventListener("change",() => {
    if(!profiles[input.value]||!canPower)return;
    current.profile=input.value;
    try {localStorage.setItem(powerConfig.storageKey,input.value);} catch(_){}
    if (adapter) tell("profile",{profile:input.value});
    if (sized) applySizeProfile(input.value);
    if(!adapter||!current.ready) $("power-label").textContent=`${profiles[input.value].name} · ${sized?"çizim alanı":"hazırlanıyor"}`;
  }));
  $("pause-game").addEventListener("click",() => tell(current.paused?"resume":"pause"));
  $("reload").addEventListener("click",() => {
    if(!src)return;
    if(current.ready&&!confirm("Oyun yeniden başlatılacak. Kaydedilmemiş ilerleme kaybolabilir. Devam edilsin mi?"))return;
    load();
  });
  $("try-again").addEventListener("click",load);
  $("fs").addEventListener("click",async () => {
    try {
      if(document.fullscreenElement) await document.exitFullscreen();
      else if($("stage").requestFullscreen)await $("stage").requestFullscreen();
      else message("Bu tarayıcı tam ekranı desteklemiyor.");
    } catch(_) {message("Tarayıcı tam ekrana geçişe izin vermedi.");}
  });


  /* GitHub Pages: site alt klasörde (/repo/). Kök yolları buna göre çevir. */
  const SITE_BASE = (() => {
    const p = location.pathname;
    if (p.includes(".netlify.app/")) return "/";
    const m = p.match(/^(.*\/)[^/]*$/);
    return m ? m[1] : "/";
  })();
  const F_HOSTS = {
    pkm:"https://pokemonworld.net", zmb:"https://zombies.concentric.live",
    q1:"https://q1.pieter.com", q2:"https://q2.pieter.com", q3:"https://q3.pieter.com",
    rtcw:"https://rtcw.pieter.com", ut:"https://ut.pieter.com",
    oli:"https://olivers.tools", ob:"https://outbreakweb.com"
  };
  function resolveGameSrc(src) {
    if (!src) return src;
    if (src.startsWith("/ps2/")) return "https://ps2.playtab.fun" + src.slice(4);
    if (src.startsWith("/d2/"))  return "https://diablo2.virtastic.app" + src.slice(3);
    if (src.startsWith("/pk/"))  return "https://pokebonk.com" + src.slice(3);
    if (src.startsWith("/pplay/")) return "https://play.playtab.fun" + src.slice(6);
    if (src.startsWith("/f/")) {
      const rest = src.slice(3);
      const key = rest.split("/")[0];
      const host = F_HOSTS[key];
      if (host) return host + "/" + rest.slice(key.length + 1);
    }
    if (src.startsWith("/") && !src.startsWith("//")) {
      const base = SITE_BASE.replace(/\/$/, "");
      return base + src;
    }
    return src;
  }

  async function init() {
    if(!slug)return failed("Oyun bulunamadı","Kütüphaneden bir oyun seç.");
    $("name").textContent=adapter?.name || entry?.name || slug.replaceAll("-"," ");
    $("veil-name").textContent=$("name").textContent+" yükleniyor…";
    try {
      const response=await fetch(SITE_BASE+"playmap.json");
      if(!response.ok)throw new Error("playmap");
      const map=await response.json();
      src=map[slug] || null;
      if(!src || /^(ext:|dead:)/.test(src))return failed("Oyun bulunamadı","Bu oyun artık kütüphanede bulunmuyor.");
      load();
    } catch(_) {return failed("Kütüphane yüklenemedi","Bağlantını kontrol edip sayfayı yenile.");}
    // Non-blocking metadata: never waits in the engine startup path.
    try {
      const games=await fetch(SITE_BASE+"games.json").then(r=>r.json());
      const game=games.find(g=>g.s===slug);
      if(!game)return;
      document.title=game.n+" — playcom";$("name").textContent=game.n;
      $("veil-name").textContent=game.n+" yükleniyor…";
      if(game.o){$("plat").textContent=PLAT[game.o]||game.o;$("plat").hidden=false;}
      if(game.c){const image=$("cover");image.src=game.c.replace(/t_cover_big/g,"t_thumb").replace(/library_600x900(_2x)?\.jpg/g,"header.jpg");image.hidden=false;image.onerror=()=>{image.hidden=true;};}
    } catch(_) {}
  }
  init();
})();
