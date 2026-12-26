# Tabela

Okey, 101, 51, batak, pişti ve tavla için telefondan puan tabelası. Tabelayı açan kişi her elin sayısını yazar, masadaki herkes QR'ı okutup kendi telefonundan canlı izler. Oyun bitince sonuç tek resimle WhatsApp ya da Instagram'da paylaşılır.

Uygulamada oyun kuralı yok: kağıt tabela gibi çalışır. Oyuncunun puanı = başlangıç puanı + girilen sayıların toplamı.

## Yapı

- `index.html`, `css/`, `js/`: derleme adımı olmayan düz HTML, CSS ve JavaScript.
- `js/firebase-config.js`: Firebase web ayarları buraya yapıştırılır.
- `js/games.js`: oyunların hazır ayarları ve puan hesabı.
- `js/app.js`: ekranlar (ana sayfa, oyun seç, QR bekleme odası, katılma, canlı tabela, el girişi, rapor, geçmiş).
- `js/share.js`: oyun sonu paylaşım resmi (telefonda üretilir).
- `firestore.rules`: Firestore güvenlik kuralları.
- `vendor/qrcode.js`: QR üretici (Kazuhiko Arase, MIT lisansı).
- `vendor/jsQR.js`: QR okuyucu yedeği (cozmo/jsQR, Apache 2.0 lisansı). Uygulamadaki QR okut düğmesi önce Chrome'un kendi okuyucusunu kullanır; o yoksa bu dosya yüklenir.
- `.github/workflows/pages.yml`: `main` dalına her gönderimde siteyi GitHub Pages'e yayınlar.

## Firebase kurulumu

1. Firebase konsolunda proje oluştur, Web uygulaması ekle ve verilen ayarları `js/firebase-config.js` dosyasına yapıştır.
2. Authentication > Sign-in method > Google'ı aç.
3. Authentication > Settings > Authorized domains listesine `gokhanlones.github.io` ekle.
4. Firestore Database oluştur, Kurallar sekmesine `firestore.rules` içeriğini yapıştırıp yayınla.

Ücretsiz Spark planı bu ölçekte yeterli (günde 50.000 okuma, 20.000 yazma).

## Veri yapısı

- `users/{uid}`: ad, foto, `gecmisAcikKadar`
- `tables/{tableId}`: yönetici, oyun, ayarlar, durum (`lobby`, `active`, `finished`), `playerUids`, sonuç
- `tables/{tableId}/players/{id}`: oyuncular (misafirler `g_` ile başlar)
- `tables/{tableId}/hands/{handId}`: her elin sayıları
- `tables/{tableId}/private/join`: 30 saniyede bir yenilenen QR anahtarı (sadece yönetici okur). Bitiş zamanı yöneticinin telefon saati ile sunucu saati arasındaki fark hesaba katılarak yazılır; telefonun saati geri olsa da QR çalışır.

## Sürüm numarası

`index.html` ve `js/*.js` içindeki dosya adreslerinin sonunda `?v=22r` gibi bir sürüm var. Her değişiklikte bu değer hepsinde birlikte artırılır; böylece telefonlar eski dosyayı önbellekten getirmez.
