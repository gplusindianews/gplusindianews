import { initializeApp, FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, Auth, GoogleAuthProvider, inMemoryPersistence, initializeAuth, browserPopupRedirectResolver, signInWithPopup } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, Firestore } from "firebase/firestore";
import { connectFirestoreEmulator as connectLiteEmulator, getFirestore as getLiteFirestore, Firestore as LiteFirestore } from "firebase/firestore/lite";
import { getFunctions, Functions } from "firebase/functions";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";

// Firebase web configuration is public client-side configuration, not an admin
// credential. Environment variables can override these production defaults.
const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env ?? {};

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY || "AIzaSyCIXJC1ZP8z25vfbBtdZsIpl_c-VoV7V80",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "gplusindianews-95a4b.firebaseapp.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "gplusindianews-95a4b",
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || "gplusindianews-95a4b.firebasestorage.app",
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "444363684095",
  appId: env.VITE_FIREBASE_APP_ID || "1:444363684095:web:97ddd77261028ab4ba34ca",
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || "G-G9DP6RMXQ7",
};

export const REGION = env.VITE_FUNCTIONS_REGION || "asia-south1";
export const DEFAULT_TENANT = env.VITE_DEFAULT_TENANT || "gplus";
export const firebaseEnabled = Boolean(config.apiKey && config.projectId);

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;
let liteInstance: LiteFirestore | null = null;
let functionsInstance: Functions | null = null;

if (firebaseEnabled) {
  app = initializeApp(config as Record<string, string>);
  authInstance = getAuth(app);
  dbInstance = getFirestore(app);
  liteInstance = getLiteFirestore(app);
  functionsInstance = getFunctions(app, REGION);

  // Local development against `firebase emulators:start`, never production data.
  if (env.VITE_FIREBASE_EMULATOR === "true") {
    connectAuthEmulator(authInstance, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(dbInstance, "127.0.0.1", 8080);
    connectLiteEmulator(liteInstance, "127.0.0.1", 8080);
  }

  // App Check — the callables enforce it, so a reCAPTCHA v3 key is required for
  // authenticated calls to succeed.
  const siteKey = env.VITE_RECAPTCHA_SITE_KEY;
  if (siteKey) {
    if (env.VITE_APPCHECK_DEBUG === "true") {
      (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (e) {
      console.warn("App Check init failed", e);
    }
  }
}

/**
 * Google sign-in for the AI account on /connect. A second, memory-only app, so
 * the person's own sign-in on this site stays as it is.
 */
let connectorAuth: Auth | null = null;
export async function signInForConnector(): Promise<string> {
  if (!connectorAuth) {
    connectorAuth = initializeAuth(initializeApp(config as Record<string, string>, "connector"), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
    if (env.VITE_FIREBASE_EMULATOR === "true") connectAuthEmulator(connectorAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return (await signInWithPopup(connectorAuth, provider)).user.refreshToken;
}

export const auth = authInstance;
export const db = dbInstance;
/**
 * One request per read. Rules that compare with `request.time` need this: the
 * main client keeps one stream open and is judged by the time it was opened,
 * so stories published later would be refused until the page is reloaded.
 */
export const publicDb = liteInstance;
export const functions = functionsInstance;
