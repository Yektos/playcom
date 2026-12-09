# playcom

Cihazına uyum sağlayan oyun alanı. Statik site: 967 oyunluk katalog, oyun içi
Unity adaptörü ve **APR-Web** otomatik kalite yöneticisi.

## APR-Web nedir?

[`apr`](https://github.com/Yektos/apr) reposundaki **AprGovernor** (Adaptive Pixel Reuse)
fikrinin tarayıcı/WebGL karşılığı. Klasik yaklaşım oyuncuya "Tasarruflu / Dengeli /
Yüksek" seçtirir ve cihazın gerçekten zorlanıp zorlanmadığını hiç ölçmez. APR-Web ise:

1. Oyun motorunun **gerçek kare sürelerini** izler (EMA, `alpha = 0.1`).
2. Saniyede bir örnek alır; hedefin %82'sinin altı 3 örnek boyunca sürerse
   **kademe düşürür** (önce iç çizim ölçeği, sonra FPS tavanı).
3. 8 ardışık rahat örnek + 30 sn bekleme sonrası **kademeyi geri yükseltir**.
4. İki karar arasında **12 sn soğuma** vardır; böylece kademe salınmaz.
5. Öğrenilen kademe **oyun bazında** hatırlanır (`localStorage: complay-apr-level-v1`).

Kademe tablosu (0 en tasarruflu, 5 tam kalite):

| Kademe | Çizim ölçeği | FPS çarpanı |
|---|---|---|
| 5 | %100 | 1.00 |
| 4 | %85 | 1.00 |
| 3 | %75 | 0.90 |
| 2 | %65 | 0.80 |
| 1 | %55 | 0.70 |
| 0 | %50 | 0.60 |

APR-Web yalnızca **Otomatik (APR)** profili seçiliyken çalışır. Manuel profil
seçilirse yönetici donar; profilin sabit ayarları geçerli olur. Ayrıntılar:
[`optimized/apr-governor.js`](optimized/apr-governor.js).

## Klasör yapısı

```
index.html                 Ana uygulama (React, tek dosya)
data/catalog.json          967 oyunun kataloğu
data/link-audit.json       Son bağlantı denetim raporu
data/engine-audit.json     Unity motor dosyalarının denetimi
optimized/unity.html       Unity oyun adaptörü sayfası
optimized/runtime.js       Adaptör çekirdeği: yükleme, kare ölçümü, APR kancaları
optimized/apr-governor.js  APR-Web karar motoru (bağımsız, test edilebilir)
optimized/config.js        Oyun tanımları + profil/kademe ayarları
scripts/audit_links.py     Katalog bağlantı denetimi (tekrar çalıştırılabilir)
tests/                     Uçtan uca ve birim testleri
```

## Bağlantı denetimi

`data/link-audit.json` içindeki rapor `scripts/audit_links.py` ile üretilir:

- 967 oyunun tamamı paralel HTTP GET ile yoklanır (2 KB, yönlendirme takipli).
- Zaman aşımına düşen adresler 45 sn ile bir kez daha denenir; yavaş siteler
  yanlışlıkla "ölü" sayılmaz.
- Görsel dosyası döndüren URL'ler oyun sayılmaz.
- Yerel oyunlar (`./optimized/...`) ağ denetiminden muaftır.

Son çalıştırma sonucu: **972 denetlendi, 967 erişilebilir, 5 kaldırıldı**
(2 ölü adres, 3 görsel döndüren sahte kayıt).

## Geliştirme

```bash
# Bağlantı denetimini yenile
python3 scripts/audit_links.py

# APR-Web birim testleri (salınım, kademe, hatırlama)
node tests/test_governor.js

# runtime.js + governor uçtan uca simülasyon (DOM/Unity taklidi)
node tests/sim_runtime.js

# Canlı site testi (önce: python3 -m http.server 8080)
python3 tests/e2e_apr.py
```

## Notlar

- Oyun dosyaları bu depoda barınmaz; adaptör parçaları CDN'den çeker ve 2 eşzamanlı
  indirmeyle sınırlar.
- >650 MB oyunlar 4 GB RAM'li cihazlarda onay ister.
- Sekme arka plana geçince oyun döngüsü duraklatılır; 3 sn girdi yoksa kare tavanı
  düşer (60 Hz'de 50 FPS'e hizalanır).
