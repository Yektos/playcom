/* complay Unity adapter: real render-size + engine scheduler controls.
 * Intentionally no global requestAnimationFrame/setTimeout overrides.
 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const config = window.COMPLAY_POWER;
  const slug = new URLSearchParams(location.search).get("game");
  const game = config.games[slug];
  const canvas = $("unity-canvas");
  const abort = new AbortController();
  const blobs = [];
  const Apr = window.ComplayApr;
  const profileOrder = ["cool","balanced","native"];
  const state = {slug,ready:false,paused:false,profile:"cool",fps:null,width:1066,height:600,antialias:false,stage:"loading",files:0,totalFiles:0,
    mode:"fixed",aprLevel:5,aprMaxLevel:5,aprScale:1,aprReason:""};
  let instance = null, module = null, ticks = 0, lastSample = performance.now();
  let resumeAfterLoad = false;
  let pauseHidden = true;
  let lastInputAt = performance.now();
  let idleLimited = false;
  let refreshHz = 60;
  let lastFrameAt = 0;
  /* APR: engine'in gerçek kare döngüsünde ölçüm yapıldı mı (postMainLoop ana kancadır) */
  let engineFrameSeen = false;
  let apr = null;
  let autoSeed = null; /* ana uygulamadan gelen tahmini kademe */
  try {
    const saved = localStorage.getItem(config.storageKey);
    const allowed = config.apr ? config.apr.allowedProfiles : ["cool","balanced","native"];
    if (saved && (config.profiles[saved] || (saved === "auto" && allowed.includes("auto")))) state.profile = saved;
  } catch (_) {}
  const isAuto = () => state.profile === "auto";
  function savedAprLevel() {
    try {
      const raw = localStorage.getItem(config.apr.saveKey);
      const saved = raw ? JSON.parse(raw) : null;
      const lvl = saved && saved[slug];
      if (Number.isInteger(lvl)) return lvl;
      return Number.isInteger(autoSeed) ? autoSeed : null;
    } catch (_) { return null; }
  }
  function persistAprLevel(level) {
    try {
      const raw = localStorage.getItem(config.apr.saveKey);
      const saved = raw ? JSON.parse(raw) : {};
      saved[slug] = level;
      localStorage.setItem(config.apr.saveKey, JSON.stringify(saved));
    } catch (_) {}
  }
  function aprInfo() { return {aprLevel:apr ? apr.level : 5, aprMaxLevel:apr ? apr.maxLevel() : 5, aprScale:apr ? apr.scale() : 1, aprReason:apr ? apr.lastReason : ""}; }


  function send(type, extra = {}) {
    if (window.parent !== window) window.parent.postMessage({source:"complay-power",type,...state,...extra},location.origin);
  }
  function profile() { return config.profiles[state.profile] || null; }
  function pokeInput() {
    lastInputAt = performance.now();
    if (idleLimited && module && state.ready && !state.paused) {
      idleLimited = false;
      module.complaySetFrameLimit(profile().fps);
    }
  }
  function measureRefresh() {
    let last = performance.now();
    const start = last;
    const deltas = [];
    function tick(now) {
      const delta = now - last;
      last = now;
      if (delta > 0 && delta < 50) deltas.push(delta);
      if (now - start < 600 && deltas.length < 90) { requestAnimationFrame(tick); return; }
      if (deltas.length < 10) return;
      deltas.sort((a, b) => a - b);
      const measured = 1000 / deltas[Math.floor(deltas.length / 2)];
      const common = [30, 50, 60, 75, 90, 120, 144, 165, 240];
      let best = common[0], bestDiff = Infinity;
      for (const hz of common) { const diff = Math.abs(hz - measured); if (diff < bestDiff) { bestDiff = diff; best = hz; } }
      refreshHz = bestDiff / measured < 0.12 ? best : Math.round(measured);
    }
    requestAnimationFrame(tick);
  }
  measureRefresh();
  function updateHint() {
    const hint = $("power-hint");
    if (!hint) return;
    if (isAuto()) {
      hint.textContent = state.ready && apr ? `${apr.capFps(refreshHz, refreshHz)} FPS tavanı · otomatik kalite` : "Otomatik kalite · ölçüm yapılıyor";
      return;
    }
    const p = profile();
    hint.textContent = p.fps ? `${p.fps} FPS / ${p.height}p hedefi` : "Motorun varsayılan hızı";
  }
  function targetFps() {
    /* Etkin hedef: manuel profilde profil FPS'i; otomatik modda ekran tazeleme
     * hızı, ancak APR bir tavan bağladıysa o tavan. Governor kararlarını bu
     * gerçek hedefe göre verir; böylece tavanlıyken "yüksel" demez. */
    if (isAuto()) {
      const cap = apr ? apr.capFps(0, refreshHz) : 0;
      return cap > 0 ? Math.min(refreshHz, cap) : refreshHz;
    }
    const p = profile();
    return p && p.fps > 0 ? p.fps : refreshHz;
  }
  function renderScale() {
    /* APR ölçeği ile profil ölçeği çarpılır; en küçük etkin ölçek kazanır. */
    const aprScale = apr ? apr.scale() : 1;
    const p = profile();
    if (p && p.height) {
      const w = Math.max(1,window.innerWidth), h = Math.max(1,window.innerHeight);
      return Math.min(1, p.height / (h * aprScale || h), p.width / (w * aprScale || w));
    }
    const dpr = Math.min(window.devicePixelRatio || 1, isAuto() ? 1.5 : 2);
    return dpr * aprScale;
  }
  function dimensions() {
    const p = profile();
    const w = Math.max(1,window.innerWidth), h = Math.max(1,window.innerHeight);
    const scale = renderScale();
    // Even render dimensions avoid repeated rounding/resizing in the engine.
    return {width:Math.max(2,Math.floor(w*scale/2)*2),height:Math.max(2,Math.floor(h*scale/2)*2)};
  }
  function resize() {
    const size = dimensions();
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    if (canvas.width !== size.width || canvas.height !== size.height) {
      if (module && module.setCanvasSize) module.setCanvasSize(size.width,size.height);
      else { canvas.width = size.width; canvas.height = size.height; }
    }
    state.width = canvas.width;
    state.height = canvas.height;
    if (state.ready) send("status");
  }
  function applySettings() {
    if (!isAuto() && !config.profiles[state.profile]) return;
    try { localStorage.setItem(config.storageKey, state.profile); } catch (_) {}
    updateHint();
    state.fps = null; ticks = 0; lastSample = performance.now(); idleLimited = false;
    state.mode = isAuto() ? "apr" : "fixed";
    if (apr) {
      if (isAuto()) apr.start(performance.now(), savedAprLevel());
      else apr.freeze();
    }
    applyFrameLimit();
    resize();
    send("status");
  }
  function applyFrameLimit() {
    if (!module || !module.complaySetFrameLimit) return;
    if (isAuto()) module.complaySetFrameLimit(apr ? apr.capFps(0, refreshHz) : 0);
    else { const p = profile(); module.complaySetFrameLimit(p ? p.fps : 0); }
  }
  function setProfile(next, seed) {
    if (Number.isInteger(seed)) autoSeed = seed;
    if (next === "auto") {
      if (!config.apr || !config.apr.allowedProfiles.includes("auto") || !Apr) return;
      state.profile = "auto";
      applySettings();
      return;
    }
    if (!config.profiles[next]) return;
    state.profile = next;
    applySettings();
  }
  function nudgeProfile(step) {
    const idx = isAuto() ? 0 : profileOrder.indexOf(state.profile);
    if (idx < 0) return;
    const next = profileOrder[Math.min(profileOrder.length - 1, Math.max(0, idx + step))];
    if (next === state.profile) return;
    setProfile(next);
  }
  /* APR karar andı: kademe değiştiyse tavan + çözünürlüğü hemen uygula. */
  function applyAprChange(ev) {
    persistAprLevel(apr.level);
    applyFrameLimit();
    resize();
    send("status");
    if (window.parent !== window) {
      window.parent.postMessage({source:"complay-power",type:"notice",
        text: ev.dir === "down"
          ? `Cihaz zorlandı: kalite kademesi ${apr.level + 1}/${apr.maxLevel() + 1} · çizim ölçeği %${Math.round(apr.scale() * 100)}`
          : `Sistem rahatladı: kalite kademesi ${apr.level + 1}/${apr.maxLevel() + 1} · çizim ölçeği %${Math.round(apr.scale() * 100)}`,
        aprLevel: apr.level}, location.origin);
    }
  }
  /* Saniyede bir çağrılır (gerçek motor karelerinden sayılır). */
  function aprTick(now) {
    if (!apr || !state.ready || state.paused || !isAuto()) return;
    const tgt = targetFps();
    const observed = idleLimited ? Math.min(tgt, idleTarget()) : tgt;
    const ev = apr.sample(state.fps, observed, now);
    if (ev) { state.fps = null; ticks = 0; applyAprChange(ev); }
  }
  function pause(reason = "manual") {
    if (!state.ready) { resumeAfterLoad = true; return; }
    if (state.paused) return;
    module.complayPauseLoop();
    state.paused = true;
    state.fps = 0;
    if (document.pointerLockElement) document.exitPointerLock();
    $("pause-note").textContent = reason === "hidden"
      ? "Sekme arka plana geçti. Gereksiz yükü azaltmak için oyun döngüsü duraklatıldı."
      : "Gereksiz işlemci ve ekran kartı yükünü azaltmak için oyun döngüsü duraklatıldı.";
    $("paused").hidden = false;
    send("status");
  }
  function resume() {
    resumeAfterLoad = false;
    if (!state.ready || !state.paused) return;
    module.complayResumeLoop();
    state.paused = false;
    state.fps = null;
    ticks = 0;
    lastSample = performance.now();
    $("paused").hidden = true;
    canvas.focus({preventScroll:true});
    send("status");
  }
  /* Boşta (3 sn girdi yok) kare tavanı: 60Hz'de 50, diğer ekranlarda 50'ye yuvarlanmış. */
  function idleTarget() {
    const p = profile();
    if (!isAuto() && !(p && p.fps > 0)) return 0;
    const base = isAuto() ? targetFps() : p.fps;
    return base > 0 ? Math.min(base, refreshHz === 60 ? 50 : Math.round((refreshHz / Math.ceil(refreshHz / 50)) * 10) / 10) : 0;
  }
  function sample() {
    if (state.paused) return;
    const now = performance.now();
    if (lastFrameAt && apr) apr.frame(now - lastFrameAt); /* AprGovernor EMA örneği */
    lastFrameAt = now;
    engineFrameSeen = true;
    ticks++;
    const elapsed = now-lastSample;
    // A status message at most once a second, driven by real engine frames.
    if (elapsed >= 1000) {
      state.fps = Math.round(10*ticks*1000/elapsed)/10;
      state.width = canvas.width; state.height = canvas.height;
      ticks = 0; lastSample = now;
      if (state.ready) send("status");
      // Idle scene: stop producing frames nobody interacts with.
      // 60Hz displays keep the requested 50 FPS instead of dropping to 30.
      try {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        if (pads.some(pad => pad && pad.buttons.some(button => button.pressed))) lastInputAt = now;
      } catch (_) {}
      const idleT = idleTarget();
      if (state.ready && !state.paused && module && module.complaySetFrameLimit) {
        if (idleT > 0 && now - lastInputAt >= 3000 && !idleLimited) {
          idleLimited = true;
          module.complaySetFrameLimit(idleT);
        } else if (idleLimited && now - lastInputAt < 3000) {
          idleLimited = false;
          applyFrameLimit();
        }
      }
      aprTick(now);
    }
  }
  function failure(error) {
    abort.abort();
    state.stage = "error";
    $("loading").hidden = false;
    $("load-stage").textContent = "Oyun dosyaları yüklenemedi.";
    $("load-note").textContent = "Kaynak CDN yanıt vermemiş, bağlantı kesilmiş veya bu cihazın belleği yetersiz kalmış olabilir. Tekrar deneyebilirsin.";
    $("retry").hidden = false;
    send("error",{message:"Oyun başlatılamadı"});
    console.error("complay game load:",error);
  }
  if (!game) { $("game-name").textContent = "Oyun bulunamadı"; failure(new Error("Unknown game")); return; }
  $("game-name").textContent = game.name;
  document.title = game.name + " — complay";
  if (game.downloadMB) $("load-note").textContent = `İlk açılışta yaklaşık ${game.downloadMB} MB oyun dosyası indirilir. Düşük çözünürlük dosya boyutunu küçültmez. İndirme eşzamanlılığı: 2.`;
  $("retry").addEventListener("click",() => location.reload());
  $("resume").addEventListener("click",resume);
  ["keydown","pointerdown","touchstart","mousedown","wheel"].forEach(type => addEventListener(type, pokeInput, {passive:true}));
  addEventListener("resize",resize);
  document.addEventListener("visibilitychange",() => {
    if(document.hidden && pauseHidden) pause("hidden");
    else pump();
  });
  addEventListener("pagehide",() => abort.abort(),{once:true});
  addEventListener("message",event => {
    if(event.source !== window.parent || event.origin !== location.origin || event.data?.source !== "complay-player") return;
    const message = event.data;
    if (message.type === "preferences" && typeof message.pauseHidden === "boolean") pauseHidden = message.pauseHidden;
    if (message.type === "profile") setProfile(message.profile, message.seed);
    if (message.type === "pause") pause();
    if (message.type === "resume") resume();
    if (message.type === "status") send("status");
  });
  window.__complayRuntime = {getState:() => ({...state,loop:module?.complayLoopState?.()}),setProfile,nudgeProfile,pause,resume,
    aprStatus:() => (apr ? apr.status() : null)};
  updateHint();resize();send("loading");

  // Only this game's context is changed; other games/pages are untouched.
  const nativeContext = canvas.getContext.bind(canvas);
  canvas.getContext = function(type,attributes) {
    if (/^(webgl2?|experimental-webgl)$/.test(type)) {
      return nativeContext(type,{...attributes,antialias:false,preserveDrawingBuffer:false,powerPreference:"low-power",alpha:false});
    }
    return nativeContext(type,attributes);
  };

  // One shared queue for DATA + WASM: never download 30–50 parts at once.
  let active = 0;
  const waiting = [];
  function pump() {
    if (document.hidden || abort.signal.aborted) return;
    while (active < 2 && waiting.length) {
      const {url,resolve,reject} = waiting.shift();
      active++;
      fetch(url,{signal:abort.signal,mode:"cors",cache:"default"})
        .then(response => {if(!response.ok) throw new Error(`Asset HTTP ${response.status}`); return response.blob();})
        .then(blob => {
          state.files++;
          $("load-files").textContent = `${state.files} / ${state.totalFiles} parça hazır`;
          $("load-progress").style.width = (state.files/state.totalFiles*75)+"%";
          resolve(blob);
        },reject)
        .finally(() => {active--;pump();});
    }
  }
  function queue(url) { return new Promise((resolve,reject) => {waiting.push({url,resolve,reject});pump();}); }
  function list(spec) {
    const result = [];
    for(let i=spec.first;i<=spec.last;i++) result.push(new URL(spec.file+(spec.plain ? "" : ".part")+i,game.base).href);
    return result;
  }
  async function assemble(urls,mime) {
    const pieces = await Promise.all(urls.map(queue));
    // Native Blobs: no full-size Uint8Array copy/concatenation on the JS thread.
    const url = URL.createObjectURL(new Blob(pieces,{type:mime}));
    blobs.push(url);
    return url;
  }
  function loadScript(url) {
    return new Promise((resolve,reject) => {
      const script = document.createElement("script");script.src=url;
      script.onload=resolve;script.onerror=() => reject(new Error("Unity loader unavailable"));
      document.head.appendChild(script);
    });
  }
  async function start() {
    const dataParts = list(game.data);
    const codeParts = typeof game.code === "object" ? list(game.code) : [];
    state.totalFiles = dataParts.length+codeParts.length;
    $("load-stage").textContent = "Oyun dosyaları hazırlanıyor…";
    const [dataUrl,codeUrl] = await Promise.all([
      assemble(dataParts,"application/octet-stream"),
      codeParts.length ? assemble(codeParts,"application/wasm") : Promise.resolve(new URL(game.code,game.base).href),
      loadScript(new URL(game.loader,game.base).href)
    ]);
    $("load-stage").textContent = "Oyun motoru başlatılıyor…";
    /* APR (auto mod): motor sınırsız çizsin; gerçek FPS ölçülür, gerekirse
     * kademe düşürülür ve tavan ancak o zaman bağlanır (adaptive reuse mantığı). */
    if (Apr) {
      apr = new Apr({ startLevel: 3 });
      if (!isAuto()) apr.freeze();
    }
    const engineConfig = {
      dataUrl,codeUrl,
      frameworkUrl:new URL(`frameworks/${game.key}.js?v=1`,location.href).href,
      streamingAssetsUrl:new URL("StreamingAssets",game.base).href,
      companyName:game.company,productName:game.product || game.name,productVersion:game.version,
      matchWebGLToCanvasSize:false,devicePixelRatio:1,
      webglContextAttributes:{antialias:false,preserveDrawingBuffer:false,powerPreference:1,alpha:false},
      complayFrameLimit:isAuto() ? 0 : (profile() ? profile().fps : 0),
      postMainLoop:sample,
      showBanner:(text,type) => {if(type === "error") {$("load-stage").textContent="Oyun motoru hata bildirdi."; console.error(text);}},
    };
    instance = await createUnityInstance(canvas,engineConfig,progress => {
      $("load-progress").style.width = Math.min(99,75+progress*24)+"%";
    });
    module = instance.Module;
    if (!module?.complaySetFrameLimit || !module?.complayPauseLoop || !module?.complayLoopState) throw new Error("Engine adapter not available");
    applyFrameLimit();
    resize();
    const context = nativeContext("webgl2") || nativeContext("webgl") || nativeContext("experimental-webgl");
    state.antialias = !!context?.getContextAttributes()?.antialias;
    state.stage = "ready";
    state.ready = true;
    state.fps = null; ticks = 0; lastSample = performance.now(); lastFrameAt = 0;
    /* APR: hatırlanan kademe ile (yoksa ölçülü başlangıçla) izlemeye başla. */
    if (apr && isAuto()) {
      apr.start(performance.now(), savedAprLevel());
      Object.assign(state, aprInfo());
      updateHint();
    }
    state.mode = isAuto() ? "apr" : "fixed";
    $("loading").hidden = true;
    // Release assembled download references once Unity has consumed them.
    blobs.forEach(url => URL.revokeObjectURL(url));blobs.length=0;
    send("ready");
    if((document.hidden && pauseHidden) || resumeAfterLoad) pause(document.hidden ? "hidden" : "manual");
  }
  // Do not automatically allocate a >650 MB game on a low-memory device.
  // Render scaling cannot shrink the game's compiled code or resident assets.
  if (((navigator.deviceMemory || 8) <= 4 || state.profile === "cool") && game.downloadMB >= 650) {
    state.stage = "needs-consent";
    $("load-stage").textContent = "Bu oyun düşük RAM'li cihazlar için çok ağır olabilir.";
    $("load-files").textContent = `Yaklaşık ${game.downloadMB} MB indirme`;
    $("load-note").textContent = "Tarayıcı düşük bellek sınıfı bildiriyor. Serin profil çizim yükünü azaltır, ancak büyük oyun paketinin RAM ihtiyacını azaltamaz. Tarayıcı sekmesi kapanabilir. Diğer sekmeleri kapatman önerilir.";
    $("start-heavy").hidden = false;
    $("start-heavy").addEventListener("click",() => {
      $("start-heavy").hidden = true;
      state.stage = "loading";
      start().catch(failure);
    },{once:true});
    send("status");
  } else start().catch(failure);
})();
