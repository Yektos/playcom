/*! APR-Web — playcom oyun içi otomatik kalite yöneticisi.
 *
 *  apr reposundaki AprGovernor (Adaptive Pixel Reuse) fikrinin tarayıcı /
 *  WebGL karşılığı. Temel fikir aynı: sabit ayar yerine, gerçek kare süreleri
 *  üzerinden cihazı ölç, gerekiyorsa kademeyi düşür, koşullar düzelince
 *  kademeyi geri yükselt ve iki karar arasında salınım (oscillation) yapma.
 *
 *  - Kare süresi EMA (alpha = 0.1) — AprGovernor'daki ile aynı yaklaşım.
 *  - Ağır yük algılanırsa önce iç çizim çözünürlüğü küçülür (piksel işi azalır),
 *    yetmezse FPS tavanı kademeli düşer. Yükseltme ters sırayla yapılır.
 *  - minSamples / cooldown / retry-hysteresis: düşürme kararı 3 ardışık örnek,
 *    yükseltme kararı 8 ardışık rahat örnek ve en az 30 sn beklemeyle verilir.
 *  - Öğrenilen kademe oyun bazında hatırlanır (ayrı bir localStorage anahtarı).
 *
 *  Bu dosya bağımsızdır: tarayıcıda window.ComplayApr, Node'da module.exports.
 */
(function (global, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else global.ComplayApr = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* Kalite kademeleri (hafiften ağıra doğru iyileşir):
   *  scale : iç çizim çözünürlüğü çarpanı (piksel iş yükü ~ scale²)
   *  fpsX  : profilin FPS hedefine çarpan; 1 = tavan yok
   */
  var LEVELS = [
    { scale: 0.50, fpsX: 0.60 }, /* 5 — en tasarruflu */
    { scale: 0.55, fpsX: 0.70 }, /* 4 */
    { scale: 0.65, fpsX: 0.80 }, /* 3 */
    { scale: 0.75, fpsX: 0.90 }, /* 2 */
    { scale: 0.85, fpsX: 1.00 }, /* 1 */
    { scale: 1.00, fpsX: 1.00 }  /* 0 — tam kalite */
  ];

  var DEFAULTS = {
    downRatio: 0.82,   /* hedefin %82 altı = zorlanıyor */
    upRatio: 0.97,     /* hedefin %97 ve üstü = rahat */
    downStreak: 3,     /* 3 ardışık zorlanma örneği (≈3 sn) → kademe düşür */
    upStreak: 8,       /* 8 ardışık rahat örnek (≈8 sn) → kademe yükselt */
    cooldownMs: 12000, /* iki kademe değişimi arası en az 12 sn */
    retryUpMs: 30000,  /* düşürmeden sonra yükseltme denemesi için bekleme */
    blackoutMs: 6000,  /* açılış/derleme sürünmesini yut */
    minSampleMs: 900,  /* örnekler arası en az süre */
    alpha: 0.1,        /* EMA katsayısı */
    startLevel: 3      /* hatırlanan kademe yoksa buradan başla (0 = tam kalite) */
  };

  function AprGovernor(options) {
    this.opts = Object.assign({}, DEFAULTS, options || {});
    this.levels = this.opts.levels || LEVELS;
    this.level = this.levels.length - 1; /* varsayılan: tam kalite */
    this.emaMs = 0;
    this.down = 0;
    this.up = 0;
    this.samples = 0;
    this.lastChangeAt = 0;
    this.readyAt = 0;
    this.frozen = true;
    this.lastReason = "hazır";
    this._lastAt = 0;
  }

  AprGovernor.prototype.maxLevel = function () { return this.levels.length - 1; };
  AprGovernor.prototype.levelInfo = function () { return this.levels[this.level]; };
  AprGovernor.prototype.scale = function () { return this.levels[this.level].scale; };

  /* Yürürlükteki FPS tavanı: profil hedefi × kademe çarpanı.
   * profileFps 0 = sınırsız; o durumda tavan ekran tazeleme hızına oranlanır. */
  AprGovernor.prototype.capFps = function (profileFps, refreshHz) {
    var l = this.levels[this.level];
    if (l.fpsX >= 1) return profileFps;
    var base = profileFps > 0 ? profileFps : (refreshHz || 60);
    return Math.max(24, Math.round(base * l.fpsX));
  };

  /* Oyun hazır olduğunda çağrılır. savedLevel: hatırlanan kademe (yoksa geçerli). */
  AprGovernor.prototype.start = function (now, savedLevel) {
    if (typeof savedLevel === "number" && savedLevel >= 0 && savedLevel <= this.maxLevel()) {
      this.level = Math.round(savedLevel);
    } else if (typeof this.opts.startLevel === "number") {
      /* İlk açılış: tam kaliteden başlayıp dakikalarca öğrenmek yerine
       * ölçülü bir kademeyle başla; cihaz iyiyse kısa sürede yükselir. */
      this.level = Math.min(Math.max(0, Math.round(this.opts.startLevel)), this.maxLevel());
    }
    this.frozen = false;
    this.readyAt = now + this.opts.blackoutMs;
    this.emaMs = 0;
    this.down = 0;
    this.up = 0;
    this.samples = 0;
    this._lastAt = 0;
    this.lastReason = "izleniyor";
  };

  AprGovernor.prototype.freeze = function () { this.frozen = true; };

  /* Her motor karesinde: kare süresi EMA'sı (AprGovernor.Update'ın EMA'sı). */
  AprGovernor.prototype.frame = function (dtMs) {
    if (!(dtMs > 0) || dtMs > 1000) return; /* sekmeye dönüş boşluklarını yut */
    if (this.emaMs === 0) this.emaMs = dtMs;
    else this.emaMs += this.opts.alpha * (dtMs - this.emaMs);
  };

  /* Saniyede bir gerçek ölçüm. actualFps: engine'in bildirdiği FPS,
   * targetFps: o anda yürürlükteki hedef (idle limiti dahil, 0 değilse).
   * Değişim olduysa olay nesnesi, olmadıysa null döner. */
  AprGovernor.prototype.sample = function (actualFps, targetFps, now) {
    if (this.frozen || now < this.readyAt) return null;
    if (!(actualFps > 0) || !(targetFps > 0)) return null;
    if (now - this._lastAt < this.opts.minSampleMs) return null;
    this._lastAt = now;
    this.samples++;

    var cooled = now - this.lastChangeAt >= this.opts.cooldownMs;

    if (actualFps < targetFps * this.opts.downRatio) {
      this.down++;
      this.up = 0;
    } else if (actualFps >= targetFps * this.opts.upRatio) {
      this.up++;
      this.down = 0;
    } else {
      this.down = 0; /* kararsız bölge: yükseltme serisini bozma */
    }

    if (cooled && this.down >= this.opts.downStreak && this.level > 0) {
      this.level--;
      this.lastChangeAt = now;
      this.down = 0;
      this.up = 0;
      this.lastReason = "kademe düşürüldü: hedef tutturulamıyor (" +
        actualFps.toFixed(1) + " / " + targetFps + " FPS)";
      return this.event("down", actualFps, targetFps);
    }

    if (cooled && this.up >= this.opts.upStreak && this.level < this.maxLevel() &&
        now - this.lastChangeAt >= this.opts.retryUpMs) {
      this.level++;
      this.lastChangeAt = now;
      this.down = 0;
      this.up = 0;
      this.lastReason = "kademe yükseltildi: sürekli rahat çalışıyor (" +
        actualFps.toFixed(1) + " / " + targetFps + " FPS)";
      return this.event("up", actualFps, targetFps);
    }

    return null;
  };

  AprGovernor.prototype.event = function (dir, actualFps, targetFps) {
    return {
      changed: true,
      dir: dir,
      level: this.level,
      scale: this.scale(),
      reason: this.lastReason,
      actualFps: actualFps,
      targetFps: targetFps
    };
  };

  AprGovernor.prototype.status = function () {
    return {
      level: this.level,
      maxLevel: this.maxLevel(),
      scale: this.scale(),
      frozen: this.frozen,
      emaMs: Math.round(this.emaMs * 100) / 100,
      samples: this.samples,
      reason: this.lastReason
    };
  };

  AprGovernor.LEVELS = LEVELS;
  AprGovernor.DEFAULTS = DEFAULTS;
  return AprGovernor;
});
