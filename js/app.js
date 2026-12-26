import {
  auth, db, ayarEksik, oturumDinle, googleIleGiris, cikis,
  doc, collection, addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, getDocFromServer,
  onSnapshot, query, where, orderBy, serverTimestamp, writeBatch, arrayUnion, Timestamp,
} from "./fb.js?v=22r";
import { OYUNLAR, GRUPLAR, hizliCoz, oyunBul, tavlaMi, birimler, toplamlar, siralama, bitisUyarisi, etkinSkor, elKazanani } from "./games.js?v=22r";
import { resimUret, paylas } from "./share.js?v=22r";

const $app = document.getElementById("app");
const $modal = document.getElementById("modal");
let kullanici = null;
let oturumHazir = false;
let temizlik = [];           // ekrandan çıkınca kapatılacak dinleyiciler ve zamanlayıcılar
let kurulumOlayi = null;     // "Ana ekrana ekle" için

const QR_YENILEME_MS = 30_000;
const QR_GECERLILIK_MS = 90_000;
const DEVIR_GECERLILIK_MS = 10 * 60_000;
// Koltukta şu an oturan kişinin uid'i: yer devredildiyse yeni oturan, misafirse yok
const oturan = (p) => (p.guest ? null : p.oturan || p.id);
const YONETICI_NABZI_MS = 45_000;
const DEVRALMA_MS = 2 * 60_000;

// ---------- yardımcılar ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rastgele = (n = 20) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const ms = (t) => (t?.toMillis ? t.toMillis() : 0);
const tarihYaz = (t) => (t?.toDate ? t.toDate().toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) : "");
const git = (h) => { if (location.hash === h) yonlendir(); else location.hash = h; };
const siteAdi = () => (location.host + location.pathname).replace(/\/(index\.html)?$/, "");

// Telefon saati ile Firebase sunucu saati arasındaki fark (ms).
// QR ve yer devri anahtarlarının bitiş zamanı yöneticinin telefon saatiyle yazılıyor, kurallar ise
// sunucu saatiyle karşılaştırıyor. Telefonun saati elle ayarlanmış ve geri kalmışsa anahtar daha
// yazıldığı anda "süresi dolmuş" sayılıyordu. Fark bir kez ölçülür ve hesaba katılır.
let farkSozu = null;
let farkUid = null;
function sunucuFarki() {
  if (!kullanici) return Promise.resolve(0);
  if (farkSozu && farkUid === kullanici.uid) return farkSozu;
  farkUid = kullanici.uid;
  const ref = doc(db, "users", kullanici.uid);
  const olc = (async () => {
    const t0 = Date.now();
    await setDoc(ref, { saatOlcum: serverTimestamp() }, { merge: true });
    const t1 = Date.now();
    const sunucu = ms((await getDocFromServer(ref)).data()?.saatOlcum);
    return sunucu ? Math.round(sunucu - (t0 + t1) / 2) : 0;
  })();
  // ölçüm uzarsa QR beklemesin: 6 saniyede sonuç yoksa fark 0 sayılır, sonraki çağrı yeniden ölçer
  farkSozu = Promise.race([olc, new Promise((_, red) => setTimeout(() => red(new Error("zaman aşımı")), 6000))])
    .catch((e) => { console.warn("saat farkı ölçülemedi", e); farkSozu = null; return 0; });
  return farkSozu;
}
const farkYaz = (f) => {
  const dk = Math.round(Math.abs(f) / 60_000);
  return dk >= 1 ? `${dk} dakika` : `${Math.round(Math.abs(f) / 1000)} saniye`;
};

function temizle() {
  temizlik.forEach((f) => { try { f(); } catch {} });
  temizlik = [];
}

function ekran(html) { $app.innerHTML = html; window.scrollTo(0, 0); }

function bildirim(metin) {
  const el = document.createElement("div");
  el.className = "bildirim";
  el.textContent = metin;
  el.onclick = () => el.remove();
  document.body.appendChild(el);
  setTimeout(() => el.remove(), metin.length > 60 ? 9000 : 3500);
}

// Hata kodlarının Türkçe karşılığı. Kod da gösterilir, sorun telefondan anlaşılabilsin.
const HATALAR = {
  "permission-denied": "Bu işlem için izin yok. Firestore kuralları yayınlanmamış olabilir.",
  "unavailable": "İnternet bağlantısı yok gibi görünüyor.",
  "auth/unauthorized-domain": "Bu adres Firebase'de izinli değil. Authentication > Settings > Authorized domains listesine gokhanlones.github.io eklenmeli.",
  "auth/operation-not-allowed": "Google ile giriş kapalı. Authentication > Sign-in method bölümünde Google açılmalı.",
  "auth/configuration-not-found": "Firebase'de Authentication henüz başlatılmamış. Authentication > Get started, sonra Google'ı aç.",
  "auth/network-request-failed": "Bağlantı kurulamadı. İnterneti kontrol edip tekrar dener misin?",
  "auth/too-many-requests": "Çok fazla deneme oldu. Biraz bekleyip tekrar dener misin?",
  "auth/web-storage-unsupported": "Tarayıcı oturum bilgisini saklayamıyor. Gizli sekme yerine normal Chrome sekmesi dener misin?",
};

function hataYaz(e) {
  console.error(e);
  const kod = e?.code || "";
  let metin = HATALAR[kod];
  if (!metin && kod.startsWith("auth/api-key")) metin = "Firebase API anahtarı kabul edilmedi. Ayar dosyasındaki apiKey ya da anahtarın kısıtlamaları kontrol edilmeli.";
  if (!metin) metin = "Bir şeyler ters gitti. Tekrar dener misin?";
  return kod ? `${metin} (${kod})` : metin;
}

function modalAc(html, bagla) {
  $modal.innerHTML = `<div class="modal-kutu">${html}</div>`;
  $modal.hidden = false;
  $modal.onclick = (e) => { if (e.target === $modal) modalKapat(); };
  bagla?.($modal);
}
function modalKapat() { $modal.hidden = true; $modal.innerHTML = ""; }

function avatar(foto, ad, cls = "") {
  const harf = esc((ad || "?").trim().slice(0, 1).toLocaleUpperCase("tr"));
  // Fotoğraf yüklenemezse altındaki baş harf görünür
  return `<span class="avatar harf ${cls}">${harf}${foto ? `<img src="${esc(foto)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}</span>`;
}

function girisButonu(metin = "Google ile giriş yap") {
  return `<button class="btn google" data-giris>${googleIkon} ${esc(metin)}</button>`;
}
const googleIkon = `<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>`;

function girisBagla(kok = $app) {
  kok.querySelectorAll("[data-giris]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await googleIleGiris(); } catch (e) { bildirim(hataYaz(e)); }
    b.disabled = false;
  }));
}

// Instagram / Facebook gibi uygulama içi tarayıcılarda Google girişi çalışmaz.
function uygulamaIciTarayici() {
  return /Instagram|FBAN|FBAV|FB_IAB|musical_ly|TikTok|Snapchat/i.test(navigator.userAgent);
}

function uygulamaIciUyari() {
  const android = /Android/i.test(navigator.userAgent);
  const hedef = location.href.replace(/^https?:\/\//, "");
  const link = android ? `intent://${hedef}#Intent;scheme=https;package=com.android.chrome;end` : location.href;
  ekran(`
    <section class="kart orta">
      <h1>Chrome'da aç</h1>
      <p>Bu sayfa bir uygulamanın kendi tarayıcısında açıldı. Google ile giriş burada çalışmıyor.</p>
      <p>QR'ı telefonun kamerasıyla okutursan sayfa doğrudan Chrome'da açılır.</p>
      <a class="btn ana" href="${esc(link)}">Chrome'da aç</a>
    </section>`);
}

// ---------- QR okut: uygulama içinden kamerayla katılma ----------
// Chrome'un kendi QR çözücüsü (BarcodeDetector) varsa o kullanılır; yoksa (ör. iPhone Safari)
// vendor/jsQR.js gerektiğinde yüklenir. Sadece bu sitenin katılma ve yer devri QR'ları açılır.
let jsqrSozu = null;
function jsqrYukle() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsqrSozu) {
    jsqrSozu = new Promise((ok, red) => {
      const s = document.createElement("script");
      s.src = "vendor/jsQR.js?v=22r";
      s.onload = () => (window.jsQR ? ok(window.jsQR) : red(new Error("jsQR yok")));
      s.onerror = () => { jsqrSozu = null; red(new Error("jsQR yüklenemedi")); };
      document.head.appendChild(s);
    });
  }
  return jsqrSozu;
}

async function qrCozucu() {
  if ("BarcodeDetector" in window) {
    try {
      const turler = (await window.BarcodeDetector.getSupportedFormats?.()) || [];
      if (turler.includes("qr_code")) {
        const d = new window.BarcodeDetector({ formats: ["qr_code"] });
        return async (video) => (await d.detect(video))[0]?.rawValue || null;
      }
    } catch { /* yedeğe geç */ }
  }
  const jsQR = await jsqrYukle();
  const tuval = document.createElement("canvas");
  const ctx = tuval.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    const olcek = Math.min(1, 720 / Math.max(w, h));
    tuval.width = Math.round(w * olcek);
    tuval.height = Math.round(h * olcek);
    ctx.drawImage(video, 0, 0, tuval.width, tuval.height);
    const img = ctx.getImageData(0, 0, tuval.width, tuval.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" })?.data || null;
  };
}

// Okunan yazı bu sitenin katılma (#/k/...) ya da yer devri (#/d/...) adresiyse gidilecek yolu verir.
function tabelaQRYolu(metin) {
  let u;
  try { u = new URL(String(metin || "").trim()); } catch { return null; }
  const kok = (x) => (x.origin + x.pathname.replace(/index\.html$/, "").replace(/\/$/, "")).toLowerCase();
  if (kok(u) !== kok(location)) return null;
  const m = u.hash.match(/^#\/(k|d)\/([A-Za-z0-9]{1,40})\/([a-z0-9]{1,40})$/);
  return m ? `#/${m[1]}/${m[2]}/${m[3]}` : null;
}

function qrDugmeleriBagla(kok = $app) {
  kok.querySelectorAll("[data-qr-okut]").forEach((b) => { b.onclick = () => qrOkut(); });
}

async function qrOkut() {
  if (!navigator.mediaDevices?.getUserMedia) {
    return bildirim("Bu tarayıcı kamerayı açamıyor. QR'ı telefonun kamera uygulamasıyla okutabilirsin.");
  }
  modalAc(`
    <h2>QR okut</h2>
    <div class="tarayici"><video playsinline muted autoplay></video><div class="tarayici-cerceve"></div></div>
    <p class="kucuk orta" data-durum>Kamera açılıyor…</p>
    <button class="btn ince" data-vazgec>Vazgeç</button>`);
  const $video = $modal.querySelector("video");
  const $durum = $modal.querySelector("[data-durum]");
  let akis = null;
  let bitti = false;
  const dur = () => { bitti = true; akis?.getTracks().forEach((t) => t.stop()); };
  $modal.querySelector("[data-vazgec]").onclick = () => { dur(); modalKapat(); };
  try {
    akis = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
  } catch (e) {
    if (!$video.isConnected) return;
    $durum.textContent = e?.name === "NotAllowedError"
      ? "Kamera izni verilmedi. Chrome'da adres çubuğundaki simgeden kamera iznini açıp yeniden deneyebilirsin."
      : e?.name === "NotFoundError" ? "Bu telefonda kamera bulunamadı." : "Kamera açılamadı. Telefonun kamera uygulamasıyla okutmayı deneyebilirsin.";
    return;
  }
  if (!$video.isConnected) return dur(); // bu arada pencere kapandıysa
  $video.srcObject = akis;
  try { await $video.play(); } catch { /* autoplay zaten oynatır */ }
  let coz;
  try { coz = await qrCozucu(); } catch {
    dur();
    $durum.textContent = "QR okuyucu yüklenemedi. İnterneti kontrol edip yeniden deneyebilirsin.";
    return;
  }
  $durum.textContent = "Yöneticinin ekranındaki QR'ı çerçevenin içine getir.";
  let sonYabanci = "";
  const tara = async () => {
    if (bitti) return;
    if (!$video.isConnected) return dur(); // pencere kapandı ya da sayfa değişti: kamerayı kapat
    let metin = null;
    try { if ($video.readyState >= 2) metin = await coz($video); } catch { /* sonraki karede tekrar dene */ }
    if (bitti) return;
    if (metin) {
      const yol = tabelaQRYolu(metin);
      if (yol) {
        dur();
        navigator.vibrate?.(60);
        modalKapat();
        return git(yol);
      }
      if (metin !== sonYabanci) {
        sonYabanci = metin;
        $durum.textContent = "Bu QR bir Tabela masasına ait değil. Yöneticinin ekranındaki QR'ı okutabilirsin.";
      }
    }
    setTimeout(tara, 150);
  };
  tara();
}

// ---------- yönlendirme ----------
function yonlendir() {
  if (!acilisBitti) return; // açılış ekranı duruyor
  temizle();
  modalKapat();
  kabukGuncelle();
  if (ayarEksik) return ayarEksikEkrani();
  if (uygulamaIciTarayici()) return uygulamaIciUyari();

  const parca = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [yol, a, b] = parca;
  if (yol === "yeni") return yeniEkrani();
  if (yol === "m" && a) return masaEkrani(a);
  if (yol === "k" && a && b) return katilEkrani(a, b);
  if (yol === "d" && a && b) return devralEkrani(a, b);
  if (yol === "gecmis") return gecmisEkrani();
  if (yol === "mac" && a) return masaEkrani(a);
  return anaEkran();
}

// ---------- açılış ekranı: internet ve oturum kontrolü ----------
let acilisBitti = false;
const acilisBaslangic = Date.now();

async function internetVarMi() {
  if (!navigator.onLine) return false;
  try {
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(`manifest.webmanifest?k=${Date.now()}`, { cache: "no-store", signal: ctrl.signal });
    clearTimeout(zaman);
    return r.ok;
  } catch { return false; }
}

async function acilisKontrol() {
  const $durum = document.getElementById("acilis-durum");
  if ($durum) $durum.textContent = "Bağlantı kontrol ediliyor…";
  if (!(await internetVarMi())) {
    if ($durum) $durum.innerHTML = `İnternet bağlantısı yok.<br><button class="btn" id="acilis-tekrar">Tekrar dene</button>`;
    document.getElementById("acilis-tekrar")?.addEventListener("click", acilisKontrol);
    return;
  }
  if ($durum) $durum.textContent = "Giriş kontrol ediliyor…";
  if (!oturumHazir) return; // oturum cevabı gelince yeniden çağrılır
  const kalan = 900 - (Date.now() - acilisBaslangic); // yazı bir an da olsa görünsün
  if (kalan > 0) await new Promise((r) => setTimeout(r, kalan));
  if (acilisBitti) return;
  acilisBitti = true;
  document.getElementById("acilis")?.remove();
  yonlendir();
}
window.addEventListener("online", () => { if (!acilisBitti) acilisKontrol(); else bildirim("İnternet bağlantısı geri geldi."); });
window.addEventListener("offline", () => { if (acilisBitti) bildirim("İnternet bağlantısı koptu. Puanlar bağlantı gelince kaydedilir."); });

// ---------- üst bar, yan menü, alt bar ----------
const ikon = {
  ev: `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`,
  arti: `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  gecmis: `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  cop: `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  cikis: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  ayar: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  davet: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="9" cy="8" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M19 8v6M16 11h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  qr: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  indir: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

function kabukGuncelle() {
  const $ust = document.getElementById("ustbar");
  const $alt = document.getElementById("altbar");
  $ust.hidden = false;
  document.getElementById("ust-kisi").innerHTML = kullanici ? avatar(kullanici.photoURL, kullanici.displayName, "kucuk") : "";
  $alt.hidden = !kullanici;
  document.body.classList.toggle("altbarli", !!kullanici);
  const yol = location.hash.replace(/^#\/?/, "").split("/")[0] || "ana";
  $alt.querySelectorAll("[data-yol]").forEach((a) => a.classList.toggle("aktif", a.dataset.yol === yol));
}

function yanMenuAc() {
  const $m = document.getElementById("yanmenu");
  $m.innerHTML = `
    <div class="yanmenu-panel" role="dialog" aria-label="Menü">
      <div class="yanmenu-kisi">
        ${kullanici ? `${avatar(kullanici.photoURL, kullanici.displayName)}<span>${esc(kullanici.displayName || "")}</span>` : `<span class="logo">TABELA</span>`}
      </div>
      ${kullanici ? `
        <a href="#/" data-kapat>${ikon.ev} Ana sayfa</a>
        <a href="#/yeni" data-kapat>${ikon.arti} Tabela aç</a>
        <button data-qr-okut>${ikon.qr} QR okut</button>
        <a href="#/gecmis" data-kapat>${ikon.gecmis} Geçmiş maçlarım</a>
        <button data-davet>${ikon.davet} Arkadaşını davet et</button>
        <button data-ayarlar>${ikon.ayar} Ayarlar</button>
        ${kurulumOlayi ? `<button data-kur>${ikon.indir} Ana ekrana ekle</button>` : ""}
        <button data-cikis>${ikon.cikis} Çıkış yap</button>` : `${girisButonu()}<button data-qr-okut>${ikon.qr} QR okut</button>`}
      <p class="kucuk yanmenu-alt">Masaya katılmak için yöneticinin ekranındaki QR'ı QR okut düğmesiyle ya da telefonun kamerasıyla okutabilirsin.</p>
    </div>`;
  $m.hidden = false;
  requestAnimationFrame(() => $m.classList.add("acik"));
  $m.onclick = (e) => { if (e.target === $m || e.target.closest("[data-kapat]")) yanMenuKapat(); };
  $m.querySelector("[data-cikis]")?.addEventListener("click", async () => { yanMenuKapat(); await cikis(); git("#/"); });
  $m.querySelector("[data-kur]")?.addEventListener("click", () => { yanMenuKapat(); kurulumGoster(); });
  $m.querySelector("[data-ayarlar]")?.addEventListener("click", () => { yanMenuKapat(); ayarlarAc(); });
  $m.querySelector("[data-davet]")?.addEventListener("click", () => { yanMenuKapat(); arkadasDavet(); });
  $m.querySelector("[data-qr-okut]")?.addEventListener("click", () => { yanMenuKapat(); qrOkut(); });
  girisBagla($m);
}
// Arkadaşını davet et: telefonun paylaş penceresiyle uygulamanın adresini gönderir.
// Masaya katılma yine sadece QR ile; bu bağlantı yalnızca uygulamayı açar.
async function arkadasDavet() {
  const url = `${location.origin}${location.pathname.replace(/index\.html$/, "")}`;
  const metin = "Okey, 101, batak, pişti, tavla… Kağıt tabela yerine Tabela'yı kullanıyoruz, sen de gel:";
  try {
    if (navigator.share) return await navigator.share({ title: "Tabela", text: metin, url });
  } catch (e) {
    if (e?.name === "AbortError") return; // paylaşım penceresi kapatıldı
  }
  try {
    await navigator.clipboard.writeText(`${metin} ${url}`);
    bildirim("Davet bağlantısı kopyalandı, istediğin yere yapıştırabilirsin.");
  } catch {
    bildirim(url);
  }
}

function yanMenuKapat() {
  const $m = document.getElementById("yanmenu");
  $m.classList.remove("acik");
  setTimeout(() => { $m.hidden = true; $m.innerHTML = ""; }, 200);
}

function ayarEksikEkrani() {
  ekran(`
    <section class="kart orta">
      <h1>Tabela</h1>
      <p>Firebase ayarı henüz eklenmedi. <code>js/firebase-config.js</code> dosyasına Firebase web ayarlarını yapıştırınca uygulama çalışır.</p>
    </section>`);
}

// ---------- 1. Ana sayfa ----------
async function anaEkran() {
  if (!kullanici) return girisEkrani();
  ekran(`
    <p class="selam">Merhaba ${esc((kullanici.displayName || "").split(" ")[0])}</p>
    <section class="ist-serit" id="istatistik" aria-label="İstatistikler">
      ${["Günün şampiyonu", "Haftanın şampiyonu", "Ayın şampiyonu", "En fazla galibiyet", "En hızlı el", "En hızlı oyuncu"]
        .map((b) => `<div class="ist-kart"><span>${b}</span><strong>…</strong></div>`).join("")}
    </section>
    <div class="noktalar" id="ist-noktalar" aria-hidden="true"></div>
    <button class="btn qr-okut-btn" data-qr-okut>${ikon.qr} QR okut, masaya katıl</button>
    <h2 class="ana-baslik">Tabela aç</h2>
    ${oyunListesi()}
    ${kurulumOlayi ? `<button class="btn ince" data-kur>Ana ekrana ekle</button>` : ""}
    <div class="banner-yeri" data-reklam="ana"></div>`);
  $app.querySelector("[data-kur]")?.addEventListener("click", kurulumGoster);
  qrDugmeleriBagla();
  oyunListesiBagla();
  try {
    const maclar = await benimMaclarim();
    const $ist = document.getElementById("istatistik");
    if ($ist) { $ist.innerHTML = istatistikKartlari(maclar); seritAkit($ist, document.getElementById("ist-noktalar")); }
  } catch (e) {
    const $ist = document.getElementById("istatistik");
    if ($ist) $ist.innerHTML = `<div class="ist-kart"><span>İstatistik</span><strong>${esc(hataYaz(e))}</strong></div>`;
  }
}

// İstatistik şeridi: kartlar ekranı kaplar, 4 saniyede bir sonrakine geçer, sona gelince tek tek geri döner.
// Parmakla kaydırınca otomatik geçiş birkaç saniye bekler. Alttaki noktalar hangi kartta olunduğunu gösterir.
const SERIT_ARALIK = 4000;
function seritAkit(el, $nokta) {
  const kartlar = [...el.children];
  if ($nokta) $nokta.innerHTML = kartlar.map(() => "<i></i>").join("");
  const sira = () => Math.round(el.scrollLeft / (el.clientWidth || 1));
  const isaretle = () => {
    const i = sira();
    $nokta?.querySelectorAll("i").forEach((n, k) => n.classList.toggle("aktif", k === i));
  };
  isaretle();
  let sonDokunus = 0, yon = 1;
  const dokun = () => { sonDokunus = Date.now(); };
  ["pointerdown", "touchstart", "touchend", "wheel"].forEach((o) => el.addEventListener(o, dokun, { passive: true }));
  el.addEventListener("scroll", isaretle, { passive: true });
  const zaman = setInterval(() => {
    if (!el.isConnected || document.hidden || kartlar.length < 2 || Date.now() - sonDokunus < 4000) return;
    // sona gelince geri döner, başa gelince yine ileri: tek tek gidip gelir
    const i = sira();
    if (i >= kartlar.length - 1) yon = -1;
    else if (i <= 0) yon = 1;
    el.scrollTo?.({ left: (i + yon) * el.clientWidth, behavior: "smooth" });
  }, SERIT_ARALIK);
  temizlik.push(() => clearInterval(zaman));
}

// Ana sayfa istatistikleri: oynadığın maçlardan (misafirsiz olanlar) hesaplanır
function istatistikKartlari(maclar) {
  const dogru = maclar.filter((t) => t.dogrulanmis !== false);
  // uid -> ad, tek kişilik sonuç satırlarından
  const adlar = {};
  dogru.forEach((t) => (t.sonuc || []).forEach((s) => { if ((s.uids || []).length === 1) adlar[s.uids[0]] ||= s.ad; }));
  const ad = (uid) => (uid === kullanici.uid ? "Sen" : (adlar[uid] || "Oyuncu").split(" ")[0]);

  const simdi = new Date();
  const gun = new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate()).getTime();
  const hafta = gun - ((simdi.getDay() + 6) % 7) * 86400000; // pazartesi
  const ay = new Date(simdi.getFullYear(), simdi.getMonth(), 1).getTime();

  const sampiyon = (baslangic) => {
    const say = {};
    dogru.filter((t) => ms(t.finishedAt) >= baslangic).forEach((t) => (t.winnerUids || []).forEach((u) => { say[u] = (say[u] || 0) + 1; }));
    const en = Object.entries(say).sort((a, b) => b[1] - a[1])[0];
    return en ? { ana: ad(en[0]), alt: `${en[1]} galibiyet` } : null;
  };

  let hizli = null;
  const oyuncu = {};
  dogru.forEach((t) => {
    if (t.hizliEl && (!hizli || t.hizliEl.ms < hizli.ms)) hizli = { ...t.hizliEl, oyun: t.gameName };
    Object.values(t.elSureleri || {}).forEach((o) => {
      const anahtar = (o.uids || []).join("+") || o.ad;
      const x = (oyuncu[anahtar] ||= { uids: o.uids || [], ad: o.ad, toplam: 0, adet: 0 });
      x.toplam += o.toplam; x.adet += o.adet;
    });
  });
  const enHizliOyuncu = Object.values(oyuncu).filter((o) => o.adet >= 3).sort((a, b) => a.toplam / a.adet - b.toplam / b.adet)[0];
  const kim = (o) => (o.uids?.length === 1 && (o.uids[0] === kullanici.uid || adlar[o.uids[0]]) ? ad(o.uids[0]) : (o.ad || "Oyuncu").split(" ")[0]);

  const kartlar = [
    ["Günün şampiyonu", sampiyon(gun)],
    ["Haftanın şampiyonu", sampiyon(hafta)],
    ["Ayın şampiyonu", sampiyon(ay)],
    ["En fazla galibiyet", sampiyon(0)],
    ["En hızlı el", hizli ? { ana: sureYaz(hizli.ms), alt: `${kim(hizli)} · ${hizli.oyun || ""}` } : null],
    ["En hızlı oyuncu", enHizliOyuncu ? { ana: kim(enHizliOyuncu), alt: `el başına ${sureYaz(enHizliOyuncu.toplam / enHizliOyuncu.adet)}` } : null],
  ];
  return kartlar.map(([b, v]) => `<div class="ist-kart${v ? "" : " bos"}"><span>${b}</span><strong>${v ? esc(v.ana) : "Henüz yok"}</strong>${v ? `<em>${esc(v.alt)}</em>` : ""}</div>`).join("");
}

async function kurulumGoster() {
  if (!kurulumOlayi) return;
  kurulumOlayi.prompt();
  await kurulumOlayi.userChoice.catch(() => {});
  kurulumOlayi = null;
}

// Giriş ekranı: tam ekran, üst ve alt bar gizli
function girisEkrani() {
  document.getElementById("ustbar").hidden = true;
  const oyunlar = ["Okey", "101", "51", "Batak", "Pişti", "Tavla"];
  const madde = (ikonSvg, baslik, metin) => `<li><span class="giris-ikon">${ikonSvg}</span><span><strong>${baslik}</strong>${metin}</span></li>`;
  ekran(`
    <section class="giris">
      <div class="giris-ust">
        <span class="giris-logo">TABELA</span>
        <p class="giris-slogan">Oyunun puanını kağıtla değil, telefonla tut.</p>
      </div>
      <div class="giris-oyunlar">${oyunlar.map((o) => `<span>${o}</span>`).join("")}</div>
      <ul class="giris-maddeler">
        ${madde(`<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 20h16M7 16V9M12 16V5M17 16v-4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`, "Canlı tabela", "Biri yazar, masadaki herkes kendi telefonundan izler.")}
        ${madde(`<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>`, "QR ile katıl", "Kamerayla okut, link ya da kod yok.")}
        ${madde(`<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 15V4M8 8l4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`, "Sonucu paylaş", "Oyun bitince kazananı tek resimle gönder.")}
      </ul>
      <div class="giris-alt">
        ${girisButonu("Google ile devam et")}
        <button class="btn ince" data-qr-okut>${ikon.qr} QR okut, masaya katıl</button>
        <p class="giris-not">Bir kez giriş yapman yeter, bu telefonda oturumun açık kalır.</p>
      </div>
    </section>`);
  girisBagla();
  qrDugmeleriBagla();
}

// ---------- 2. Oyun seç ----------
// Oyun listesi hem ana sayfada hem "Tabela aç" sayfasında kullanılır
function oyunListesi() {
  return GRUPLAR.map((g) => {
    const oyunlar = OYUNLAR.filter((o) => o.grup === g);
    if (!oyunlar.length) return "";
    return `<h3 class="oyun-grup">${esc(g)}</h3>
    <section class="oyunlar">
      ${oyunlar.map((o) => `<button class="oyun-kart" data-oyun="${o.id}"><strong>${esc(o.ad)}</strong><span>${esc(o.aciklama)}</span></button>`).join("")}
    </section>`;
  }).join("");
}

function oyunListesiBagla() {
  $app.querySelectorAll("[data-oyun]").forEach((b) => b.onclick = async () => {
    if (b.dataset.oyun !== "tavla") return ayarEkrani(b.dataset.oyun);
    // Tavlada ayar yok: dokununca masa açılır
    const o = oyunBul("tavla");
    b.disabled = true;
    try {
      const id = await masaOlustur(o, { startScore: 0, kazanan: "yuksek", elSayisi: null, hedefPuan: null, sifir: false, esli: false }, true);
      git("#/m/" + id);
    } catch (err) { bildirim(hataYaz(err)); b.disabled = false; }
  });
}

function yeniEkrani() {
  if (!kullanici) return git("#/");
  ekran(`
    <div class="sayfa-baslik"><span class="logo">Oyun seç</span></div>
    ${oyunListesi()}`);
  oyunListesiBagla();
}

// Tabela açma: ilk bakışta sadece oyunun ne zaman bittiği ve tekli/eşli; kalan her şey
// oyunun hazır ayarıyla gelir, "Diğer ayarlar"ın içinde durur.
function ayarEkrani(oyunId) {
  const o = oyunBul(oyunId);
  const bitis = o.elSayisi ? "el" : o.bitisPuani != null ? "puan" : "yok";
  const secenek = (ad, deger, metin, secili) =>
    `<label class="secim"><input type="radio" name="${ad}" value="${deger}" ${secili ? "checked" : ""}><span>${metin}</span></label>`;
  ekran(`
    <div class="sayfa-baslik"><span class="logo">${esc(o.ad)}</span></div>
    <form class="kart form" id="ayar">
      <div class="alan">
        <span class="alan-ad">Oyun ne zaman biter?</span>
        <div class="secimler">
          ${secenek("bitis", "el", "El sayısı", bitis === "el")}
          ${secenek("bitis", "puan", "Puana gelince", bitis === "puan")}
          ${secenek("bitis", "yok", "Elle bitiririm", bitis === "yok")}
        </div>
        <input name="bitisSayi" type="text" inputmode="numeric" aria-label="Bitiş sayısı"
          value="${bitis === "el" ? o.elSayisi : bitis === "puan" ? o.bitisPuani : ""}" ${bitis === "yok" ? "hidden" : ""}>
      </div>
      <div class="alan">
        <span class="alan-ad">Nasıl oynanıyor?</span>
        <div class="secimler">
          ${secenek("esli", "", "Tekli", !o.esli)}
          ${secenek("esli", "1", "Eşli (2 takım)", o.esli)}
        </div>
      </div>
      <details class="diger">
        <summary>Diğer ayarlar</summary>
        <label>Başlangıç puanı<input name="startScore" type="text" inputmode="numeric" value="${o.startScore}"></label>
        <label>Kim kazanır
          <select name="kazanan">
            <option value="yuksek" ${o.kazanan === "yuksek" ? "selected" : ""}>En yüksek puan</option>
            <option value="dusuk" ${o.kazanan === "dusuk" ? "selected" : ""}>En düşük puan</option>
          </select></label>
        <label>Puan nasıl yazılır
          <select name="yazim">
            <option value="herkes" ${o.yazim === "herkes" ? "selected" : ""}>Herkes kendi sayısını alır</option>
            <option value="dusurur" ${o.yazim === "dusurur" ? "selected" : ""}>Biten dışındakilere aynı sayı yazılır</option>
            <option value="alir" ${o.yazim === "alir" ? "selected" : ""}>Biten, diğerlerinin toplamını alır</option>
          </select></label>
        <label>Yazılan sayılar
          <select name="isaret">
            <option value="arti" ${o.isaret !== "eksi" ? "selected" : ""}>Artı sayılır</option>
            <option value="eksi" ${o.isaret === "eksi" ? "selected" : ""}>Eksi sayılır (düşülür)</option>
          </select></label>
        <label>Hazır düğmeler<input name="hizli" type="text" autocomplete="off" value="${esc(o.hizli || "")}">
          <small>Virgülle ayır. "Bitti -101" o sayıyı yazar, "×2" katlar, "Rıfkı =-320" elin toplamını belirler.</small></label>
        <label class="onay"><input name="benOynuyorum" type="checkbox" checked> Ben de oynuyorum</label>
      </details>
      <button class="btn ana buyuk" type="submit">Tabelayı aç</button>
    </form>`);
  const $f = document.getElementById("ayar");
  const $sayi = $f.elements.bitisSayi;
  $f.querySelectorAll('input[name="bitis"]').forEach((r) => r.onchange = () => {
    $sayi.hidden = r.value === "yok";
    // seçenek değişince o oyunun hazır sayısı gelsin
    if (r.value === "el") $sayi.value = o.elSayisi ?? "";
    if (r.value === "puan") $sayi.value = o.bitisPuani ?? "";
    if (r.value !== "yok") $sayi.focus();
  });
  $f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData($f);
    const sayi = (v) => { const n = parseInt(String(v ?? "").trim(), 10); return Number.isFinite(n) ? n : null; };
    const tur = fd.get("bitis");
    const settings = {
      startScore: sayi(fd.get("startScore")) ?? 0,
      kazanan: fd.get("kazanan"),
      elSayisi: tur === "el" ? sayi(fd.get("bitisSayi")) : null,
      bitisPuani: tur === "puan" ? sayi(fd.get("bitisSayi")) : null,
      yazim: fd.get("yazim"),
      isaret: fd.get("isaret"),
      hizli: String(fd.get("hizli") || "").trim(),
      esli: !!fd.get("esli"),
    };
    const btn = $f.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const id = await masaOlustur(o, settings, !!fd.get("benOynuyorum"));
      git("#/m/" + id);
    } catch (err) { bildirim(hataYaz(err)); btn.disabled = false; }
  };
}

async function masaOlustur(oyun, settings, benOynuyorum) {
  const ref = doc(collection(db, "tables"));
  await setDoc(ref, {
    adminUid: kullanici.uid,
    adminName: kullanici.displayName || "Yönetici",
    gameType: oyun.id,
    gameName: oyun.ad,
    settings,
    status: "lobby",
    playerUids: benOynuyorum ? [kullanici.uid] : [],
    adminSeenAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    startedAt: null,
    finishedAt: null,
    venueId: null,   // kahvehane sürümü için ayrıldı
    masaNo: null,
  });
  if (benOynuyorum) {
    await setDoc(doc(db, "tables", ref.id, "players", kullanici.uid), {
      name: kullanici.displayName || "Oyuncu", photo: kullanici.photoURL || "",
      seat: 0, team: 1, guest: false, joinedAt: serverTimestamp(),
    });
  }
  return ref.id;
}

// ---------- 3-8. Masa: bekleme odası, canlı tabela, rapor ----------
function masaEkrani(tid) {
  const durum = { table: null, players: [], hands: [], hamEller: [], onayIste: {}, uyariGorulen: -1 };
  const ayarDinlenen = new Set();
  ekran(`<div class="yukleniyor">Yükleniyor…</div>`);

  const ciz = () => {
    if (!durum.table) return;
    const t = durum.table;
    const yonetici = kullanici && kullanici.uid === t.adminUid;
    if (t.status === "lobby") return yonetici ? lobiYonetici(tid, durum) : lobiOyuncu(tid, durum);
    if (t.status === "active") return tavlaMi(t) ? tavlaEkrani(tid, durum, yonetici) : canliTabela(tid, durum, yonetici);
    return rapor(tid, durum);
  };

  temizlik.push(onSnapshot(doc(db, "tables", tid), (s) => {
    if (!s.exists()) return ekran(`<section class="kart orta"><p>Bu tabela bulunamadı.</p><a class="btn" href="#/">Ana sayfa</a></section>`);
    const onceki = durum.table?.status;
    durum.table = { id: s.id, ...s.data() };
    if (onceki && onceki !== durum.table.status) modalKapat();
    nabizAyarla(tid, durum);
    ciz();
  }, (e) => bildirim(hataYaz(e))));
  temizlik.push(onSnapshot(collection(db, "tables", tid, "players"), (s) => {
    durum.players = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    // kayıtlı oyuncuların "puan onayı" ayarını izle
    if (kullanici) durum.players.map(oturan).filter((uid) => uid && !ayarDinlenen.has(uid)).forEach((uid) => {
      ayarDinlenen.add(uid);
      temizlik.push(onSnapshot(doc(db, "users", uid), (u) => {
        durum.onayIste[uid] = u.data()?.onayIste !== false;
      }, () => {}));
    });
    ciz();
  }));
  temizlik.push(onSnapshot(query(collection(db, "tables", tid, "hands"), orderBy("no")), (s) => {
    const onceki = new Map(durum.hamEller.map((h) => [h.id, h.durum]));
    durum.hamEller = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    durum.hands = durum.hamEller.map((h) => ({ h, sk: etkinSkor(h) })).filter((x) => x.sk).map((x) => ({ ...x.h, scores: x.sk }));
    // yöneticiye ret bildirimi
    if (kullanici && durum.table?.adminUid === kullanici.uid && onceki.size) {
      durum.hamEller.filter((h) => h.durum === "red" && onceki.get(h.id) === "bekliyor").forEach((h) => {
        const kim = durum.players.find((p) => p.id === h.reddeden)?.name?.split(" ")[0] || "Bir oyuncu";
        bildirim(`${kim} ${h.islem === "ekle" ? "yeni eli" : h.islem === "sil" ? "silmeyi" : "değişikliği"} reddetti.`);
      });
    }
    ciz();
  }));
  // izleyen oyuncu, yönetici kayboldu mu diye ara ara baksın
  const iv = setInterval(() => { if (durum.table?.status === "active" && kullanici?.uid !== durum.table.adminUid) ciz(); }, 15_000);
  temizlik.push(() => clearInterval(iv));
}

// Yönetici ekranı açıkken "buradayım" sinyali; 2 dakika gelmezse oyuncular devralabilir.
let nabizTid = null;
function nabizAyarla(tid, durum) {
  const t = durum.table;
  const yonetici = kullanici && t.adminUid === kullanici.uid && t.status !== "finished";
  if (yonetici && nabizTid !== tid) {
    nabizTid = tid;
    const at = () => {
      const g = durum.table;
      if (!g || g.status === "finished" || g.adminUid !== kullanici?.uid) return;
      updateDoc(doc(db, "tables", tid), { adminSeenAt: serverTimestamp() }).catch(() => {});
    };
    at();
    const iv = setInterval(at, YONETICI_NABZI_MS);
    temizlik.push(() => { clearInterval(iv); nabizTid = null; });
  }
}

function oyuncuListesi(durum, duzenlenebilir) {
  const t = durum.table;
  const sirali = [...durum.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  if (!sirali.length) return `<p class="kucuk">Henüz kimse katılmadı.</p>`;
  return `<ul class="oyuncular">${sirali.map((p, i) => `
    <li>
      ${avatar(p.photo, p.name)}
      <span class="ad">${esc(p.name)}${p.guest ? ' <em class="etiket">misafir</em>' : ""}${oturan(p) === t.adminUid ? ' <em class="etiket">yönetici</em>' : ""}</span>
      ${t.settings?.esli ? `<button class="takim t${p.team || 0}" ${duzenlenebilir ? `data-takim="${p.id}"` : "disabled"}>${p.team ? "Takım " + p.team : "Takım ?"}</button>` : ""}
      ${duzenlenebilir ? `<span class="sira"><button data-yukari="${i}" ${i === 0 ? "disabled" : ""}>▲</button><button data-asagi="${i}" ${i === sirali.length - 1 ? "disabled" : ""}>▼</button></span>` : ""}
    </li>`).join("")}</ul>`;
}

// 3. QR bekleme odası (yönetici)
function lobiYonetici(tid, durum) {
  const t = durum.table;
  const ilk = !document.getElementById("qr");
  if (ilk) {
    ekran(`
      <div class="sayfa-baslik"><span class="logo">${esc(t.gameName)}</span></div>
      <section class="kart orta">
        <div id="qr" class="qr"><div class="yukleniyor">QR hazırlanıyor…</div></div>
        <p class="kucuk">Oyuncular bu QR'ı telefonlarının kamerasıyla okutsun. QR her 30 saniyede yenilenir, ekran görüntüsü kısa sürede geçersiz olur.</p>
      </section>
      <section class="kart">
        <h2>Masadakiler</h2>
        <div id="oyuncular"></div>
        <form id="misafir" class="satir">
          <input name="ad" placeholder="Telefonu olmayan oyuncu adı" maxlength="30">
          <button class="btn" type="submit">Ekle</button>
        </form>
        <p class="kucuk">Misafir eklenen maç istatistiklere sayılmaz.${tavlaMi(t) ? " Tavlada listedeki ilk iki kişi oynar." : ""}</p>
      </section>
      <button class="btn ana buyuk" data-baslat>Başlat</button>
      <button class="btn ince tehlike" data-iptal>Tabelayı kapat</button>`);
    qrDongusu(tid, durum);
    document.getElementById("misafir").onsubmit = async (e) => {
      e.preventDefault();
      const ad = new FormData(e.target).get("ad").trim();
      if (!ad) return;
      e.target.reset();
      try {
        await setDoc(doc(db, "tables", tid, "players", "g_" + rastgele(10)), {
          name: ad, photo: "", seat: Date.now(), team: 0, guest: true, joinedAt: serverTimestamp(),
        });
      } catch (err) { bildirim(hataYaz(err)); }
    };
    $app.querySelector("[data-baslat]").onclick = () => baslat(tid, durum);
    $app.querySelector("[data-iptal]").onclick = () => {
      if (!confirm("Tabela kapatılsın mı? Oyun kaydedilmez.")) return;
      updateDoc(doc(db, "tables", tid), { status: "finished", iptal: true, finishedAt: serverTimestamp() })
        .then(() => git("#/")).catch((e) => bildirim(hataYaz(e)));
    };
  }
  const $o = document.getElementById("oyuncular");
  $o.innerHTML = oyuncuListesi(durum, true);
  const sirali = [...durum.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  const yerDegistir = async (i, j) => {
    const yeni = [...sirali];
    [yeni[i], yeni[j]] = [yeni[j], yeni[i]];
    const batch = writeBatch(db);
    yeni.forEach((p, k) => { if (p.seat !== k) batch.update(doc(db, "tables", tid, "players", p.id), { seat: k }); });
    await batch.commit().catch((e) => bildirim(hataYaz(e)));
  };
  $o.querySelectorAll("[data-yukari]").forEach((b) => b.onclick = () => yerDegistir(+b.dataset.yukari, +b.dataset.yukari - 1));
  $o.querySelectorAll("[data-asagi]").forEach((b) => b.onclick = () => yerDegistir(+b.dataset.asagi, +b.dataset.asagi + 1));
  $o.querySelectorAll("[data-takim]").forEach((b) => b.onclick = () => {
    const p = durum.players.find((x) => x.id === b.dataset.takim);
    updateDoc(doc(db, "tables", tid, "players", p.id), { team: p.team === 1 ? 2 : 1 }).catch((e) => bildirim(hataYaz(e)));
  });
}

function qrDongusu(tid, durum) {
  let onceki = null;
  let dur = false;
  let fark = 0;
  const yenile = async () => {
    // Oyun başlayınca ya da yöneticilik devredilince QR yenilemesi durur
    if (durum.table?.status !== "lobby" || durum.table?.adminUid !== kullanici?.uid) { dur = true; clearInterval(iv); return; }
    const key = rastgele(12);
    try {
      await setDoc(doc(db, "tables", tid, "private", "join"), {
        key, prevKey: onceki, expiresAt: Timestamp.fromMillis(Date.now() + fark + QR_GECERLILIK_MS),
      });
    } catch (e) { bildirim(hataYaz(e)); return; }
    if (dur) return;
    onceki = key;
    const url = `${location.origin}${location.pathname}#/k/${tid}/${key}`;
    const qr = window.qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const $qr = document.getElementById("qr");
    if ($qr) $qr.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 16, scalable: true, alt: "Masaya katılma QR kodu" });
  };
  let iv = null;
  temizlik.push(() => { dur = true; clearInterval(iv); });
  // önce telefon saati ile sunucu saati arasındaki farkı öğren, sonra ilk QR'ı yaz
  sunucuFarki().then((f) => {
    if (dur) return;
    fark = f;
    if (Math.abs(f) >= 30_000) bildirim(`Telefonunun saati ${farkYaz(f)} ${f > 0 ? "geri" : "ileri"} görünüyor. Tabela bunu hesaba katıyor, QR yine çalışır.`);
    iv = setInterval(yenile, QR_YENILEME_MS);
    yenile();
  });
}

async function baslat(tid, durum) {
  const t = durum.table;
  const sirali = [...durum.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  if (sirali.length < 2) return bildirim("Başlatmak için en az 2 oyuncu gerekiyor.");
  const batch = writeBatch(db);
  if (t.settings?.esli) {
    // takımı seçilmemiş oyuncuları sıraya göre dönüşümlü dağıt
    let sayac = 0;
    sirali.forEach((p) => {
      if (p.team !== 1 && p.team !== 2) {
        batch.update(doc(db, "tables", tid, "players", p.id), { team: (sayac % 2) + 1 });
        p.team = (sayac % 2) + 1;
      }
      sayac++;
    });
    if (!sirali.some((p) => p.team === 1) || !sirali.some((p) => p.team === 2)) return bildirim("Her takımda en az bir oyuncu olmalı.");
  }
  batch.update(doc(db, "tables", tid), { status: "active", startedAt: serverTimestamp() });
  await batch.commit().catch((e) => bildirim(hataYaz(e)));
}

// Bekleme odası (oyuncu)
function lobiOyuncu(tid, durum) {
  const t = durum.table;
  ekran(`
    <div class="sayfa-baslik"><span class="logo">${esc(t.gameName)}</span></div>
    <section class="kart orta">
      <p>${esc(t.adminName || "Yönetici")} oyunu başlatınca tabela burada açılacak.</p>
      <div class="bekle"></div>
    </section>
    <section class="kart"><h2>Masadakiler</h2>${oyuncuListesi(durum, false)}</section>`);
}

// 5 ve 7. Canlı tabela (yönetici yazar, diğerleri izler)
function canliTabela(tid, durum, yonetici) {
  const t = durum.table;
  const units = birimler(t, durum.players);
  const totals = toplamlar(t, units, durum.hands);
  const sira = siralama(t, units, totals);
  const lider = sira[0]?.id;
  const uyari = bitisUyarisi(t, units, durum.hands, totals);
  const benOyuncuyum = kullanici && durum.players.some((p) => oturan(p) === kullanici.uid);
  const yoneticiKayip = !yonetici && benOyuncuyum && Date.now() - ms(t.adminSeenAt) > DEVRALMA_MS && ms(t.adminSeenAt) > 0;

  ekran(`
    <div class="sayfa-baslik">
      <span class="logo">${esc(t.gameName)}</span>
      ${yonetici ? `<button class="menu" data-menu aria-label="Menü">⋮</button>` : `<span class="canli">● canlı</span>`}
    </div>
    ${onayAlani(durum, units, yonetici)}
    ${yoneticiKayip ? `<section class="kart uyari">Yönetici 2 dakikadır görünmüyor. <button class="btn" data-devral>Yöneticiliği al</button></section>` : ""}
    <section class="tabela-kap">
      <table class="tabela">
        <thead><tr><th>El</th>${units.map((u) => `<th class="${u.id === lider ? "lider" : ""}">${esc(u.ad.split(" ")[0])}</th>`).join("")}</tr></thead>
        <tbody>
          ${durum.hands.map((h, i) => `<tr ${yonetici ? `data-el="${h.id}"` : ""}><td>${i + 1}</td>${units.map((u) => {
            const v = Number(h.scores?.[u.id]) || 0;
            return `<td class="${v < 0 ? "eksi" : ""}">${v}</td>`;
          }).join("")}</tr>`).join("") || `<tr><td colspan="${units.length + 1}" class="kucuk">Henüz el girilmedi.</td></tr>`}
        </tbody>
        <tfoot><tr><th>Top.</th>${units.map((u) => `<th class="${u.id === lider ? "lider" : ""}">${totals[u.id]}</th>`).join("")}</tr></tfoot>
      </table>
    </section>
    ${uyari ? `<section class="kart uyari">${esc(uyari)}${yonetici ? ` Oyun bitti mi? <button class="btn" data-bitir2>Oyunu bitir</button>` : ""}</section>` : ""}
    ${yonetici ? `
      <div class="alt-cubuk">
        <button class="btn" data-geri ${durum.hands.length ? "" : "disabled"}>Son eli geri al</button>
        <button class="btn ana" data-el-ekle>+ El ekle</button>
      </div>
      <p class="kucuk orta">Eski bir eli düzeltmek için satırına dokun.</p>` : `${benOyuncuyum ? `<button class="btn ince" data-yer-devret>Yerimi devret</button>` : ""}<div class="banner-yeri" data-reklam="canli"></div>`}
    ${devirNotu(units)}`);

  onayBagla(tid, durum);
  $app.querySelector("[data-yer-devret]")?.addEventListener("click", () => yerDevretSec(tid, durum));
  if (!yonetici) {
    $app.querySelector("[data-devral]")?.addEventListener("click", () => {
      updateDoc(doc(db, "tables", tid), { adminUid: kullanici.uid, adminName: kullanici.displayName || "Oyuncu", adminSeenAt: serverTimestamp() })
        .then(() => bildirim("Yönetici artık sensin.")).catch((e) => bildirim(hataYaz(e)));
    });
    return;
  }
  $app.querySelector("[data-el-ekle]").onclick = () => elGirisi(tid, durum, units, null);
  $app.querySelectorAll("[data-el]").forEach((r) => r.onclick = () => elGirisi(tid, durum, units, durum.hands.find((h) => h.id === r.dataset.el)));
  $app.querySelector("[data-geri]").onclick = () => {
    const son = durum.hands[durum.hands.length - 1];
    if (son && confirm(`${durum.hands.length}. el silinsin mi?`)) elSil(tid, durum, son).catch((e) => bildirim(hataYaz(e)));
  };
  $app.querySelector("[data-bitir2]")?.addEventListener("click", () => oyunuBitir(tid, durum));
  $app.querySelector("[data-menu]").onclick = () => modalAc(`
      <button class="btn" data-devret>Yöneticiyi değiştir</button>
      <button class="btn" data-yer>Yer devret</button>
      <button class="btn ana" data-bitir>Oyunu bitir</button>
      <button class="btn ince" data-kapat>Kapat</button>`, (m) => {
    m.querySelector("[data-yer]").onclick = () => yerDevretSec(tid, durum);
    m.querySelector("[data-bitir]").onclick = () => { modalKapat(); oyunuBitir(tid, durum); };
    m.querySelector("[data-devret]").onclick = () => yoneticiDevret(tid, durum);
    m.querySelector("[data-kapat]").onclick = modalKapat;
  });
}

// Tavla: tek ekran. Ortada tahta, başında ve sonunda birer oyuncu kutusu, yanlarında artı eksi.
// Her artı bir el kazanıldı demek (mars için iki kez basılır), eksi o oyuncunun son elini geri alır.
function tavlaTahtasi() {
  return `<img class="tavla-tahta" src="img/tavla.webp?v=22r" alt="Tavla tahtası" width="720" height="764" decoding="async">`;
}

function tavlaEkrani(tid, durum, yonetici) {
  const t = durum.table;
  const units = birimler(t, durum.players);
  if (units.length < 2) return canliTabela(tid, durum, yonetici);
  const totals = toplamlar(t, units, durum.hands);
  const benOyuncuyum = kullanici && durum.players.some((p) => oturan(p) === kullanici.uid);
  const yoneticiKayip = !yonetici && benOyuncuyum && Date.now() - ms(t.adminSeenAt) > DEVRALMA_MS && ms(t.adminSeenAt) > 0;
  const [ust, alt] = units;
  const lider = totals[ust.id] === totals[alt.id] ? null : (totals[ust.id] > totals[alt.id] ? ust.id : alt.id);

  const kutu = (u) => `
    <div class="tavla-kutu ${u.id === lider ? "lider" : ""}">
      ${yonetici ? `<button class="tavla-btn" data-eksi="${esc(u.id)}" aria-label="${esc(u.ad)} için bir el geri al" ${totals[u.id] > 0 ? "" : "disabled"}>−</button>` : ""}
      <div class="tavla-oyuncu">
        ${avatar(u.uyeler[0]?.photo, u.ad)}
        <span class="ad">${esc(u.ad.split(" ")[0])}</span>
        <strong class="sayi">${totals[u.id]}</strong>
      </div>
      ${yonetici ? `<button class="tavla-btn arti" data-arti="${esc(u.id)}" aria-label="${esc(u.ad)} bir el aldı">+</button>` : ""}
    </div>`;

  ekran(`
    <div class="sayfa-baslik">
      <span class="logo">Tavla</span>
      ${yonetici ? `<button class="menu" data-menu aria-label="Menü">⋮</button>` : `<span class="canli">● canlı</span>`}
    </div>
    ${onayAlani(durum, units, yonetici)}
    ${yoneticiKayip ? `<section class="kart uyari">Yönetici 2 dakikadır görünmüyor. <button class="btn" data-devral>Yöneticiliği al</button></section>` : ""}
    <section class="tavla">
      ${kutu(ust)}
      ${tavlaTahtasi()}
      ${kutu(alt)}
    </section>
    ${yonetici ? `<p class="kucuk orta">Eli alanın artısına bas. Mars için iki kez bas.</p>
      <button class="btn ana buyuk" data-bitir>Oyunu bitir</button>` : `${benOyuncuyum ? `<button class="btn ince" data-yer-devret>Yerimi devret</button>` : ""}<div class="banner-yeri" data-reklam="canli"></div>`}
    ${devirNotu(units)}`);

  onayBagla(tid, durum);
  $app.querySelector("[data-yer-devret]")?.addEventListener("click", () => yerDevretSec(tid, durum));
  if (!yonetici) {
    $app.querySelector("[data-devral]")?.addEventListener("click", () => {
      updateDoc(doc(db, "tables", tid), { adminUid: kullanici.uid, adminName: kullanici.displayName || "Oyuncu", adminSeenAt: serverTimestamp() })
        .then(() => bildirim("Yönetici artık sensin.")).catch((e) => bildirim(hataYaz(e)));
    });
    return;
  }
  $app.querySelectorAll("[data-arti]").forEach((b) => b.onclick = () => {
    const scores = {};
    units.forEach((u) => { scores[u.id] = u.id === b.dataset.arti ? 1 : 0; });
    elEkle(tid, durum, scores).catch((e) => bildirim(hataYaz(e)));
  });
  $app.querySelectorAll("[data-eksi]").forEach((b) => b.onclick = () => {
    const son = [...durum.hands].reverse().find((h) => Number(h.scores?.[b.dataset.eksi]) > 0 && !(h.durum === "bekliyor" && h.islem === "sil"));
    if (son) elSil(tid, durum, son).catch((e) => bildirim(hataYaz(e)));
  });
  $app.querySelector("[data-bitir]").onclick = () => oyunuBitir(tid, durum);
  $app.querySelector("[data-menu]").onclick = () => modalAc(`
      <button class="btn" data-devret>Yöneticiyi değiştir</button>
      <button class="btn" data-yer>Yer devret</button>
      <button class="btn ince" data-kapat>Kapat</button>`, (m) => {
    m.querySelector("[data-yer]").onclick = () => yerDevretSec(tid, durum);
    m.querySelector("[data-devret]").onclick = () => yoneticiDevret(tid, durum);
    m.querySelector("[data-kapat]").onclick = modalKapat;
  });
}

// ---------- puan onayı ----------
// Onay verecekler: masada oynayan, Google ile girmiş, yönetici olmayan ve ayarı açık oyuncular.
function onaycilar(durum) {
  const t = durum.table;
  return birimler(t, durum.players).flatMap((u) => u.uyeler)
    .filter((p) => !p.guest && oturan(p) !== t.adminUid && (t.playerUids || []).includes(oturan(p)) && durum.onayIste[oturan(p)] !== false)
    .map(oturan);
}

function elEkle(tid, durum, scores) {
  const no = durum.hamEller.reduce((m, h) => Math.max(m, h.no || 0), 0) + 1;
  const onay = onaycilar(durum);
  const veri = { no, scores, by: kullanici.uid, at: serverTimestamp() };
  if (onay.length) Object.assign(veri, { islem: "ekle", durum: "bekliyor", onaylayacaklar: onay, reddeden: null });
  return addDoc(collection(db, "tables", tid, "hands"), veri);
}

function elDegistir(tid, durum, el, scores) {
  const onay = onaycilar(durum);
  const ref = doc(db, "tables", tid, "hands", el.id);
  if (!onay.length) return updateDoc(ref, { scores, by: kullanici.uid, duzeltildi: serverTimestamp(), durum: "onay", islem: "degistir", onaylayacaklar: [] });
  // el, o an geçerli sayılarla gelir; reddedilirse bu sayılar kalır
  return updateDoc(ref, { eskiScores: el.scores, scores, by: kullanici.uid, duzeltildi: serverTimestamp(), islem: "degistir", durum: "bekliyor", onaylayacaklar: onay, reddeden: null });
}

function elSil(tid, durum, el) {
  const ham = durum.hamEller.find((h) => h.id === el.id) || el;
  const ref = doc(db, "tables", tid, "hands", el.id);
  const onay = onaycilar(durum);
  if (!onay.length || (ham.islem === "ekle" && ham.durum !== "onay")) return deleteDoc(ref);
  return updateDoc(ref, { scores: el.scores, islem: "sil", durum: "bekliyor", onaylayacaklar: onay, reddeden: null });
}

function onayMetni(h, units, sira) {
  const yaz = (sk) => units.map((u) => `${esc(u.ad.split(" ")[0])} ${Number(sk?.[u.id]) || 0}`).join(", ");
  if (h.islem === "ekle") return `Yeni el: ${yaz(h.scores)}`;
  if (h.islem === "sil") return `${sira}. eli silmek istiyor (${yaz(h.scores)})`;
  return `${sira}. eli değiştirdi: ${yaz(h.eskiScores)} → ${yaz(h.scores)}`;
}

function onayAlani(durum, units, yonetici) {
  const bekleyen = durum.hamEller.filter((h) => h.durum === "bekliyor");
  if (!bekleyen.length) return "";
  const sira = (h) => durum.hamEller.indexOf(h) + 1;
  const benden = kullanici && bekleyen.find((h) => (h.onaylayacaklar || []).includes(kullanici.uid));
  if (benden) {
    return `<section class="kart onay-kart">
      <p><strong>${esc((durum.table.adminName || "Yönetici").split(" ")[0])}</strong> puanı değiştirdi. ${onayMetni(benden, units, sira(benden))}</p>
      <div class="satir">
        <button class="btn" data-red="${benden.id}">Reddet</button>
        <button class="btn ana" data-kabul="${benden.id}">Kabul et</button>
      </div>
    </section>`;
  }
  const kimler = [...new Set(bekleyen.flatMap((h) => h.onaylayacaklar || []))]
    .map((id) => durum.players.find((p) => p.id === id)?.name?.split(" ")[0]).filter(Boolean).join(", ");
  return `<p class="kucuk orta onay-not">${bekleyen.length} değişiklik onay bekliyor${kimler ? ` (${esc(kimler)})` : ""}. Onaylanana kadar puana sayılmaz.</p>`;
}

function onayBagla(tid, durum) {
  const ver = async (id, kabul) => {
    const h = durum.hamEller.find((x) => x.id === id);
    if (!h) return;
    const kalan = (h.onaylayacaklar || []).filter((u) => u !== kullanici.uid);
    const veri = { onaylayacaklar: kalan };
    if (!kabul) Object.assign(veri, { durum: "red", reddeden: kullanici.uid });
    else veri.durum = kalan.length ? "bekliyor" : (h.islem === "sil" ? "silindi" : "onay");
    try { await updateDoc(doc(db, "tables", tid, "hands", id), veri); } catch (e) { bildirim(hataYaz(e)); }
  };
  $app.querySelector("[data-kabul]")?.addEventListener("click", (e) => ver(e.currentTarget.dataset.kabul, true));
  $app.querySelector("[data-red]")?.addEventListener("click", (e) => ver(e.currentTarget.dataset.red, false));
}

function ayarlarAc() {
  modalAc(`<h2>Ayarlar</h2>
    <label class="ayar-satir"><input type="checkbox" id="ayar-onay" checked disabled>
      <span>Yönetici puanı değiştirince onayımı iste<em class="kucuk">Açıkken yöneticinin yazdığı, değiştirdiği ya da sildiği el sen kabul edene kadar puana sayılmaz.</em></span></label>
    <button class="btn ince" data-kapat>Kapat</button>`, async (m) => {
    m.querySelector("[data-kapat]").onclick = modalKapat;
    const $c = m.querySelector("#ayar-onay");
    try {
      const u = await getDoc(doc(db, "users", kullanici.uid));
      $c.checked = u.data()?.onayIste !== false;
      $c.disabled = false;
    } catch (e) { bildirim(hataYaz(e)); }
    $c.onchange = () => setDoc(doc(db, "users", kullanici.uid), { onayIste: $c.checked }, { merge: true })
      .then(() => bildirim($c.checked ? "Puan onayı açık." : "Puan onayı kapalı."))
      .catch((e) => { bildirim(hataYaz(e)); $c.checked = !$c.checked; });
  });
}

// 6. El girişi
// El girişi: bütün oyunlar için ortak. Masanın ayarına göre
//  - sayılar kendiliğinden artı ya da eksi yazılır (satırdaki işaret düğmesiyle çevrilir),
//  - hazır düğmeler sayı yazar, katlar ya da elin toplamını belirler (boş kalan son kişi kendi dolar),
//  - "dusurur" oyunda bitene dokununca diğerlerine seçili sayı yazılır,
//  - "alir" oyunda bitene dokununca diğerlerine yazılanların toplamı ona gider.
function elGirisi(tid, durum, units, el) {
  const s = durum.table.settings || {};
  const yazim = s.yazim || "herkes";
  const eksi = s.isaret === "eksi";
  const dugmeler = hizliCoz(s.hizli);
  const sayiDugmeleri = dugmeler.filter((d) => d.tur === "sayi");
  const ilkDeger = (v) => (v == null || v === "" ? "" : eksi && Number(v) > 0 ? "+" + v : String(v));
  const varsayilanIsaret = eksi ? "−" : "+";

  const ust = yazim === "dusurur" ? `
      <p class="kucuk">Önce ne olduğunu seç, sonra kimin yaptığına dokun. Diğer herkese yazılır.</p>
      <div class="hizli" data-grup="tur">${(sayiDugmeleri.length ? sayiDugmeleri : [{ ad: "Bitti", deger: 1 }]).map((d, i) =>
        `<button type="button" class="cip ${i === 0 ? "secili" : ""}" data-tur="${i}">${esc(d.ad)} ${eksi ? "−" : "+"}${Math.abs(d.deger)}</button>`).join("")}</div>
      <div class="hizli kisiler">${units.map((u) => `<button type="button" class="cip kisi" data-bitti="${esc(u.id)}">${esc(u.ad.split(" ")[0])}</button>`).join("")}</div>`
    : yazim === "alir" ? `
      <p class="kucuk">Bitene dokun, diğerlerinin elinde kalanı yaz. Toplam bitene yazılır.</p>
      <div class="hizli kisiler">${units.map((u) => `<button type="button" class="cip kisi" data-bitti="${esc(u.id)}">${esc(u.ad.split(" ")[0])}</button>`).join("")}</div>`
    : dugmeler.length ? `
      <div class="hizli">${dugmeler.map((d, i) => `<button type="button" class="cip ${d.tur === "toplam" ? "toplam" : ""}" data-hizli="${i}">${esc(d.ad)}${d.tur === "sayi" && d.ad !== String(d.deger) ? ` ${d.deger}` : d.tur === "toplam" ? ` ${d.deger}` : ""}</button>`).join("")}</div>
      <p class="kucuk" data-toplam-yazi hidden></p>` : "";

  modalAc(`
    <h2>${el ? `${durum.hands.indexOf(el) + 1}. eli düzelt` : `${durum.hands.length + 1}. el`}</h2>
    <form id="el-form" class="el-form">
      ${el ? "" : ust}
      ${units.map((u) => `
        <label class="el-satir" data-satir="${esc(u.id)}">
          <span>${esc(u.ad)}</span>
          <input name="${esc(u.id)}" type="text" inputmode="none" readonly autocomplete="off" placeholder="${varsayilanIsaret === "−" ? "−0" : "0"}" value="${el ? ilkDeger(el.scores?.[u.id]) : ""}">
        </label>`).join("")}
      <p class="kucuk">Boş bırakılan 0 sayılır.${eksi ? " Yazılan sayı düşülür, artı yazmak için + tuşuna bas." : " Eksi yazmak için − tuşuna bas."}</p>
      <div class="satir">
        ${el ? `<button type="button" class="btn tehlike" data-sil>Eli sil</button>` : `<button type="button" class="btn ince" data-vazgec>Vazgeç</button>`}
        <button type="submit" class="btn ana">Kaydet</button>
      </div>
      <div class="tus-takimi" data-tus-takimi aria-hidden="true">
        <div class="tus-ust">
          <label class="tus-ekran"><small data-tus-kim></small><input data-tus-deger type="text" inputmode="none" readonly placeholder="0"></label>
          <button type="button" class="tus islem" data-tus="⌫" aria-label="Sil">⌫</button>
          <button type="button" class="tus ok" data-tus-ok>OK</button>
        </div>
        <div class="tus-izgara" role="group" aria-label="Sayı tuşları">
          ${["1", "2", "3", "4", "5", "6", "7", "8", "9", "−", "0", "+"].map((t) => `<button type="button" class="tus ${/\d/.test(t) ? "" : "islem"}" data-tus="${t}">${t}</button>`).join("")}
        </div>
      </div>
    </form>`, (m) => {
    const $f = m.querySelector("#el-form");
    const girdi = (id) => $f.elements[id];
    const isaretler = {}; units.forEach((u) => { isaretler[u.id] = eksi ? -1 : 1; });
    let sonOdak = units[0] && girdi(units[0].id);
    let elToplami = null, biten = null, turIdx = 0;

    // Satırdaki sayıyı oku: başında + ya da - varsa o, yoksa satırın işareti
    const oku = (u) => {
      const ham = String(girdi(u.id).value).trim().replace(",", ".");
      if (ham === "" || ham === "-" || ham === "+") return { bos: true, n: 0 };
      const n = Number(ham);
      if (!Number.isFinite(n)) return { hata: true };
      return { n: /^[+-]/.test(ham) ? n : n * isaretler[u.id] };
    };
    const isaretGoster = () => sonKisi();

    // Elin toplamı belliyse boş kalan tek kişinin sayısını göster
    const sonKisi = () => {
      units.forEach((u) => { girdi(u.id).placeholder = isaretler[u.id] < 0 ? "−0" : "0"; });
      if (elToplami == null) return;
      const boslar = units.filter((u) => oku(u).bos);
      if (boslar.length !== 1) return;
      const dolu = units.filter((u) => !oku(u).bos).reduce((t, u) => t + (oku(u).n || 0), 0);
      girdi(boslar[0].id).placeholder = String(elToplami - dolu).replace("-", "−");
    };
    // "alir": bitenin satırı diğerlerinin toplamını gösterir
    const bitenGuncelle = () => {
      m.querySelectorAll("[data-bitti]").forEach((b) => b.classList.toggle("secili", b.dataset.bitti === biten));
      units.forEach((u) => { girdi(u.id).disabled = yazim === "alir" && u.id === biten; });
      if (tamponGirdi?.disabled) tusKapat();
      if (yazim === "alir" && biten) {
        const t = units.filter((u) => u.id !== biten).reduce((a, u) => a + Math.abs(oku(u).n || 0), 0);
        girdi(biten).value = "+" + t;
      }
    };

    // Telefonun klavyesi açılmaz: oyuncunun satırına dokununca alttan Tabela'nın tuş takımı çıkar.
    // Yazılan sayı tuşların üstündeki kutuda görünür, OK'ye basınca dokunulan oyuncuya yazılır.
    const $tt = m.querySelector("[data-tus-takimi]");
    const $deger = m.querySelector("[data-tus-deger]");
    const $kim = m.querySelector("[data-tus-kim]");
    let tamponGirdi = null;
    // Bu elden önceki, sayılan son eldeki puan (yoksa null)
    const oncekiPuan = (id) => {
      const sira = el ? durum.hands.indexOf(el) : durum.hands.length;
      for (let i = sira - 1; i >= 0; i--) {
        const sk = durum.hands[i].scores;
        if (sk && sk[id] != null) return Number(sk[id]);
      }
      return null;
    };
    const aktifYap = (inp) => {
      if (!inp) return;
      sonOdak = inp;
      units.forEach((u) => girdi(u.id).closest(".el-satir").classList.toggle("aktif", girdi(u.id) === inp));
    };
    const tusAc = (inp) => {
      if (!inp || inp.disabled) return;
      aktifYap(inp);
      tamponGirdi = inp;
      const u = units.find((x) => girdi(x.id) === inp);
      $kim.textContent = u ? u.ad : "";
      $deger.value = inp.value;
      // ipucu olarak oyuncunun bir önceki eldeki puanı
      const onceki = u ? oncekiPuan(u.id) : null;
      $deger.placeholder = onceki == null ? "0" : String(onceki).replace("-", "−");
      $tt.classList.add("acik");
      $tt.setAttribute("aria-hidden", "false");
      inp.closest(".el-satir").scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    };
    const tusKapat = () => {
      tamponGirdi = null;
      $tt.classList.remove("acik");
      $tt.setAttribute("aria-hidden", "true");
      units.forEach((u) => girdi(u.id).closest(".el-satir").classList.remove("aktif"));
    };
    units.forEach((u) => {
      const inp = girdi(u.id);
      inp.closest(".el-satir").addEventListener("click", (e) => { e.preventDefault(); tusAc(inp); });
      inp.addEventListener("input", () => { sonKisi(); if (yazim === "alir") bitenGuncelle(); });
    });
    sonOdak = units[0] && girdi(units[0].id);

    m.querySelectorAll("[data-tus]").forEach((b) => b.onclick = () => {
      if (!tamponGirdi) return;
      const t = b.dataset.tus;
      let v = $deger.value;
      const isaret = /^[+-]/.test(v) ? v[0] : "";
      const rakam = v.replace(/^[+-]/, "");
      if (t === "⌫") v = v.slice(0, -1);
      else if (t === "−") v = "-" + rakam;
      else if (t === "+") v = "+" + rakam;
      else if (rakam.length < 6) v = isaret + (rakam === "0" ? "" : rakam) + t;
      $deger.value = v;
    });
    m.querySelector("[data-tus-ok]").onclick = () => {
      if (!tamponGirdi) return;
      tamponGirdi.value = $deger.value;
      tamponGirdi.dispatchEvent(new Event("input"));
      tusKapat();
    };

    // Hazır düğmeler ("herkes")
    m.querySelectorAll("[data-hizli]").forEach((b) => b.onclick = () => {
      const d = dugmeler[Number(b.dataset.hizli)];
      if (d.tur === "toplam") {
        const ayni = elToplami === d.deger && b.classList.contains("secili");
        m.querySelectorAll(".cip.toplam").forEach((x) => x.classList.remove("secili"));
        elToplami = ayni ? null : d.deger;
        if (!ayni) b.classList.add("secili");
        // eksi toplamlı oyunda (King cezaları) yazılan sayılar kendiliğinden eksi olsun
        const yon = elToplami == null ? (eksi ? -1 : 1) : elToplami < 0 ? -1 : 1;
        units.forEach((u) => { isaretler[u.id] = yon; });
        isaretGoster();
        const $y = m.querySelector("[data-toplam-yazi]");
        $y.hidden = elToplami == null;
        $y.textContent = elToplami == null ? "" : `El toplamı ${elToplami}. Boş kalan son kişi kendi dolar.`;
        sonKisi();
        return;
      }
      if (!sonOdak) return;
      const u = units.find((x) => girdi(x.id) === sonOdak);
      if (d.tur === "carpan") {
        const r = oku(u);
        if (!r.bos && !r.hata) sonOdak.value = (r.n < 0 ? "-" : "+") + Math.abs(r.n * d.deger);
      } else {
        sonOdak.value = d.isaretli ? (d.deger < 0 ? String(d.deger) : "+" + d.deger) : String(Math.abs(d.deger));
      }
      sonKisi();
      if (tamponGirdi === sonOdak) $deger.value = sonOdak.value;
    });

    // "dusurur": ne olduğunu seç, kimin yaptığına dokun
    m.querySelectorAll("[data-tur]").forEach((b) => b.onclick = () => {
      turIdx = Number(b.dataset.tur);
      m.querySelectorAll("[data-tur]").forEach((x) => x.classList.toggle("secili", x === b));
    });
    m.querySelectorAll("[data-bitti]").forEach((b) => b.onclick = () => {
      const id = b.dataset.bitti;
      if (yazim === "alir") {
        biten = biten === id ? null : id;
        if (!biten) units.forEach((u) => { if (girdi(u.id).disabled) girdi(u.id).value = ""; });
        bitenGuncelle();
        return;
      }
      const d = sayiDugmeleri[turIdx] || { deger: 1 };
      const deger = Math.abs(d.deger) * (eksi ? -1 : 1);
      units.filter((u) => u.id !== id).forEach((u) => {
        const r = oku(u);
        const yeni = (r.bos || r.hata ? 0 : r.n) + deger;
        girdi(u.id).value = (yeni < 0 ? "-" : "+") + Math.abs(yeni);
      });
      b.classList.add("secili");
      setTimeout(() => b.classList.remove("secili"), 300);
    });

    m.querySelector("[data-vazgec]")?.addEventListener("click", modalKapat);
    m.querySelector("[data-sil]")?.addEventListener("click", () => {
      if (!confirm("Bu el silinsin mi?")) return;
      elSil(tid, durum, el).then(modalKapat).catch((e) => bildirim(hataYaz(e)));
    });
    $f.onsubmit = async (e) => {
      e.preventDefault();
      const scores = {};
      for (const u of units) {
        const r = oku(u);
        if (r.hata) return bildirim(`${u.ad} için geçerli bir sayı yaz.`);
        scores[u.id] = r.n;
      }
      if (elToplami != null) {
        const boslar = units.filter((u) => oku(u).bos);
        if (boslar.length === 1) scores[boslar[0].id] = elToplami - units.filter((u) => u.id !== boslar[0].id).reduce((t, u) => t + scores[u.id], 0);
      }
      if (yazim === "alir" && biten) {
        let t = 0;
        units.forEach((u) => { if (u.id !== biten) { t += Math.abs(scores[u.id]); scores[u.id] = 0; } });
        scores[biten] = t;
      }
      const btn = $f.querySelector("[type=submit]");
      btn.disabled = true;
      try {
        if (el) {
          await elDegistir(tid, durum, el, scores);
        } else {
          await elEkle(tid, durum, scores);
        }
        modalKapat();
      } catch (err) { bildirim(hataYaz(err)); btn.disabled = false; }
    };
  });
}

// 12. Yer devri: oyunun ortasında giden oyuncunun koltuğuna başkası oturur.
// Puan koltukta kalır; QR'ı okutan kişi o koltuğa geçer, sonraki eller ona yazılır.
function devirYazisi(p) {
  return (p.devirler || []).map((d) => `${d.ad} → ${p.name}${d.elden > 1 ? ` (${d.elden}. elden)` : ""}`).slice(-1);
}

function devirNotu(units) {
  const yazilar = units.flatMap((u) => u.uyeler.flatMap(devirYazisi));
  return yazilar.length ? `<p class="kucuk orta devir-not">${yazilar.map(esc).join(" · ")}</p>` : "";
}

// Yerini devredebilecek koltuklar: kendi koltuğum; yöneticiysem hepsi
function devredilebilir(durum) {
  const yonetici = kullanici?.uid === durum.table.adminUid;
  return birimler(durum.table, durum.players).flatMap((u) => u.uyeler)
    .filter((p) => yonetici || oturan(p) === kullanici?.uid);
}

function yerDevretSec(tid, durum) {
  const koltuklar = devredilebilir(durum);
  if (koltuklar.length === 1) return devirQR(tid, durum, koltuklar[0]);
  modalAc(`
    <h2>Kimin yeri devredilsin?</h2>
    ${koltuklar.map((p) => `<button class="btn" data-koltuk="${esc(p.id)}">${esc(p.name)}</button>`).join("")}
    <button class="btn ince" data-kapat>Vazgeç</button>`, (m) => {
    m.querySelector("[data-kapat]").onclick = modalKapat;
    m.querySelectorAll("[data-koltuk]").forEach((b) => b.onclick = () => devirQR(tid, durum, koltuklar.find((p) => p.id === b.dataset.koltuk)));
  });
}

async function devirQR(tid, durum, p) {
  const key = rastgele(16);
  const fark = await sunucuFarki();
  try {
    await setDoc(doc(db, "tables", tid, "devir", key), {
      koltuk: p.id, kimden: oturan(p), kimdenAd: p.name, olusturan: kullanici.uid,
      expiresAt: Timestamp.fromMillis(Date.now() + fark + DEVIR_GECERLILIK_MS),
    });
  } catch (e) { return bildirim(hataYaz(e)); }
  const url = `${location.origin}${location.pathname}#/d/${tid}/${key}`;
  const qr = window.qrcode(0, "M");
  qr.addData(url);
  qr.make();
  const ilkOturan = oturan(p) || p.name;
  modalAc(`
    <h2>${esc(p.name.split(" ")[0])} yerini devrediyor</h2>
    <div class="qr-kutu">${qr.createSvgTag({ cellSize: 8, margin: 16, scalable: true, alt: "Yer devri QR kodu" })}</div>
    <p class="kucuk orta">Yerine geçecek kişi bu QR'ı okutunca ${esc(p.name.split(" ")[0])}'in koltuğuna oturur. Puan aynen kalır, sonraki eller ona yazılır. QR 10 dakika geçerli.</p>
    <button class="btn ince" data-kapat>Vazgeç</button>`, (m) => {
    m.querySelector("[data-kapat]").onclick = () => { deleteDoc(doc(db, "tables", tid, "devir", key)).catch(() => {}); modalKapat(); };
  });
  // yeni kişi oturunca pencere kendiliğinden kapanır
  const bitir = onSnapshot(doc(db, "tables", tid, "players", p.id), (snap) => {
    const yeni = snap.data();
    if (yeni && (yeni.oturan || snap.id) !== ilkOturan && yeni.devirKey === key) {
      bitir();
      modalKapat();
      bildirim(`${yeni.name} masaya oturdu.`);
    }
  }, () => {});
  temizlik.push(bitir);
}

// QR'dan gelen: koltuğa otur
async function devralEkrani(tid, key) {
  ekran(`<div class="yukleniyor">Yer devri açılıyor…</div>`);
  const masayaGit = () => { history.replaceState(null, "", `#/m/${tid}`); yonlendir(); };
  if (!kullanici) {
    ekran(`
      <section class="kart orta">
        <span class="logo">TABELA</span>
        <h1>Masaya otur</h1>
        <p>Birinin yerine oyuna devam etmek için giriş yap.</p>
        ${girisButonu("Google ile giriş yap ve otur")}
      </section>`);
    girisBagla();
    return; // giriş olunca oturum dinleyicisi bu ekranı yeniden çizer
  }
  const hata = (metin) => ekran(`<section class="kart orta"><h1>Oturamadın</h1><p>${esc(metin)}</p><a class="btn" href="#/m/${tid}">Tabelaya bak</a></section>`);
  try {
    const [ts, ds, ps, hs] = await Promise.all([
      getDoc(doc(db, "tables", tid)),
      getDoc(doc(db, "tables", tid, "devir", key)),
      getDocs(collection(db, "tables", tid, "players")),
      getDocs(collection(db, "tables", tid, "hands")),
    ]);
    if (!ts.exists()) return hata("Bu masa bulunamadı.");
    const t = ts.data();
    if (t.status !== "active") return hata("Bu oyun artık sürmüyor.");
    if (!ds.exists() || ms(ds.data().expiresAt) < Date.now() + (await sunucuFarki())) return hata("Bu QR kullanılmış ya da süresi dolmuş. Yerini devreden kişiden yeni QR isteyebilirsin.");
    const d = ds.data();
    const oyuncular = ps.docs.map((x) => ({ id: x.id, ...x.data() }));
    if (oyuncular.some((p) => oturan(p) === kullanici.uid)) return masayaGit(); // zaten masada
    const koltuk = oyuncular.find((p) => p.id === d.koltuk);
    if (!koltuk) return hata("Bu koltuk masada yok.");
    const elden = hs.docs.filter((h) => etkinSkor(h.data())).length + 1;
    const ben = kullanici.displayName || "Oyuncu";
    const batch = writeBatch(db);
    batch.update(doc(db, "tables", tid, "players", d.koltuk), {
      name: ben, photo: kullanici.photoURL || "", oturan: kullanici.uid, guest: false, devirKey: key,
      devirler: arrayUnion({ ad: koltuk.name, uid: oturan(koltuk), elden }),
    });
    const masaVeri = { playerUids: arrayUnion(kullanici.uid), devirKoltuk: d.koltuk, devirKey: key };
    if (d.kimden) masaVeri.devredenUids = arrayUnion(d.kimden);
    if (d.kimden && t.adminUid === d.kimden) Object.assign(masaVeri, { adminUid: kullanici.uid, adminName: ben, adminSeenAt: serverTimestamp() });
    batch.update(doc(db, "tables", tid), masaVeri);
    batch.delete(doc(db, "tables", tid, "devir", key));
    await batch.commit();
    bildirim(`${koltuk.name.split(" ")[0]}'in yerine oturdun.`);
    masayaGit();
  } catch (e) {
    console.error(e);
    hata(e?.code === "permission-denied" ? "QR'ın süresi dolmuş olabilir. Yerini devreden kişiden yeni QR isteyebilirsin." : hataYaz(e));
  }
}

// 11. Yöneticiyi değiştir
function yoneticiDevret(tid, durum) {
  const adaylar = durum.players.filter((p) => oturan(p) && oturan(p) !== durum.table.adminUid);
  modalAc(`
    <h2>Yöneticiyi değiştir</h2>
    ${adaylar.length ? adaylar.map((p) => `<button class="btn" data-aday="${p.id}">${esc(p.name)}</button>`).join("") : `<p class="kucuk">Masada yöneticiliği alabilecek başka oyuncu yok.</p>`}
    <button class="btn ince" data-kapat>Vazgeç</button>`, (m) => {
    m.querySelector("[data-kapat]").onclick = modalKapat;
    m.querySelectorAll("[data-aday]").forEach((b) => b.onclick = async () => {
      const p = adaylar.find((x) => x.id === b.dataset.aday);
      try {
        await updateDoc(doc(db, "tables", tid), { adminUid: oturan(p), adminName: p.name, adminSeenAt: serverTimestamp() });
        modalKapat();
        bildirim(`Yönetici artık ${p.name}.`);
      } catch (e) { bildirim(hataYaz(e)); }
    });
  });
}

async function oyunuBitir(tid, durum) {
  const bekleyen = durum.hamEller.some((h) => h.durum === "bekliyor");
  if (!confirm(`Oyun bitirilsin mi? Bundan sonra el girilemez.${bekleyen ? " Onay bekleyen değişiklikler sayılmayacak." : ""}`)) return;
  const t = durum.table;
  const units = birimler(t, durum.players);
  const totals = toplamlar(t, units, durum.hands);
  const sira = siralama(t, units, totals);
  const enIyi = totals[sira[0].id];
  const galipler = sira.filter((u) => totals[u.id] === enIyi);
  // el süreleri: her el, bir önceki elden (ilk elde oyunun başından) yazılana kadar geçen zaman
  const bas = ms(t.startedAt) || ms(t.createdAt);
  let onceki = bas, hizliEl = null;
  const elSureleri = {};
  durum.hands.forEach((h) => {
    const z = ms(h.at);
    const d = z && onceki ? z - onceki : 0;
    if (z) onceki = z;
    if (!(d > 0)) return;
    const k = elKazanani(t, units, h);
    if (!k) return;
    const uids = k.uyeler.map(oturan).filter(Boolean);
    if (!hizliEl || d < hizliEl.ms) hizliEl = { ms: d, ad: k.ad, uids };
    const o = (elSureleri[k.id] ||= { ad: k.ad, uids, toplam: 0, adet: 0 });
    o.toplam += d; o.adet++;
  });
  try {
    await updateDoc(doc(db, "tables", tid), {
      hizliEl,
      elSureleri,
      status: "finished",
      finishedAt: serverTimestamp(),
      finalTotals: totals,
      // galibiyet koltukta oyunu bitirene sayılır
      winnerUids: galipler.flatMap((u) => u.uyeler.map(oturan).filter(Boolean)),
      sonuc: sira.map((u) => ({ id: u.id, ad: u.ad, puan: totals[u.id], uids: u.uyeler.map(oturan).filter(Boolean),
        devir: u.uyeler.flatMap((p) => devirYazisi(p)) })),
      elSayisi: durum.hands.length,
      dogrulanmis: !durum.players.some((p) => p.guest),
    });
  } catch (e) { bildirim(hataYaz(e)); }
}

// 8. Oyun sonu raporu
function rapor(tid, durum) {
  const t = durum.table;
  if (t.iptal) return ekran(`<section class="kart orta"><p>Bu tabela kapatıldı.</p><a class="btn" href="#/">Ana sayfa</a></section>`);
  const units = birimler(t, durum.players);
  const totals = toplamlar(t, units, durum.hands);
  const sira = siralama(t, units, totals);
  if (!sira.length) return;
  const galip = sira[0];
  const galipler = sira.filter((u) => totals[u.id] === totals[galip.id]);
  const yuksek = (t.settings?.kazanan || "yuksek") === "yuksek";
  const tavla = tavlaMi(t);

  // küçük ödüller: en iyi el ve en kötü el
  let enIyi = null, enKotu = null;
  durum.hands.forEach((h, i) => units.forEach((u) => {
    const v = Number(h.scores?.[u.id]) || 0;
    const iyi = yuksek ? v : -v;
    if (!enIyi || iyi > enIyi.d) enIyi = { d: iyi, v, u, i };
    if (!enKotu || iyi < enKotu.d) enKotu = { d: iyi, v, u, i };
  }));

  ekran(`
    <div class="sayfa-baslik"><span class="logo">${esc(t.gameName)}</span></div>
    <div class="sekmeler" role="tablist">
      <button class="aktif" data-sekme="0">Sonuç</button>
      <button data-sekme="1">Eller</button>
    </div>
    <div class="kaydir">
      <div class="panel">
        <section class="kart orta karsilasma">
          <p class="sonuc-baslik">${galipler.length > 1 ? "Berabere" : `${esc(galip.ad)} kazandı`}</p>
          <div class="vs${sira.length === 2 ? " iki" : ""}">
            ${sira.map((u, k) => `
              ${sira.length === 2 && k === 1 ? `<span class="vs-ara">vs</span>` : ""}
              <div class="vs-oyuncu${totals[u.id] === totals[galip.id] ? " kazanan" : ""}">
                <div class="vs-foto">${u.uyeler.map((p) => avatar(p.photo, p.name)).join("")}</div>
                <span class="vs-ad">${esc(u.ad)}</span>
                <b class="vs-skor">${totals[u.id]}</b>
              </div>`).join("")}
          </div>
          <p class="kucuk">${durum.hands.length} el · ${tarihYaz(t.finishedAt)}${t.dogrulanmis === false ? " · misafirli maç" : ""}</p>
          ${devirNotu(units)}
        </section>
        ${tavla || sira.length <= 2 ? "" : `<section class="kart">
          <ol class="siralama">${sira.map((u) => `<li><span>${esc(u.ad)}</span><strong>${totals[u.id]}</strong></li>`).join("")}</ol>
        </section>`}
        ${!tavla && durum.hands.length > 1 ? `<section class="kart"><h2>El el puan</h2>${grafik(t, units, durum.hands)}</section>` : ""}
        ${!tavla && enIyi && durum.hands.length ? `<section class="kart oduller">
          <div><span>En iyi el</span><strong>${esc(enIyi.u.ad)}</strong><em>${enIyi.i + 1}. el · ${enIyi.v}</em></div>
          <div><span>En çok batan</span><strong>${esc(enKotu.u.ad)}</strong><em>${enKotu.i + 1}. el · ${enKotu.v}</em></div>
        </section>` : ""}
      </div>
      <div class="panel">
        ${ellerPaneli(t, units, durum.hands, sira, totals)}
      </div>
    </div>
    <p class="kucuk orta kaydir-ipucu">Elleri görmek için kartı sola kaydır.</p>
    <button class="btn ana buyuk" data-gor>Paylaş</button>
    ${kurulumOlayi ? `<button class="btn ince" data-kur>Ana ekrana ekle</button>` : ""}
    <div class="banner-yeri" data-reklam="rapor"></div>`);
  $app.querySelector("[data-kur]")?.addEventListener("click", kurulumGoster);
  kaydirmaBagla($app);
  // Paylaş: dikey paylaşım resmi önizlenir, altında Paylaş düğmesi
  $app.querySelector("[data-gor]").onclick = async () => {
    modalAc(`<div class="onizleme"><div class="yukleniyor">Hazırlanıyor…</div></div>
      <button class="btn ana buyuk" data-paylas disabled>Paylaş</button>
      <button class="btn ince" data-kapat>Kapat</button>`, (m) => {
      m.querySelector("[data-kapat]").onclick = modalKapat;
    });
    let blob;
    try {
      blob = await resimUret({
        oyunAdi: t.gameName,
        tarih: tarihYaz(t.finishedAt),
        elSayisi: durum.hands.length,
        tavla,
        site: siteAdi(),
        sonuc: sira.map((u) => ({ ad: u.ad, puan: totals[u.id], foto: u.uyeler.length === 1 ? u.uyeler[0].photo : "" })),
      }, "hikaye");
    } catch (e) { bildirim(hataYaz(e)); return modalKapat(); }
    const $on = $modal.querySelector(".onizleme");
    if (!$on) return; // pencere kapatıldı
    const url = URL.createObjectURL(blob);
    $on.innerHTML = `<img src="${url}" alt="Oyun sonucu">`;
    const $p = $modal.querySelector("[data-paylas]");
    $p.disabled = false;
    $p.onclick = async () => {
      const r = await paylas(blob, `tabela-${t.gameType}.png`);
      if (r === "indirildi") bildirim("Resim indirildi.");
    };
  };
}

function grafik(t, units, hands) {
  const W = 320, H = 160, P = 8;
  const start = Number(t.settings?.startScore) || 0;
  const seriler = units.map((u) => {
    let top = start;
    return [start, ...hands.map((h) => (top += Number(h.scores?.[u.id]) || 0))];
  });
  const hepsi = seriler.flat();
  const min = Math.min(...hepsi), max = Math.max(...hepsi);
  const x = (i) => P + (i * (W - 2 * P)) / hands.length;
  const y = (v) => H - P - ((v - min) * (H - 2 * P)) / (max - min || 1);
  const renkler = ["#2f7d57", "#d9822b", "#3a6fd8", "#c23b5a", "#7b55c7", "#1d9aa6", "#8a8a2a", "#555"];
  return `<svg viewBox="0 0 ${W} ${H}" class="grafik" role="img" aria-label="El el puan grafiği">
    ${seriler.map((s, k) => `<polyline fill="none" stroke="${renkler[k % renkler.length]}" stroke-width="2.5" points="${s.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"/>`).join("")}
  </svg>
  <div class="lejant">${units.map((u, k) => `<span><i style="background:${renkler[k % renkler.length]}"></i>${esc(u.ad.split(" ")[0])}</span>`).join("")}</div>`;
}

// ---------- 4. Katılma (QR'dan gelen) ----------
async function katilEkrani(tid, key) {
  ekran(`<div class="yukleniyor">Masa açılıyor…</div>`);
  let t;
  try {
    const s = await getDoc(doc(db, "tables", tid));
    if (!s.exists()) return ekran(`<section class="kart orta"><p>Bu masa bulunamadı.</p><a class="btn" href="#/">Ana sayfa</a></section>`);
    t = s.data();
  } catch (e) { return ekran(`<section class="kart orta"><p>${esc(hataYaz(e))}</p></section>`); }

  const masayaGit = () => { history.replaceState(null, "", `#/m/${tid}`); yonlendir(); };
  if (kullanici && (t.playerUids || []).includes(kullanici.uid)) return masayaGit();
  if (t.status !== "lobby") {
    ekran(`
      <section class="kart orta">
        <h1>${esc(t.gameName)}</h1>
        <p>Bu oyun başladı, artık katılınamıyor. Tabelayı izleyebilirsin.</p>
        <button class="btn ana" data-izle>Tabelayı izle</button>
      </section>`);
    $app.querySelector("[data-izle]").onclick = masayaGit;
    return;
  }
  if (!kullanici) {
    ekran(`
      <section class="kart orta">
        <span class="logo">TABELA</span>
        <h1>${esc(t.gameName)}</h1>
        <p>${esc(t.adminName || "Yönetici")} seni masaya çağırıyor.</p>
        ${girisButonu("Google ile giriş yap ve katıl")}
        <button class="btn ince" data-izle>Sadece izle</button>
        <p class="kucuk">Bir kez giriş yapınca bu telefonda oturumun açık kalır; sonraki QR'larda doğrudan katılırsın.</p>
      </section>`);
    girisBagla();
    $app.querySelector("[data-izle]").onclick = masayaGit;
    return; // giriş olunca oturum dinleyicisi bu ekranı yeniden çizer ve otomatik katılır
  }
  // Oturum açık: otomatik katıl
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "tables", tid, "players", kullanici.uid), {
      name: kullanici.displayName || "Oyuncu", photo: kullanici.photoURL || "",
      seat: Date.now(), team: 0, guest: false, joinKey: key, joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, "tables", tid), { playerUids: arrayUnion(kullanici.uid) });
    await batch.commit();
    masayaGit();
  } catch (e) {
    console.error(e);
    ekran(`
      <section class="kart orta">
        <h1>Katılamadın</h1>
        <p>${e?.code === "permission-denied" ? "QR'ın süresi dolmuş ya da QR yenilenmiş olabilir. Yöneticinin ekranındaki güncel QR'ı yeniden okutabilirsin." : esc(hataYaz(e))}</p>
        <button class="btn ana" data-qr-okut>${ikon.qr} QR'ı yeniden okut</button>
        <a class="btn ince" href="#/">Ana sayfa</a>
      </section>`);
    qrDugmeleriBagla();
  }
}

// ---------- 10. Geçmiş ve istatistik ----------
const UCRETSIZ_MAC = 3;

async function benimMaclarim() {
  return (await masalarim()).bitmis;
}

// Kullanıcının masaları: bitmiş maçlar ve bitirilmeden bırakılan (devam eden) oyunlar.
// Bileşik dizin gerektirmemek için tek alanlı sorgular; süzme ve sıralama telefonda.
// Kullanıcının geçmişinden sildikleri users/{uid}.gizliMaclar'da tutulur; masanın kendisi diğer oyuncular için durur.
async function masalarim() {
  const [s, y, u] = await Promise.all([
    getDocs(query(collection(db, "tables"), where("playerUids", "array-contains", kullanici.uid))),
    getDocs(query(collection(db, "tables"), where("adminUid", "==", kullanici.uid))),
    getDoc(doc(db, "users", kullanici.uid)),
  ]);
  const gizli = new Set(u.data()?.gizliMaclar || []);
  const oynadigim = s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => !gizli.has(t.id));
  const bitmis = oynadigim
    .filter((t) => t.status === "finished" && !t.iptal && t.sonuc)
    .sort((a, b) => ms(b.finishedAt) - ms(a.finishedAt));
  // devam eden: başlamış ama bitirilmemiş; yönetip oynamadığım masalar da dahil
  const gorulen = new Set();
  const devam = [...oynadigim, ...y.docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => !gizli.has(t.id))]
    .filter((t) => t.status === "active" && !(t.devredenUids || []).includes(kullanici.uid) && !gorulen.has(t.id) && gorulen.add(t.id))
    .sort((a, b) => ms(b.startedAt || b.createdAt) - ms(a.startedAt || a.createdAt));
  return { bitmis, devam };
}

function devamSatiri(t) {
  return `<div class="mac-sil-satir"><a class="mac devam" href="#/m/${t.id}">
    <span><strong>${esc(t.gameName)}</strong><em>Devam ediyor · ${tarihYaz(t.startedAt || t.createdAt)}</em></span>
    <b class="devam-et">Devam et</b>
  </a><button class="mac-sil" data-sil="${esc(t.id)}" aria-label="Bu oyunu geçmişimden sil" title="Geçmişimden sil">${ikon.cop}</button></div>`;
}

function macSatiri(t, silinebilir = false) {
  const kazandim = (t.winnerUids || []).includes(kullanici.uid);
  const ben = (t.sonuc || []).findIndex((u) => (u.uids || []).includes(kullanici.uid));
  const satir = `<a class="mac" href="#/m/${t.id}">
    <span><strong>${esc(t.gameName)}</strong><em>${tarihYaz(t.finishedAt)} · ${esc(t.sonuc?.[0]?.ad || "")} kazandı</em></span>
    <b class="${kazandim ? "kazandi" : ""}">${kazandim ? "1." : ben >= 0 ? ben + 1 + "." : ""}</b>
  </a>`;
  if (!silinebilir) return satir;
  return `<div class="mac-sil-satir">${satir}<button class="mac-sil" data-sil="${esc(t.id)}" aria-label="Bu maçı geçmişimden sil" title="Geçmişimden sil">${ikon.cop}</button></div>`;
}

// Süreyi kısa yaz: "45 sn", "4 dk", "1 sa 5 dk"
function sureYaz(ms) {
  if (!(ms > 0)) return "—";
  const sn = Math.round(ms / 1000);
  if (sn < 60) return `${sn} sn`;
  const dk = Math.round(sn / 60);
  if (dk < 60) return `${dk} dk`;
  return `${Math.floor(dk / 60)} sa${dk % 60 ? ` ${dk % 60} dk` : ""}`;
}

// Eller paneli: bitmiş maçın her eli, ara toplam ve süresiyle
function ellerPaneli(t, units, hands, sira, totals) {
  if (!hands.length) return `<p class="kucuk orta">Bu maçta el kaydı yok.</p>`;
  const tavla = tavlaMi(t);
  const kisa = (ad) => esc(ad.split(" ")[0]);
  const start = Number(t.settings?.startScore) || 0;
  // her elden sonraki ara toplam, tabelada nerede olunduğunu görmek için
  const ara = {}; units.forEach((u) => { ara[u.id] = start; });

  const baslangic = ms(t.startedAt) || ms(t.createdAt);
  let onceki = baslangic;
  const sureler = hands.map((h) => { const z = ms(h.at); const d = z && onceki ? z - onceki : 0; if (z) onceki = z; return d; });
  const toplamSure = ms(t.finishedAt) && baslangic ? ms(t.finishedAt) - baslangic : 0;

  const satirlar = hands.map((h, i) => {
    units.forEach((u) => { ara[u.id] += Number(h.scores?.[u.id]) || 0; });
    const sure = `<td class="sure">${sureYaz(sureler[i])}</td>`;
    if (tavla) {
      const alan = units.find((u) => Number(h.scores?.[u.id]) > 0);
      return `<tr><td>${i + 1}</td><td class="sol">${alan ? kisa(alan.ad) : "—"}</td>${units.map((u) => `<td>${ara[u.id]}</td>`).join("")}${sure}</tr>`;
    }
    return `<tr><td>${i + 1}</td>${units.map((u) => {
      const v = Number(h.scores?.[u.id]) || 0;
      return `<td class="${v < 0 ? "eksi" : ""}">${v}<small>${ara[u.id]}</small></td>`;
    }).join("")}${sure}</tr>`;
  }).join("");

  return `
    <p class="kucuk orta">${hands.length} el${toplamSure ? ` · ${sureYaz(toplamSure)} sürdü` : ""}</p>
    <section class="tabela-kap">
      <table class="tabela detay">
        <thead><tr><th>El</th>${tavla ? `<th class="sol">Alan</th>` : ""}${units.map((u) => `<th>${kisa(u.ad)}</th>`).join("")}<th>Süre</th></tr></thead>
        <tbody>${satirlar}</tbody>
        <tfoot><tr><th>Top.</th>${tavla ? "<th></th>" : ""}${units.map((u) => `<th class="${u.id === sira[0].id ? "lider" : ""}">${totals[u.id]}</th>`).join("")}<th class="sure">${toplamSure ? sureYaz(toplamSure) : ""}</th></tr></tfoot>
      </table>
    </section>
    <p class="kucuk orta">${tavla ? "Oyuncu sütunları o elden sonraki skor." : "Büyük sayı o elde yazılan, küçük sayı o elden sonraki toplam."} Süre, bir önceki elden (ilk elde oyunun başlangıcından) o elin yazılmasına kadar geçen zaman.</p>`;
}

// Sonuç ve Eller panelleri parmakla sağa sola kaydırılır; üstteki sekmeler hangisinde olunduğunu gösterir
function kaydirmaBagla(kok) {
  const $k = kok.querySelector(".kaydir");
  const sekmeler = [...kok.querySelectorAll("[data-sekme]")];
  if (!$k || !sekmeler.length) return;
  const isaretle = () => {
    const i = Math.round($k.scrollLeft / ($k.clientWidth || 1));
    sekmeler.forEach((b, k) => b.classList.toggle("aktif", k === i));
  };
  $k.addEventListener("scroll", isaretle, { passive: true });
  sekmeler.forEach((b, k) => { b.onclick = () => $k.scrollTo?.({ left: k * $k.clientWidth, behavior: "smooth" }); });
}

async function gecmisEkrani() {
  if (!kullanici) return git("#/");
  ekran(`<div class="sayfa-baslik"><span class="logo">Geçmiş</span></div><div class="yukleniyor">Yükleniyor…</div>`);
  let maclar, devam, acikKadar = 0;
  try {
    ({ bitmis: maclar, devam } = await masalarim());
    const u = await getDoc(doc(db, "users", kullanici.uid));
    acikKadar = ms(u.data()?.gecmisAcikKadar);
  } catch (e) { return bildirim(hataYaz(e)); }

  // istatistik sadece misafirsiz (doğrulanmış) maçlardan
  const stat = {};
  // yerini devredip ayrıldığı maçlar istatistiğe girmez; galibiyet koltukta bitirene sayılır
  maclar.filter((t) => t.dogrulanmis !== false && !(t.devredenUids || []).includes(kullanici.uid)).forEach((t) => {
    const s = (stat[t.gameName] ||= { oyun: 0, galibiyet: 0 });
    s.oyun++;
    if ((t.winnerUids || []).includes(kullanici.uid)) s.galibiyet++;
  });
  const acik = acikKadar > Date.now();
  const gorunen = acik ? maclar : maclar.slice(0, UCRETSIZ_MAC);
  const kilitli = acik ? 0 : Math.max(0, maclar.length - UCRETSIZ_MAC);

  ekran(`
    <div class="sayfa-baslik"><span class="logo">Geçmiş</span></div>
    ${devam.length ? `<section class="kart">
      <h2>Devam eden oyunlar</h2>
      ${devam.map(devamSatiri).join("")}
    </section>` : ""}
    <section class="kart">
      <h2>Galibiyet oranı</h2>
      ${Object.keys(stat).length ? `<ul class="istatistik">${Object.entries(stat).map(([ad, s]) => `
        <li><span>${esc(ad)}</span><span>${s.galibiyet}/${s.oyun}</span><b>%${Math.round((100 * s.galibiyet) / s.oyun)}</b></li>`).join("")}</ul>`
        : `<p class="kucuk">Henüz bitmiş maç yok.</p>`}
    </section>
    <section class="kart">
      <h2>Maçlar</h2>
      ${gorunen.map((t) => macSatiri(t, true)).join("") || `<p class="kucuk">Henüz bitmiş maç yok.</p>`}
      ${kilitli ? `<div class="kilit">
        <p>${kilitli} eski maç daha var.</p>
        <button class="btn" data-ac>Eski maçları 24 saat aç</button>
      </div>` : ""}
    </section>
    <div class="banner-yeri" data-reklam="gecmis"></div>`);
  // Tek tek silme: maç yalnızca bu kullanıcının geçmişinden ve istatistiklerinden kalkar
  $app.querySelectorAll("[data-sil]").forEach((b) => b.addEventListener("click", async (e) => {
    e.preventDefault();
    const t = [...maclar, ...devam].find((m) => m.id === b.dataset.sil);
    if (!t || !confirm(`${t.gameName} maçı (${tarihYaz(t.finishedAt || t.startedAt || t.createdAt)}) geçmişinden silinsin mi?\nDiğer oyuncuların geçmişinde kalır.`)) return;
    b.disabled = true;
    try {
      await setDoc(doc(db, "users", kullanici.uid), { gizliMaclar: arrayUnion(t.id) }, { merge: true });
      gecmisEkrani();
    } catch (err) { b.disabled = false; bildirim(hataYaz(err)); }
  }));
  $app.querySelector("[data-ac]")?.addEventListener("click", async () => {
    // TODO: ödüllü reklam (AdSense Offerwall) bağlanınca bu düğme reklamdan sonra çalışacak.
    try {
      await setDoc(doc(db, "users", kullanici.uid), { gecmisAcikKadar: Timestamp.fromMillis(Date.now() + 24 * 3600_000) }, { merge: true });
      gecmisEkrani();
    } catch (e) { bildirim(hataYaz(e)); }
  });
}

// ---------- başlat ----------
window.addEventListener("hashchange", () => { yanMenuKapat(); yonlendir(); });
document.getElementById("hamburger").addEventListener("click", yanMenuAc);
document.getElementById("ust-kisi").addEventListener("click", yanMenuAc);
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); kurulumOlayi = e; });

let oncekiUid;
oturumDinle((u) => {
  kullanici = u;
  const ilk = !oturumHazir;
  oturumHazir = true;
  if (ilk) acilisKontrol();
  else if (oncekiUid !== u?.uid) yonlendir();
  oncekiUid = u?.uid;
});
