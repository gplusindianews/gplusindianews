import * as lite from "firebase/firestore/lite";
import { DEFAULT_TENANT, auth, publicDb } from "./firebase";

// Phone notifications. The subscription is saved with the reader's chosen
// place and nothing else about them; only a sender can list the subscriptions.
export type Place = { stateId: string; districtId: string };
const SAVED = "gplus:push"; // what was last saved, to notice a changed place

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** iPhones offer notifications only to a site added to the home screen. */
export const needsHomeScreen = () => !pushSupported() && /iPhone|iPad/.test(navigator.userAgent);

const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;
export async function pushOn(): Promise<boolean> {
  return pushSupported() && Notification.permission === "granted" && Boolean(localStorage.getItem(SAVED)) && Boolean(await current());
}

async function ref(endpoint: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return lite.doc(publicDb!, "pushSubs", [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""));
}

export async function turnPushOn({ stateId, districtId }: Place): Promise<void> {
  if (!publicDb) throw new Error("offline");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("denied");
  const reply = await fetch("/api/push");
  if (!reply.ok) throw new Error("The server did not answer.");
  const { key } = (await reply.json()) as { key: string };
  const ready = await navigator.serviceWorker.ready;
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const old = await ready.pushManager.getSubscription();
  const oldKey = old?.options.applicationServerKey;
  if (old && (!oldKey || String(new Uint8Array(oldKey)) !== String(raw))) await old.unsubscribe(); // made with another key
  const sub = (await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw })).toJSON();
  await lite.setDoc(await ref(sub.endpoint!), { tenantId: DEFAULT_TENANT, endpoint: sub.endpoint, p256dh: sub.keys!.p256dh, auth: sub.keys!.auth, stateId, districtId, createdAt: lite.serverTimestamp() });
  localStorage.setItem(SAVED, `${stateId}/${districtId}`);
}

export async function turnPushOff(): Promise<void> {
  localStorage.removeItem(SAVED);
  const sub = await current();
  if (!sub) return;
  if (publicDb) await lite.deleteDoc(await ref(sub.endpoint)).catch((e) => console.warn(e)); // the sender also drops dead ones
  await sub.unsubscribe();
}

/** Keeps the saved place in step with the reader's choice. */
export async function syncPush(place: Place): Promise<void> {
  if ((await pushOn()) && localStorage.getItem(SAVED) !== `${place.stateId}/${place.districtId}`) await turnPushOn(place);
}

/** Staff: send a live story to readers' phones. */
export async function sendToPhones(story: string): Promise<{ sent: number; failed: number }> {
  const token = await auth?.currentUser?.getIdToken();
  const reply = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ story }) });
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new Error(answer.error_description ?? "Notifications could not be sent.");
  return answer;
}
