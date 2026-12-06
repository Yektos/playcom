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
  const state = {slug,ready:false,paused:false,profile:"cool",fps:null,width:1066,height:600,antialias:false,stage:"loading",files:0,totalFiles:0};
  let instance = null, module = null, ticks = 0, lastSample = performance.now();
  let resumeAfterLoad = false;
  let pauseHidden = true;
  let lastInputAt = performance.now();
  let idleLimited = false;
  let refreshHz = 60;
  try {
    const saved = localStorage.getItem(config.storageKey);
    if (config.profiles[saved]) state.profile = saved;
  } catch (_) {}

  function send(type, extra = {}) {
    if (window.parent !== window) window.parent.postMessage({source:"complay-power",type,...state,...extra},location.origin);
  }
  function profile() { return config.profiles[state.profile]; }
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
    const p = profile();
    $("power-hint").textContent = p.fps ? `${p.fps} FPS / ${p.height}p hedefi` : "Motorun varsayılan hızı";
  }
  function dimensions() {
    const p = profile();
    const w = Math.max(1,window.innerWidth), h = Math.max(1,window.innerHeight);
    const dpr = p.height ? 1 : Math.min(window.devicePixelRatio || 1,2);
    const scale = p.height ? Math.min(1,p.height/h,p.width/w) : dpr;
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
  function setProfile(next) {
    if (!config.profiles[next]) return;
    state.profile = next;
    try { localStorage.setItem(config.storageKey,next); } catch (_) {}
    updateHint();
    state.fps = null; ticks = 0; lastSample = performance.now(); idleLimited = false;
    if (module && module.complaySetFrameLimit) module.complaySetFrameLimit(profile().fps);
    resize();
    send("status");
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
  function sample() {
    if (state.paused) return;
    ticks++;
    const now = performance.now(), elapsed = now-lastSample;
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
      if (state.ready && !state.paused && module && module.complaySetFrameLimit) {
        const targetFps = profile().fps;
        const idleTarget = targetFps > 0 ? Math.min(targetFps, refreshHz === 60 ? 50 : Math.round((refreshHz / Math.ceil(refreshHz / 50)) * 10) / 10) : 0;
        if (idleTarget > 0 && idleTarget < targetFps && now - lastInputAt >= 3000 && !idleLimited) {
          idleLimited = true;
          module.complaySetFrameLimit(idleTarget);
        } else if (idleLimited && now - lastInputAt < 3000) {
          idleLimited = false;
          module.complaySetFrameLimit(targetFps);
        }
      }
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
    if (message.type === "profile") setProfile(message.profile);
    if (message.type === "pause") pause();
    if (message.type === "resume") resume();
    if (message.type === "status") send("status");
  });
  window.__complayRuntime = {getState:() => ({...state,loop:module?.complayLoopState?.()}),setProfile,pause,resume};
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
    const engineConfig = {
      dataUrl,codeUrl,
      frameworkUrl:new URL(`frameworks/${game.key}.js?v=1`,location.href).href,
      streamingAssetsUrl:new URL("StreamingAssets",game.base).href,
      companyName:game.company,productName:game.product || game.name,productVersion:game.version,
      matchWebGLToCanvasSize:false,devicePixelRatio:1,
      webglContextAttributes:{antialias:false,preserveDrawingBuffer:false,powerPreference:1,alpha:false},
      complayFrameLimit:profile().fps,
      postMainLoop:sample,
      showBanner:(text,type) => {if(type === "error") {$("load-stage").textContent="Oyun motoru hata bildirdi."; console.error(text);}},
    };
    instance = await createUnityInstance(canvas,engineConfig,progress => {
      $("load-progress").style.width = Math.min(99,75+progress*24)+"%";
    });
    module = instance.Module;
    if (!module?.complaySetFrameLimit || !module?.complayPauseLoop || !module?.complayLoopState) throw new Error("Engine adapter not available");
    module.complaySetFrameLimit(profile().fps);
    resize();
    const context = nativeContext("webgl2") || nativeContext("webgl") || nativeContext("experimental-webgl");
    state.antialias = !!context?.getContextAttributes()?.antialias;
    state.stage = "ready";
    state.ready = true;
    state.fps = null; ticks = 0; lastSample = performance.now();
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
