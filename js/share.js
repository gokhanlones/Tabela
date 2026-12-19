// Oyun sonu paylaşım resmi. Telefonda tarayıcının çizim alanıyla (canvas) üretilir; sunucu gerekmez.
// Resmin önüne reklam konmaz, köşeye site adı yazılır.

function fotoYukle(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous"; // izin vermeyen fotoğraf çizilmez, baş harf kullanılır
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url.replace(/=s\d+-c$/, "=s200-c");
    setTimeout(() => resolve(null), 4000);
  });
}

function basHarf(ad) {
  return (ad || "?").split(/[\s&]+/).filter(Boolean).slice(0, 2).map((s) => s[0].toLocaleUpperCase("tr")).join("");
}

async function rozet(ctx, x, y, r, foto, ad, renk) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = renk;
  ctx.fill();
  if (foto) {
    ctx.clip();
    ctx.drawImage(foto, x - r, y - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${Math.round(r * 0.8)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(basHarf(ad), x, y + 2);
  }
  ctx.restore();
}

function yaziSigdir(ctx, metin, maxW) {
  if (ctx.measureText(metin).width <= maxW) return metin;
  let m = metin;
  while (m.length > 1 && ctx.measureText(m + "…").width > maxW) m = m.slice(0, -1);
  return m + "…";
}

// bilgi: { oyunAdi, tarih, sonuc: [{ad, puan, foto}], elSayisi, site }
export async function resimUret(bilgi, bicim = "hikaye") {
  const W = 1080, H = bicim === "hikaye" ? 1920 : 1080;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#0f5132");
  g.addColorStop(1, "#06281a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const kisa = bicim !== "hikaye";
  let y = kisa ? 90 : 170;
  ctx.fillStyle = "#f5c542";
  ctx.textAlign = "center";
  ctx.font = `800 ${kisa ? 64 : 84}px system-ui, sans-serif`;
  ctx.fillText("TABELA", W / 2, y);
  y += kisa ? 60 : 80;
  ctx.fillStyle = "#d7efe2";
  ctx.font = `500 ${kisa ? 36 : 44}px system-ui, sans-serif`;
  ctx.fillText(bilgi.tavla ? `${bilgi.oyunAdi} · ${bilgi.tarih}` : `${bilgi.oyunAdi} · ${bilgi.elSayisi} el · ${bilgi.tarih}`, W / 2, y);

  const fotolar = await Promise.all(bilgi.sonuc.map((s) => fotoYukle(s.foto)));
  const galip = bilgi.sonuc[0];
  y += kisa ? 150 : 260;
  await rozet(ctx, W / 2, y, kisa ? 110 : 160, fotolar[0], galip.ad, "#f5c542");
  y += kisa ? 165 : 240;
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${kisa ? 60 : 76}px system-ui, sans-serif`;
  ctx.fillText(yaziSigdir(ctx, galip.ad, W - 120), W / 2, y);
  y += kisa ? 60 : 80;
  ctx.fillStyle = "#f5c542";
  ctx.font = `700 ${kisa ? 40 : 50}px system-ui, sans-serif`;
  const berabere = bilgi.sonuc[1] && bilgi.sonuc[1].puan === galip.puan;
  const skor = bilgi.tavla ? bilgi.sonuc.map((s) => s.puan).join(" – ") : galip.puan;
  ctx.fillText(`${berabere ? "Berabere" : "Kazandı"} · ${skor}`, W / 2, y);

  y += kisa ? 50 : 110;
  const satirH = kisa ? 78 : 120;
  const enFazla = kisa ? 4 : 8;
  ctx.textBaseline = "middle";
  for (let i = 1; i < Math.min(bilgi.sonuc.length, enFazla + 1); i++) {
    const s = bilgi.sonuc[i];
    const cy = y + satirH / 2;
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(100, y + 6, W - 200, satirH - 12);
    ctx.fillStyle = "#d7efe2";
    ctx.textAlign = "left";
    ctx.font = `700 ${kisa ? 34 : 44}px system-ui, sans-serif`;
    ctx.fillText(`${i + 1}.`, 130, cy);
    await rozet(ctx, 240, cy, kisa ? 26 : 38, fotolar[i], s.ad, "#2f7d57");
    ctx.fillStyle = "#ffffff";
    ctx.fillText(yaziSigdir(ctx, s.ad, W - 560), 300, cy);
    ctx.textAlign = "right";
    ctx.fillText(String(s.puan), W - 130, cy);
    y += satirH;
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  ctx.font = `500 ${kisa ? 30 : 36}px system-ui, sans-serif`;
  ctx.fillText(bilgi.site, W / 2, H - (kisa ? 40 : 80));

  return new Promise((resolve) => cv.toBlob((b) => resolve(b), "image/png"));
}

export async function paylas(blob, dosyaAdi) {
  const file = new File([blob], dosyaAdi, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Tabela sonucu" });
      return "paylasildi";
    } catch (e) {
      if (e?.name === "AbortError") return "iptal";
    }
  }
  // Paylaşım desteklenmiyorsa indir
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = dosyaAdi;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return "indirildi";
}
