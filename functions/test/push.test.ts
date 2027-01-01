import { createDecipheriv, createECDH, createHash, hkdfSync } from "crypto";
import { readFileSync } from "fs";
import { Server, createServer } from "http";
import { AddressInfo } from "net";
import { resolve } from "path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RulesTestEnvironment, assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from "firebase/firestore";

// Phone notifications: g+-india-news/api/push.js against the real rules. Only the push service is replaced.
const PROJECT = "gplus-push-test";
const APP = resolve(__dirname, "../../g+-india-news");
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
let env: RulesTestEnvironment;
let server: Server;
let base = "";
const calls: { endpoint: string; headers: Record<string, string>; body: Buffer }[] = [];
const realFetch = globalThis.fetch;
const phone = createECDH("prime256v1");
const p256dh = phone.generateKeys().toString("base64url");
const tokens: Record<string, string> = {};
const URLS = { dgp: "https://fcm.googleapis.com/fcm/send/dgp", kol: "https://updates.push.services.mozilla.com/wpush/v2/kol", all: "https://web.push.apple.com/all", dead: "https://fcm.googleapis.com/fcm/send/dead" };
const idOf = (url: string) => createHash("sha256").update(url).digest("hex");
const sub = (endpoint: string, over = {}) => ({ tenantId: "gplus", endpoint, p256dh, auth: "a".repeat(22), stateId: "", districtId: "", createdAt: serverTimestamp(), ...over });
const guest = () => env.unauthenticatedContext().firestore();
const push = async (who: string, story: string) => {
  const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json", ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}) }, body: JSON.stringify({ story }) });
  return { status: r.status, ...(await r.json()) };
};

/** What the phone does with a message (RFC 8291). */
function openMessage(body: Buffer) {
  const salt = body.subarray(0, 16);
  const sender = body.subarray(21, 21 + body[20]);
  const data = body.subarray(21 + body[20]);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), phone.getPublicKey(), sender]);
  const ikm = Buffer.from(hkdfSync("sha256", phone.computeSecret(sender), Buffer.from("a".repeat(22), "base64url"), info, 32));
  const d = createDecipheriv("aes-128-gcm", Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16)), Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12)));
  d.setAuthTag(data.subarray(-16));
  const text = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).toString();
  return JSON.parse(text.slice(0, text.lastIndexOf("}") + 1));
}

beforeAll(async () => {
  Object.assign(process.env, { VITE_FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080", CONNECTOR_SECRET: "test-secret-test-secret-test-secret-1" });
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8") } });
  await env.clearFirestore();
  globalThis.fetch = (async (url: string, init: { headers: Record<string, string>; body: Buffer }) => {
    if (!/^https:/.test(String(url))) return realFetch(url, init as RequestInit);
    if (url === URLS.dead) return new Response(null, { status: 410 });
    calls.push({ endpoint: url, headers: init.headers, body: init.body });
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  const handler = (await import(`${APP}/api/push.js`)).default;
  server = createServer((q, s) => void handler(q, s));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/push`;
  const story = { tenantId: "gplus", kind: "local", status: "published", title: "Bridge closed", summary: "s", body: "b", language: "en", breaking: true, stateId: "west-bengal", districtId: "durgapur", publishAt: Timestamp.fromMillis(Date.now() - 60_000), updatedAt: Timestamp.now() };
  await env.withSecurityRulesDisabled(async (c) => {
    for (const [name, role] of [["adm", "admin"], ["rep", "reporter"]]) {
      const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `${name}@push.test`, password: "secret12", returnSecureToken: true }) });
      const d = (await r.json()) as { idToken: string; localId: string };
      // The token must name this test's project.
      const [h, p] = d.idToken.split(".");
      const claims = { ...JSON.parse(Buffer.from(p, "base64url").toString()), aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}` };
      tokens[name] = `${h}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.`;
      await setDoc(doc(c.firestore(), `memberships/${d.localId}_gplus`), { uid: d.localId, tenantId: "gplus", role, status: "active", districtScope: [], blocked: [] });
    }
    await setDoc(doc(c.firestore(), "articles/s1"), story);
    await setDoc(doc(c.firestore(), "articles/draft"), { ...story, status: "review" });
  });
});
afterAll(async () => {
  globalThis.fetch = realFetch;
  server?.close();
  await env?.cleanup();
});

it("gives a stable public key", async () => {
  const key = (await (await fetch(base)).json()).key;
  expect(Buffer.from(key, "base64url")).toHaveLength(65);
  expect((await (await fetch(base)).json()).key).toBe(key);
});
it("lets a guest save only their own, well-formed phone, and nobody list them", async () => {
  await assertSucceeds(setDoc(doc(guest(), `pushSubs/${idOf(URLS.dgp)}`), sub(URLS.dgp, { stateId: "west-bengal", districtId: "durgapur" })));
  await assertSucceeds(setDoc(doc(guest(), `pushSubs/${idOf(URLS.kol)}`), sub(URLS.kol)));
  await assertSucceeds(setDoc(doc(guest(), `pushSubs/${idOf(URLS.kol)}`), sub(URLS.kol, { stateId: "west-bengal", districtId: "kolkata" })));
  await assertSucceeds(setDoc(doc(guest(), `pushSubs/${idOf(URLS.all)}`), sub(URLS.all)));
  await assertSucceeds(setDoc(doc(guest(), `pushSubs/${idOf(URLS.dead)}`), sub(URLS.dead)));
  for (const bad of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://evilpush.apple.com/x"])
    await assertFails(setDoc(doc(guest(), `pushSubs/${idOf(bad)}`), sub(bad)));
  await assertFails(setDoc(doc(guest(), "pushSubs/other"), sub(URLS.dgp)));
  await assertFails(setDoc(doc(guest(), `pushSubs/${idOf(URLS.dgp)}`), sub(URLS.dgp, { name: "x" })));
  await assertFails(getDoc(doc(guest(), `pushSubs/${idOf(URLS.dgp)}`)));
  await assertFails(getDocs(query(collection(guest(), "pushSubs"), where("tenantId", "==", "gplus"))));
});
it("sends a live story once, to the right area, and only for an editor", async () => {
  expect((await push("", "s1")).status).toBe(401);
  expect((await push("rep", "s1")).status).toBe(403);
  expect((await push("adm", "draft")).status).toBe(404);
  expect(calls).toHaveLength(0);
  expect(await push("adm", "s1")).toMatchObject({ status: 200, sent: 2, failed: 1 });
  expect(calls.map((c) => c.endpoint).sort()).toEqual([URLS.dgp, URLS.all].sort());
  expect(calls[0].headers).toMatchObject({ "Content-Encoding": "aes128gcm", Authorization: expect.stringMatching(/^vapid t=/) });
  expect(openMessage(calls[0].body)).toMatchObject({ title: "BREAKING | G+ India News", body: "Bridge closed", url: "/news/s1" });
  expect(await push("adm", "s1")).toMatchObject({ status: 409, error: "already_sent" });
  expect(calls).toHaveLength(2);
  await env.withSecurityRulesDisabled(async (c) => expect((await getDoc(doc(c.firestore(), `pushSubs/${idOf(URLS.dead)}`))).exists()).toBe(false));
  await assertSucceeds(deleteDoc(doc(guest(), `pushSubs/${idOf(URLS.dgp)}`)));
});
