/* runtime.js uçtan uca simülasyon — gerçek dosyayı sahte DOM/Unity ortamında çalıştırır.
 * Motor karelerini cfg.postMainLoop üzerinden gerçekten besler; böylece
 * sample → aprTick → applyAprChange → frame limit + resize zinciri aynen test edilir.
 */
const fs = require('fs');
const { URL: NodeURL } = require('url');
const PATH = require('path').join(__dirname, '..', 'optimized') + '/';
const AprGovernor = require(PATH + 'apr-governor.js');
// config.js'i penceresiz çalıştırıp JSON'a çevir (harici dosya gerekmez)
global.window = {};
require(PATH + 'config.js');
const config = JSON.parse(JSON.stringify(window.COMPLAY_POWER));

function boot(initialProfile, gameSlug='hollow-knight', carryStorage=null) {
  const C = { clock: 0, frameLimit: null, posted: [], cfg: null, listeners: {}, els: {}, size: null, setSizeCalls:0 };
  const el = id => C.els[id] || (C.els[id] = {textContent:'', hidden:false, style:{}, addEventListener(){}, addEventListenerOptions:null});
  const canvas = { width:1066, height:600, style:{}, focus(){}, getContext(){ return null; }, addEventListener(){} };
  C.els['unity-canvas'] = canvas;
  const document = {
    getElementById: el, createElement: () => ({style:{}, setAttribute(){}, addEventListener(){}}),
    head:{appendChild(){}}, addEventListener(){}, hidden:false, title:'', exitPointerLock(){},
    pointerLockElement:null, baseURI:'https://playcom.local/optimized/unity.html',
  };
  // loadScript: appendChild → async onload tetikle
  document.head.appendChild = (script) => { if (script.onload) setTimeout(() => script.onload(), 0); };
  const localStorage = {
    d:{},
    getItem(k){ return k in this.d ? this.d[k] : null; },
    setItem(k,v){ this.d[k]=String(v); },
  };
  if (initialProfile) localStorage.setItem(config.storageKey, initialProfile);
  if (carryStorage) Object.assign(localStorage.d, carryStorage);
  const window = {
    parent:null, COMPLAY_POWER: config, ComplayApr: AprGovernor,
    innerWidth:1280, innerHeight:720, devicePixelRatio:1,
    addEventListener(t,f){ (C.listeners[t]=C.listeners[t]||[]).push(f); },
    requestAnimationFrame: () => 0,
  };
  window.parent = { postMessage: m => C.posted.push(m) };
  const location = { search:'?game='+gameSlug, href:'https://playcom.local/optimized/unity.html?game='+gameSlug,
    origin:'https://playcom.local', reload(){} };
  const performance = { now: () => C.clock };
  const module = {
    complaySetFrameLimit: f => { C.frameLimit = f; },
    complayPauseLoop(){}, complayResumeLoop(){}, complayLoopState: () => ({}),
    setCanvasSize(w,h){ canvas.width=w; canvas.height=h; C.size={w,h}; C.setSizeCalls++; },
  };
  const createUnityInstance = (cv, cfg) => { C.cfg = cfg; return Promise.resolve({ Module: module }); };
  class AbortController { constructor(){ this.signal={aborted:false}; } abort(){ this.signal.aborted=true; } }
  class Blob { constructor(parts, opts){ this.parts=parts; this.type=(opts||{}).type||''; } }
  // fetch taklidi: her URL 200 döner
  const fetchShim = (url) => Promise.resolve({
    ok: true, status: 200,
    blob: () => Promise.resolve(new Blob(['x'])),
    json: () => Promise.resolve({}),
  });
  const src = fs.readFileSync(PATH + 'runtime.js', 'utf8');
  const factory = new Function(
    'window','document','localStorage','navigator','location','URL','performance',
    'requestAnimationFrame','addEventListener','console','AbortController','Blob',
    'createUnityInstance','setTimeout','clearTimeout','fetch',
    src
  );
  const navigator = { hardwareConcurrency:8, deviceMemory:8, getGamepads: () => [] };
  const URLshim = function(u, b){ return new NodeURL(u, b || 'https://playcom.local/'); };
  URLshim.createObjectURL = () => 'blob:mock'; URLshim.revokeObjectURL = () => {};
  const errors = [];
  const consoleShim = { error: (...a) => errors.push(a.join(' ')), log: (...a)=>console.log(...a) };
  let startError = null;
  try {
    factory(window, document, localStorage, navigator, location, URLshim, performance,
      () => 0, () => {}, consoleShim, AbortController, Blob, createUnityInstance,
      (fn) => fn && fn(), () => {}, fetchShim);
  } catch (e) { startError = e; }
  C.startError = startError;

  const api = {
    get rt(){ return window.__complayRuntime; },
    /** Motor karelerini simüle et: secs saniye boyunca fps kare/s. */
    play(secs, fps) {
      const n = Math.round(secs * fps);
      const stepMs = (secs * 1000) / n;
      for (let i = 0; i < n; i++) {
        C.clock += stepMs;
        if (C.cfg && C.cfg.postMainLoop) C.cfg.postMainLoop();
      }
    },
    C, window, localStorage, errors, get startError(){ return C.startError; },
  };
  return api;
}

async function main() {
  const results = [];
  const t = (name, ok, extra='') => { results.push({name, ok}); console.log(`${ok?'PASS':'FAIL'}  ${name}${extra?' — '+extra:''}`); };

  // ===== SENARYO A: auto + zayıf makine =====
  const A = boot('auto');
  await new Promise(r => setTimeout(r, 200)); // Unity yüklemesi (Promise zinciri)
  const rtA = A.rt;
  console.log('cfg:', !!A.C.cfg, '| startError:', A.startError && A.startError.stack.split('\n').slice(0,3).join(' | '), '| hatalar:', A.errors.slice(0,2));
  let st = rtA.getState();

  t('A1: "auto" profili kabul edildi (eski hata: yutuluyordu)', st.profile === 'auto', `profile=${st.profile}`);
  t('A2: auto modda motor tavanı sınırsız (0)', A.C.cfg && A.C.cfg.complayFrameLimit === 0, `limit=${A.C.cfg && A.C.cfg.complayFrameLimit}`);
  t('A3: APR etkin, mod=apr', st.mode === 'apr' && rtA.aprStatus() && !rtA.aprStatus().frozen, `mode=${st.mode}`);
  t('A4: ilk açılış ölçülü kademe 3', rtA.aprStatus().level === 3, `level=${rtA.aprStatus().level}`);

  // blackout (6 sn) + 40 sn zayıf oyun: 34 FPS
  const before = A.C.setSizeCalls;
  A.play(7, 60);      // blackout penceresi, 60 FPS (motor rahat)
  A.play(40, 34);     // gerçek yük: 34 FPS
  st = rtA.getState();
  const as = rtA.aprStatus();
  t('A5: zayıf makinede kademe düştü', as.level < 3, `kademe 3→${as.level}, scale=${as.scale}`);
  t('A6: FPS tavanı bağlandı (sınırsız değil)', typeof A.C.frameLimit === 'number' && A.C.frameLimit > 0 && A.C.frameLimit < 60, `limit=${A.C.frameLimit}`);
  t('A7: çizim çözünürlüğü küçüldü', A.C.setSizeCalls > before, `resize ${before}→${A.C.setSizeCalls} çağrı`);
  const notices = A.C.posted.filter(m => m.type === 'notice');
  t('A8: kullanıcıya notice gönderildi', notices.length >= 1, notices[0] && notices[0].text.slice(0, 60));
  const persisted = JSON.parse(A.localStorage.getItem('complay-apr-level-v1') || '{}');
  t('A9: kademe oyun bazında kaydedildi', Number.isInteger(persisted['hollow-knight']), JSON.stringify(persisted));

  // ===== SENARYO B: aynı oyun yeniden açılır → öğrenilen kademe =====
  const learned = persisted['hollow-knight'];
  const B = boot('auto', 'hollow-knight', A.localStorage.d);
  await new Promise(r => setTimeout(r, 200));
  t('B1: yeniden açılışta öğrenilen kademeyle başlar', B.rt.aprStatus().level === learned, `level=${B.rt.aprStatus().level}`);

  // ===== SENARYO C: manuel profil → governor müdahale etmez =====
  const Cc = boot('cool', '60-seconds-reatomized');
  await new Promise(r => setTimeout(r, 200));
  const lvlC = Cc.rt.aprStatus() ? Cc.rt.aprStatus().level : null;
  Cc.play(30, 25); // çok kötü FPS ama manuel profil
  t('C1: manuel profilde governor donuk', Cc.rt.aprStatus() === null || Cc.rt.aprStatus().frozen === true, `profile=${Cc.rt.getState().profile}`);
  t('C2: manuel profilde FPS tavanı profile sabit', Cc.C.frameLimit === config.profiles.cool.fps, `limit=${Cc.C.frameLimit}`);

  // ===== SENARYO D: iyileşme → yükseltme =====
  const D = boot('auto');
  await new Promise(r => setTimeout(r, 200));
  D.play(7, 60);   // blackout
  D.play(35, 30);  // zorlandı → kademe düşsün
  const dipped = D.rt.aprStatus().level;
  D.play(60, 60);  // sistem rahatladı → yükselmeli
  const recovered = D.rt.aprStatus().level;
  t('D1: kötüleşince düştü, iyileşince yükseldi', dipped < 3 && recovered > dipped, `3→${dipped}→${recovered}`);

  // ===== SENARYO E: güçlü makine → müdahale minimal =====
  const E = boot('auto');
  await new Promise(r => setTimeout(r, 200));
  E.play(7, 60);
  E.play(40, 60);
  const eLvl = E.rt.aprStatus().level;
  t('E1: güçlü makinede kademe korunur (>=3)', eLvl >= 3, `level=${eLvl}`);
  t('E2: güçlü makinede FPS tavanı yok', E.C.frameLimit === 0, `limit=${E.C.frameLimit}`);

  console.log(`\n${results.filter(r=>r.ok).length}/${results.length} test geçti`);
  process.exit(results.every(r=>r.ok) ? 0 : 1);
}
main().catch(e => { console.error('SIM HATASI:', e); process.exit(2); });
