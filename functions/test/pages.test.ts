import { readFileSync } from "fs";
import { Server, createServer } from "http";
import { AddressInfo } from "net";
import { resolve } from "path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RulesTestEnvironment, assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { Bytes, Timestamp, deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";

// Public story pages and sitemaps in g+-india-news/api, signed out, against the real rules.
const PROJECT = "gplus-pages-test";
const APP = resolve(__dirname, "../../g+-india-news");
const SITE = "https://gplusindianews.vercel.app";
let env: RulesTestEnvironment;
let server: Server;
let base = "";
const get = async (path: string, method = "GET") => {
  const r = await fetch(base + path, { method });
  return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), text: await r.text() };
};
const seed = (id: string, over: Record<string, unknown> = {}) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), `articles/${id}`), {
  tenantId: "gplus", kind: "local", status: "published", title: `Story ${id}`, summary: "A plain summary.", body: "One.\n\nTwo.", language: "en", category: "Civic", stateId: "", districtId: "", imageUrl: "",
  sources: [], corrections: [], authorId: "u", authorName: "Asha Roy via Claude", aiAssisted: true, revision: 1, publishAt: Timestamp.fromMillis(Date.now() - 60_000), updatedAt: Timestamp.now(), ...over,
}));

beforeAll(async () => {
  Object.assign(process.env, { VITE_FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080" });
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8") } });
  await env.clearFirestore();
  const news = (await import(`${APP}/api/news.js`)).default;
  const map = (await import(`${APP}/api/sitemap.js`)).default;
  const photo = (await import(`${APP}/api/photo.js`)).default;
  server = createServer((q, s) => void (q.url!.startsWith("/api/news") ? news : q.url!.startsWith("/api/photo") ? photo : map)(q, s));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await seed("live1", { title: `Mayor's "big" $& plan </script><script>alert(1)</script>`, body: "<img src=x onerror=alert(1)>", sources: [{ name: "PIB", url: "https://pib.gov.in/a" }, { name: "bad", url: "javascript:alert(1)" }] });
  await seed("photo1", { title: "पार्क खुला", language: "hi", imageUrl: "https://img.example/a.jpg" });
  await seed("old1", { publishAt: Timestamp.fromMillis(Date.now() - 5 * 86_400_000) });
  await seed("draft1", { status: "review" });
  await seed("later1", { publishAt: Timestamp.fromMillis(Date.now() + 3_600_000) });
});
afterAll(async () => {
  server?.close();
  await env?.cleanup();
});

it("gives a story its own headline, card and text, with everything escaped", async () => {
  const r = await get("/api/news?id=live1");
  expect([r.status, r.type]).toEqual([200, "text/html; charset=utf-8"]);
  expect(r.cache).toContain("s-maxage=60");
  expect(r.text).toContain("<title>Mayor&#39;s &quot;big&quot; $&amp; plan");
  expect(r.text).toContain(`<link rel="canonical" href="${SITE}/news/live1" />`);
  expect(r.text).toContain(`property="og:image" content="${SITE}/og.png"`);
  expect(r.text.match(/property="og:title"/g)).toHaveLength(1);
  expect(r.text.match(/<title>/g)).toHaveLength(1);
  expect(r.text).not.toMatch(/<script>alert|<img src=x|href="javascript:/);
  const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(r.text)![1]);
  expect(data).toMatchObject({ "@type": "NewsArticle", author: { name: "Asha Roy" } });
  expect(r.text).toContain('<a href="/news/old1">');
  expect(r.text).not.toMatch(/draft1|later1/);
});
it("uses the story's photo and language", async () => {
  const r = await get("/api/news?id=photo1");
  expect(r.text).toContain('property="og:image" content="https://img.example/a.jpg"');
  expect(r.text).toContain('<html lang="hi"');
});
it("does not show unpublished, scheduled or unknown stories", async () => {
  for (const id of ["draft1", "later1", "nothing", "..%2Fx", ""]) {
    const r = await get(`/api/news?id=${id}`);
    expect(r.status, id).toBe(404);
    expect(r.text).toContain("noindex");
  }
});
it("lists public stories in the sitemaps, recent ones for Google News", async () => {
  const all = await get("/api/sitemap");
  expect(all.type).toContain("application/xml");
  for (const id of ["live1", "photo1", "old1"]) expect(all.text).toContain(`${SITE}/news/${id}<`);
  expect(all.text).not.toMatch(/draft1|later1/);
  const news = (await get("/api/sitemap?news=1")).text;
  expect(news).toContain("<news:title>पार्क खुला</news:title>");
  expect(news).not.toContain("old1");
  expect((await get("/api/sitemap", "HEAD")).text).toBe("");
  expect((await get("/api/sitemap", "POST")).status).toBe(405);
});
it("stores photos from staff only and serves them as JPEG", async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    for (const [uid, role, blocked] of [["rep", "reporter", []], ["off", "reporter", ["write"]], ["adm", "admin", []], ["view", "viewer", []]] as const)
      await setDoc(doc(c.firestore(), `memberships/${uid}_gplus`), { uid, tenantId: "gplus", role, status: "active", districtScope: [], blocked });
  });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  const put = (uid: string, id: string, over = {}) => setDoc(doc(env.authenticatedContext(uid).firestore(), `photos/${id}`), { tenantId: "gplus", by: uid, createdAt: serverTimestamp(), data: Bytes.fromUint8Array(jpeg), ...over });
  await assertSucceeds(put("rep", "p1"));
  await assertFails(put("rep", "p1")); // never replaced
  await assertFails(put("off", "p2"));
  await assertFails(put("view", "p2"));
  await assertFails(put("rep", "p2", { by: "adm" }));
  await assertFails(put("rep", "p2", { data: Bytes.fromUint8Array(new Uint8Array(400_001)) }));
  const r = await fetch(`${base}/api/photo?id=p1.jpg`);
  expect([r.status, r.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
  expect(new Uint8Array(await r.arrayBuffer())).toEqual(jpeg);
  await assertSucceeds(put("rep", "html", { data: Bytes.fromUint8Array(new TextEncoder().encode("<script>")) }));
  for (const id of ["html", "none", "a/b"]) expect((await get(`/api/photo?id=${encodeURIComponent(id)}`)).status).toBe(404);
  await assertFails(deleteDoc(doc(env.authenticatedContext("rep").firestore(), "photos/p1")));
  await assertSucceeds(deleteDoc(doc(env.authenticatedContext("adm").firestore(), "photos/p1")));
});
