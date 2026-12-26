// Firebase bağlantısı. SDK, Google'ın CDN'inden modül olarak yüklenir (derleme adımı yok).
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getFirestore, doc, collection, addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, getDocFromServer,
  onSnapshot, query, where, orderBy, serverTimestamp, writeBatch, arrayUnion, Timestamp,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig, ayarEksik } from "./firebase-config.js?v=22r";

export { ayarEksik };
export {
  doc, collection, addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, getDocFromServer,
  onSnapshot, query, where, orderBy, serverTimestamp, writeBatch, arrayUnion, Timestamp,
};

export let auth = null;
export let db = null;

if (!ayarEksik) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = "tr";
  db = getFirestore(app);
}

// Oturum tarayıcıda kalıcıdır (varsayılan): bir kez giriş yapan, sonraki QR'da tekrar giriş yapmaz.
export function oturumDinle(cb) {
  if (!auth) { cb(null); return () => {}; }
  getRedirectResult(auth).catch(() => {});
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      // users/{uid} belgesini güncel tut (ad, foto)
      try {
        const ref = doc(db, "users", user.uid);
        const snap = await getDoc(ref);
        const veri = { name: user.displayName || "Oyuncu", photo: user.photoURL || "", sonGiris: serverTimestamp() };
        if (!snap.exists()) veri.ilkGiris = serverTimestamp();
        await setDoc(ref, veri, { merge: true });
      } catch (e) { console.warn("users yazılamadı", e); }
    }
    cb(user);
  });
}

export async function googleIleGiris() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    // Açılır pencere engellendiyse yönlendirmeyle dene
    if (e?.code === "auth/popup-blocked" || e?.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, provider);
    } else if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") {
      throw e;
    }
  }
}

export function cikis() { return auth ? signOut(auth) : Promise.resolve(); }
