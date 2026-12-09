const AprGovernor = require('../optimized/apr-governor.js');

function run(name, fpsSeries, profileFps=60) {
  const g = new AprGovernor();
  g.start(0, null);
  let t = 7000, changes = [];
  for (const base of fpsSeries) {
    // küçük gürültü
    const fps = Math.max(1, base + (Math.random()*0.6-0.3));
    const target = g.capFps(profileFps, 60);
    const ev = g.sample(fps, target, t);
    if (ev) changes.push(`${ev.dir}@t=${(t/1000).toFixed(0)}s L${ev.level} (${base}fps/${target})`);
    t += 1000;
  }
  console.log(`\n${name}:`);
  console.log("  değişimler:", changes.length ? changes.join(" → ") : "yok");
  console.log("  son kademe:", g.level, "| scale:", g.scale(), "| cap:", g.capFps(profileFps,60), "| reason:", g.lastReason);
  return g;
}

// 1) Sürekli zayıf cihaz (30-40 FPS, 60 hedefe karşı)
run("ZAYIF CİHAZ (35 FPS sabit, 60 hedef)", Array(40).fill(35));

// 2) Güçlü cihaz (60 FPS sabit)
run("GÜÇLÜ CİHAZ (60 FPS sabit, 60 hedef)", Array(40).fill(60));

// 3) Kötüleşen sonra iyileşen cihaz
run("KÖTÜLEŞEN→İYİLEŞEN (40sn: 35, sonra 60)",
  [...Array(20).fill(35), ...Array(40).fill(60)]);

// 4) Kararsız sınırda (hedefin %90'ı — ne düşür ne yükselt)
run("SINIRDA KARARLI (54 FPS = %90, 60 hedef)", Array(40).fill(54));

// 5) Salınım testi: 2sn kötü 2sn iyi döngüsü
const osc = [];
for(let i=0;i<40;i++) osc.push(i%4 < 2 ? 30 : 60);
run("SALINIM TESTİ (30/60 dönüşümlü)", osc);

// 6) Öğrenilen kademe hatırlanır mı
{
  const g = new AprGovernor();
  g.start(0, 2);
  console.log("\nHATIRLAMA: start(savedLevel=2) → level:", g.level, "scale:", g.scale());
}

// 7) freeze çalışıyor mu
{
  const g = new AprGovernor();
  g.start(7000);
  g.freeze();
  const ev = g.sample(10, 60, 20000);
  console.log("FREEZE: ", ev === null ? "OK (örnek yok sayıldı)" : "HATA");
}
