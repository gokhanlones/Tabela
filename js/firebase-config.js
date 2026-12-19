// Firebase web ayarları.
// Firebase konsolunda: Proje ayarları > Genel > "Uygulamalarınız" > Web uygulaması > SDK kurulumu ve yapılandırması > "Yapılandırma".
// Oradaki firebaseConfig nesnesindeki değerleri aşağıya yapıştır.
// Bu değerler gizli değildir; güvenliği firestore.rules sağlar.

export const firebaseConfig = {
  apiKey: "AIzaSyAe5YzWVbJqCVIWImcpb0SDXafudLU6mhY",
  authDomain: "tabela-becdb.firebaseapp.com",
  projectId: "tabela-becdb",
  storageBucket: "tabela-becdb.firebasestorage.app",
  messagingSenderId: "1062638703740",
  appId: "1:1062638703740:web:f10b9ca1af60484f47a5f9",
};

export const ayarEksik = Object.values(firebaseConfig).some((v) => String(v).includes("BURAYA"));
