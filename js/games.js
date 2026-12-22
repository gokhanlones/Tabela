// Oyunların hazır ayarları. Kural motoru yok: yönetici her elin sayısını yazar,
// uygulama sadece toplar. Bütün oyunlar aynı ortak tabelayı kullanır; oyunları ayıran
// şey birkaç ayar ve hazır düğmelerdir, yönetici masayı açarken hepsini değiştirebilir:
//   startScore  başlangıç puanı (düşmeli okey 20, dart 501)
//   kazanan     "yuksek" | "dusuk": en yüksek mi en düşük mü kazanır
//   isaret      "arti" | "eksi": yazılan sayı kendiliğinden artı mı eksi mi sayılır
//   elSayisi    oyun kaç el sürer (boş: sınırsız)
//   bitisPuani  biri bu sayıya ulaşınca (başlangıçtan aşağı ya da yukarı) oyun biter uyarısı
//   yazim       "herkes": herkes kendi sayısını alır
//               "alir":   biten, diğerlerinin yazılan sayılarının toplamını alır (domino)
//               "dusurur": biten dışındaki herkese aynı sayı yazılır (düşmeli okey)
//   hizli       hazır düğmeler, virgülle: "Bitti -101, ×2, Rıfkı =-320"
//               "Ad sayı" o sayıyı yazar, "×2" sayıyı katlar, "Ad =sayı" elin toplamını belirler
//   esli        2 takım

export const GRUPLAR = ["Okey taşlarıyla", "İskambil", "Domino", "Dart", "Diğer"];

const O = (o) => ({ startScore: 0, kazanan: "yuksek", isaret: "arti", elSayisi: null, bitisPuani: null, yazim: "herkes", hizli: "", esli: false, ...o });

export const OYUNLAR = [
  O({ id: "okey", grup: "Okey taşlarıyla", ad: "Okey (düşmeli)", startScore: 20, isaret: "eksi", bitisPuani: 0, yazim: "dusurur",
      hizli: "Normal 2, Okeyle 4, Çift 4, Gösterge 1", aciklama: "Bitene dokun, diğerleri düşsün; 0'a inen kaybeder" }),
  O({ id: "okey101", grup: "Okey taşlarıyla", ad: "101", kazanan: "dusuk", elSayisi: 9,
      hizli: "Bitti -101, Okeyle -202, Açamadı 202, ×2, ×4", aciklama: "Ceza puanları toplanır, en düşük kazanır" }),
  O({ id: "51", grup: "Okey taşlarıyla", ad: "51", kazanan: "dusuk", elSayisi: 9,
      hizli: "Bitti -51, Açamadı 102, ×2", aciklama: "Ceza puanları toplanır, en düşük kazanır" }),
  O({ id: "batak", grup: "İskambil", ad: "Batak", elSayisi: 13, aciklama: "Alınan el yazılır, batan eksi yazar" }),
  O({ id: "esli-batak", grup: "İskambil", ad: "Eşli batak", elSayisi: 13, esli: true, aciklama: "İki takım, alınan el yazılır" }),
  O({ id: "king", grup: "İskambil", ad: "King", elSayisi: 20,
      hizli: "Koz =650, Rıfkı =-320, Kız =-400, Erkek =-480, Kupa =-390, Son iki =-360, El almaz =-650",
      aciklama: "Oyunu seç, sonuncunun puanı kendi dolar" }),
  O({ id: "pisti", grup: "İskambil", ad: "Pişti", bitisPuani: 151, hizli: "Pişti 10, Vale pişti 20, Çoğunluk 3",
      aciklama: "Hedef puana ilk ulaşan kazanır" }),
  O({ id: "konken", grup: "İskambil", ad: "Konken", kazanan: "dusuk", bitisPuani: 101,
      aciklama: "Elde kalan cezalar toplanır, sınırı geçen çıkar" }),
  O({ id: "domino", grup: "Domino", ad: "Domino", bitisPuani: 100, yazim: "alir",
      aciklama: "Bitene dokun, kalan taşları yaz, toplam ona gitsin" }),
  O({ id: "dart501", grup: "Dart", ad: "Dart 501", startScore: 501, kazanan: "dusuk", isaret: "eksi", bitisPuani: 0,
      hizli: "180, 140, 100, 60, 45, 26", aciklama: "501'den atılan düşülür, 0'a ilk inen kazanır" }),
  O({ id: "dart301", grup: "Dart", ad: "Dart 301", startScore: 301, kazanan: "dusuk", isaret: "eksi", bitisPuani: 0,
      hizli: "180, 140, 100, 60, 45, 26", aciklama: "301'den atılan düşülür, 0'a ilk inen kazanır" }),
  O({ id: "tavla", grup: "Diğer", ad: "Tavla", aciklama: "İki kişi, el usulü, tek ekran" }),
  O({ id: "serbest", grup: "Diğer", ad: "Serbest", aciklama: "Her şeyi sen belirle" }),
];

// Hazır düğme yazısını çöz: "Bitti -101, ×2, Rıfkı =-320"
export function hizliCoz(metin) {
  return String(metin || "").split(",").map((p) => p.trim()).filter(Boolean).map((p) => {
    const kat = p.match(/^[×x*](\d+(?:[.,]\d+)?)$/i);
    if (kat) return { tur: "carpan", ad: "×" + kat[1], deger: Number(kat[1].replace(",", ".")) };
    const m = p.match(/^(.*?)\s*(=?)\s*([+-]?\d+(?:[.,]\d+)?)$/);
    if (!m) return null;
    const deger = Number(m[3].replace(",", "."));
    return { tur: m[2] ? "toplam" : "sayi", ad: m[1].trim() || m[3], deger, isaretli: /^[+-]/.test(m[3]) };
  }).filter(Boolean);
}

// Tavla el usulü oynanır, tek ekranda artı eksiyle tutulur; masadaki ilk iki kişi oynar.
export function tavlaMi(table) { return table?.gameType === "tavla"; }

export function oyunBul(id) {
  return OYUNLAR.find((o) => o.id === id) || OYUNLAR[OYUNLAR.length - 1];
}

// Skor tutulan birimler: tekli oyunda oyuncular, eşli oyunda takımlar.
export function birimler(table, players) {
  const s = table.settings || {};
  const sirali = [...players].sort((a, b) => (a.seat ?? 99) - (b.seat ?? 99));
  if (s.esli) {
    const takimlar = [1, 2].map((t) => ({
      id: "t" + t,
      ad: sirali.filter((p) => p.team === t).map((p) => p.name.split(" ")[0]).join(" & ") || "Takım " + t,
      uyeler: sirali.filter((p) => p.team === t),
    }));
    return takimlar;
  }
  const oynayan = tavlaMi(table) ? sirali.slice(0, 2) : sirali;
  return oynayan.map((p) => ({ id: p.id, ad: p.name, uyeler: [p] }));
}

// Puan onayı: yönetici değişiklik yapınca diğer kayıtlı oyuncular kabul edene kadar
// değişiklik sayılmaz. Bir elin o an geçerli sayıları (sayılmıyorsa null):
export function etkinSkor(h) {
  const d = h.durum, i = h.islem;
  if (!d || d === "onay") return h.scores || {};
  if (d === "silindi") return null;
  if (i === "ekle") return null;                 // bekliyor ya da reddedildi
  if (i === "degistir") return h.eskiScores || {}; // onaylanana kadar eski hali
  return h.scores || {};                         // silme bekliyor ya da reddedildi
}

// Bir eli kim aldı: o eldeki en iyi sayı tek bir birimdeyse o birim (beraberlikte kimse)
export function elKazanani(table, units, h) {
  const yuksek = (table.settings?.kazanan || "yuksek") === "yuksek";
  const degerler = units.map((u) => ({ u, v: Number(h.scores?.[u.id]) || 0 }));
  if (!degerler.length) return null;
  const en = yuksek ? Math.max(...degerler.map((d) => d.v)) : Math.min(...degerler.map((d) => d.v));
  const kazananlar = degerler.filter((d) => d.v === en);
  return kazananlar.length === 1 ? kazananlar[0].u : null;
}

// Toplamlar her zaman ellerden hesaplanır (geri alınan el toplamı bozamaz).
export function toplamlar(table, units, hands) {
  const start = Number(table.settings?.startScore) || 0;
  const t = {};
  for (const u of units) t[u.id] = start;
  for (const h of hands) {
    for (const u of units) t[u.id] += Number(h.scores?.[u.id]) || 0;
  }
  return t;
}

export function siralama(table, units, totals) {
  const yuksek = (table.settings?.kazanan || "yuksek") === "yuksek";
  return [...units].sort((a, b) => (yuksek ? totals[b.id] - totals[a.id] : totals[a.id] - totals[b.id]));
}

// Hedefe ya da el sayısına gelindi mi? Uygulama sadece sorar, oyunu yönetici bitirir.
export function bitisUyarisi(table, units, hands, totals) {
  const s = table.settings || {};
  if (s.elSayisi && hands.length >= Number(s.elSayisi)) return `${s.elSayisi} el oynandı.`;
  if (s.bitisPuani != null && s.bitisPuani !== "") {
    const b = Number(s.bitisPuani), start = Number(s.startScore) || 0;
    // başlangıç bitiş sayısının üstündeyse aşağı inen, altındaysa yukarı çıkan oyunu bitirir
    if (start > b ? units.some((u) => totals[u.id] <= b) : units.some((u) => totals[u.id] >= b)) return `Bir oyuncu ${b} sayısına ulaştı.`;
  }
  if (s.sifir && units.some((u) => totals[u.id] <= 0)) return "Bir oyuncu 0'a düştü.";
  if (s.hedefPuan && units.some((u) => totals[u.id] >= Number(s.hedefPuan))) return `Hedef puana (${s.hedefPuan}) ulaşıldı.`;
  return null;
}
