// Firebase web ayarları.
// Firebase konsolunda: Proje ayarları > Genel > "Uygulamalarınız" > Web uygulaması > SDK kurulumu ve yapılandırması > "Yapılandırma".
// Oradaki firebaseConfig nesnesindeki değerleri aşağıya yapıştır.
// Bu değerler gizli değildir; güvenliği firestore.rules sağlar.

export const firebaseConfig = {
  apiKey: "BURAYA_API_KEY",
  authDomain: "BURAYA_PROJE_ID.firebaseapp.com",
  projectId: "BURAYA_PROJE_ID",
  storageBucket: "BURAYA_PROJE_ID.firebasestorage.app",
  messagingSenderId: "BURAYA_SENDER_ID",
  appId: "BURAYA_APP_ID",
};

export const ayarEksik = Object.values(firebaseConfig).some((v) => String(v).includes("BURAYA"));
