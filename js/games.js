// Oyunların hazır ayarları. Kural motoru yok: yönetici her elin sayısını yazar,
// uygulama sadece toplar. Hazır ayarlar başlangıç puanını, kimin kazandığını
// ve isteğe bağlı bitiş uyarısını doldurur; yönetici hepsini değiştirebilir.

export const OYUNLAR = [
  { id: "okey", ad: "Okey (düşmeli)", startScore: 20, kazanan: "yuksek", hedefPuan: null, sifir: true, elSayisi: null, esli: false, aciklama: "20'den düşülür, 0'a düşen kaybeder" },
  { id: "okey101", ad: "Okey 101", startScore: 0, kazanan: "dusuk", hedefPuan: null, elSayisi: 9, esli: false, aciklama: "Ceza puanları toplanır, en düşük kazanır" },
  { id: "51", ad: "51", startScore: 0, kazanan: "dusuk", hedefPuan: null, elSayisi: 9, esli: false, aciklama: "En düşük puan kazanır" },
  { id: "batak", ad: "Batak", startScore: 0, kazanan: "yuksek", hedefPuan: null, elSayisi: 13, esli: false, aciklama: "Alınan el toplanır, batınca eksi yazılır" },
  { id: "pisti", ad: "Pişti", startScore: 0, kazanan: "yuksek", hedefPuan: 151, elSayisi: null, esli: false, aciklama: "Hedef puana ilk ulaşan kazanır" },
  { id: "tavla", ad: "Tavla", startScore: 0, kazanan: "yuksek", hedefPuan: null, elSayisi: null, esli: false, aciklama: "İki kişi, el usulü, tek ekran" },
  { id: "serbest", ad: "Serbest", startScore: 0, kazanan: "yuksek", hedefPuan: null, elSayisi: null, esli: false, aciklama: "Her şeyi sen belirle" },
];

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
  if (s.sifir && units.some((u) => totals[u.id] <= 0)) return "Bir oyuncu 0'a düştü.";
  if (s.hedefPuan && units.some((u) => totals[u.id] >= Number(s.hedefPuan))) return `Hedef puana (${s.hedefPuan}) ulaşıldı.`;
  return null;
}
