import { createHash, randomBytes } from "crypto";
import { readFileSync } from "fs";
import { AddressInfo } from "net";
import { Server, createServer } from "http";
import { resolve } from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RulesTestEnvironment, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { Timestamp, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

// The MCP connector in g+-india-news/api, against the real rules.
const PROJECT = "gplus-connector-test";
const APP = resolve(__dirname, "../../g+-india-news");
const T = "gplus";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const HEADLINE = "New library opens in Durgapur";
const SUMMARY = "The city library opens on Monday with a reading room for students.";

let env: RulesTestEnvironment;
let server: Server;
let base = "";
const people: Record<string, { uid: string; refreshToken: string }> = {};

const seed = (path: string, data: Record<string, unknown>) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), path), data));
const read = async (path: string) => {
  let data: any;
  await env.withSecurityRulesDisabled(async (c) => { data = (await getDoc(doc(c.firestore(), path))).data(); });
  return data;
};
const member = (name: string, role: string, position: string, blocked: string[] = []) =>
  seed(`memberships/${people[name].uid}_${T}`, { uid: people[name].uid, tenantId: T, role, position, status: "active", blocked });

const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
  const form = body instanceof URLSearchParams;
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json", ...headers }, body: form ? body : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
};

async function begin() {
  const verifier = randomBytes(32).toString("base64url");
  const { client_id } = (await post("/api/oauth/register", { redirect_uris: [CALLBACK], client_name: "Claude" })).body;
  const params = { response_type: "code", client_id, redirect_uri: CALLBACK, state: "s1", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" };
  return { verifier, client_id, params };
}
const exchange = (code: string, client_id: string, code_verifier: string, redirect_uri = CALLBACK) =>
  post("/api/oauth/token", new URLSearchParams({ grant_type: "authorization_code", code, client_id, code_verifier, redirect_uri }));
async function connect(name: string) {
  const { verifier, client_id, params } = await begin();
  const grant = await post("/api/oauth/grant", { params, refreshToken: people[name].refreshToken, allow: true });
  const code = new URL(grant.body.redirect).searchParams.get("code")!;
  return { client_id, ...(await exchange(code, client_id, verifier)).body } as { client_id: string; access_token: string; refresh_token: string };
}
const rpc = (token: string, method: string, params?: unknown) => post("/api/mcp", { jsonrpc: "2.0", id: 1, method, params }, { Authorization: `Bearer ${token}` });
const call = async (token: string, name: string, args: unknown = {}) => {
  const { body } = await rpc(token, "tools/call", { name, arguments: args });
  const text = body.result.content[0].text as string;
  return body.result.isError ? { error: text } : JSON.parse(text);
};
const story = (over = {}) => ({ kind: "local", title: HEADLINE, summary: SUMMARY, body: "Text.", category: "Civic", state: "West Bengal", district: "Durgapur", ...over });

beforeAll(async () => {
  Object.assign(process.env, { CONNECTOR_SECRET: "x".repeat(40), VITE_FIREBASE_PROJECT_ID: PROJECT, FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099", FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080" });
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8") } });
  await env.clearFirestore();
  const routes: Record<string, (q: unknown, s: unknown) => unknown> = {};
  for (const path of ["/api/mcp", "/api/oauth/register", "/api/oauth/grant", "/api/oauth/token"]) routes[path] = (await import(`${APP}${path}.js`)).default;
  server = createServer((q, s) => void routes[q.url!](q, s));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const name of ["ai", "gone", "boss", "chief"]) {
    const r = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `${name}-${Date.now()}@c.in`, password: "secret1", returnSecureToken: true }) });
    const d = (await r.json()) as { localId: string; refreshToken: string };
    people[name] = { uid: d.localId, refreshToken: d.refreshToken };
  }
  await member("ai", "admin", "ai_owner");
  await member("gone", "admin", "ai_owner");
  await member("boss", "superadmin", "");
  await member("chief", "admin", "");
});
afterAll(async () => {
  server?.close();
  await env?.cleanup();
});

describe("connecting", () => {
  it("registers Claude and ChatGPT only", async () => {
    const reg = async (...redirect_uris: string[]) => (await post("/api/oauth/register", { redirect_uris })).status;
    expect(await reg(CALLBACK)).toBe(201);
    expect(await reg("https://chatgpt.com/connector/oauth/abc_1-2")).toBe(201);
    for (const uri of ["https://evil.example/cb", "https://claude.ai.evil.example/api/mcp/auth_callback", `${CALLBACK}?x=1`, "http://claude.ai/api/mcp/auth_callback", "https://chatgpt.com/connector/oauth/../../x"]) expect(await reg(uri)).toBe(400);
    const mixed = (await post("/api/oauth/register", { redirect_uris: [CALLBACK, "https://evil.example/cb"] })).body;
    expect(mixed.redirect_uris).toEqual([CALLBACK]);
    const { params } = await begin();
    const r = await post("/api/oauth/grant", { params: { ...params, client_id: mixed.client_id, redirect_uri: "https://evil.example/cb" }, refreshToken: people.ai.refreshToken, allow: true });
    expect([r.status, r.body.error]).toEqual([400, "invalid_request"]);
  });
  it("refuses staff who are neither a Super Admin nor an AI account", async () => {
    const { params } = await begin();
    const r = await post("/api/oauth/grant", { params, refreshToken: people.chief.refreshToken, allow: true });
    expect([r.status, r.body.error]).toEqual([403, "access_denied"]);
  });
  it("lets a Super Admin connect, within the connector's own limits", async () => {
    const { params } = await begin();
    expect((await post("/api/oauth/grant", { params, refreshToken: people.boss.refreshToken })).body).toMatchObject({ owner: true, blocked: [] });
    const { access_token } = await connect("boss");
    const made = await call(access_token, "create_story", story({ title: "Bridge gets new lights" }));
    expect(await call(access_token, "publish_story", { story_id: made.id })).toMatchObject({ status: "published" });
    expect(await read(`articles/${made.id}`)).toMatchObject({ aiAssisted: true, authorId: people.boss.uid });
    const grave = await call(access_token, "create_story", story({ title: "Man arrested after market fire" }));
    expect((await call(access_token, "publish_story", { story_id: grave.id })).error).toContain("person");
  });
  it("shows the account first and gives no code until allowed", async () => {
    const { params } = await begin();
    const r = await post("/api/oauth/grant", { params, refreshToken: people.ai.refreshToken });
    expect(r.body).toMatchObject({ service: "Claude", blocked: [] });
    expect(r.body.redirect).toBeUndefined();
  });
  it("refuses a wrong verifier, client, address or a changed code", async () => {
    const { verifier, client_id, params } = await begin();
    const g = await post("/api/oauth/grant", { params, refreshToken: people.ai.refreshToken, allow: true });
    const to = new URL(g.body.redirect);
    const code = to.searchParams.get("code")!;
    expect(to.searchParams.get("state")).toBe("s1");
    expect((await exchange(code, client_id, "wrong")).status).toBe(400);
    expect((await exchange(code, "other", verifier)).status).toBe(400);
    expect((await exchange(code, client_id, verifier, "https://claude.com/api/mcp/auth_callback")).status).toBe(400);
    expect((await exchange(`A${code.slice(1)}B`, client_id, verifier)).status).toBe(400);
    expect((await exchange(code, client_id, verifier)).status).toBe(200);
  });
  it("tokens hide the Google sign-in and work only for their own purpose", async () => {
    const t = await connect("ai");
    expect(Buffer.from(t.access_token, "base64url").toString("latin1")).not.toContain(people.ai.uid);
    expect((await rpc(t.refresh_token, "tools/list")).status).toBe(401);
    const none = await post("/api/mcp", {});
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource");
    const again = await post("/api/oauth/token", new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: t.client_id }));
    expect((await rpc(again.body.access_token, "ping")).status).toBe(200);
  });
  it("speaks MCP", async () => {
    const { access_token } = await connect("ai");
    expect((await rpc(access_token, "initialize", { protocolVersion: "2025-06-18" })).body.result.protocolVersion).toBe("2025-06-18");
    expect((await post("/api/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, { Authorization: `Bearer ${access_token}` })).status).toBe(202);
    const { tools } = (await rpc(access_token, "tools/list")).body.result;
    expect(tools.length).toBeGreaterThan(15);
    expect((await call(access_token, "toString")).error).toBe("Unknown tool.");
  });
  it("stops at once when the position is taken away", async () => {
    const t = await connect("gone");
    await member("gone", "viewer", "");
    expect((await call(t.access_token, "list_stories")).error).toContain("cannot connect");
    expect((await post("/api/oauth/token", new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: t.client_id }))).body.error).toBe("invalid_grant");
  });
});

describe("working in the newsroom", () => {
  let token = "";
  beforeAll(async () => { token = (await connect("ai")).access_token; });

  it("writes, edits, publishes, corrects and withdraws, with audit and revisions", async () => {
    const made = await call(token, "create_story", story());
    expect(made).toMatchObject({ status: "review", public: false });
    expect(await read(`articles/${made.id}`)).toMatchObject({ aiAssisted: true, districtId: "durgapur", stateId: "west-bengal", authorId: people.ai.uid, revision: 1 });
    expect(await call(token, "edit_story", { story_id: made.id, body: "Better text." })).toMatchObject({ status: "review" });
    expect(await call(token, "publish_story", { story_id: made.id })).toMatchObject({ status: "published" });
    const live = await read(`articles/${made.id}`);
    expect(live.publishAt.toMillis()).toBeLessThan(Date.now());
    expect((await getDoc(doc(env.unauthenticatedContext().firestore(), `articles/${made.id}`))).exists()).toBe(true);
    expect((await call(token, "edit_story", { story_id: made.id, body: "x" })).error).toContain("live");
    expect(await call(token, "correct_live_story", { story_id: made.id, correction_note: "The day was wrong.", body: "Right text." })).toMatchObject({ status: "published" });
    expect(await call(token, "withdraw_story", { story_id: made.id })).toMatchObject({ status: "withdrawn" });
    expect(await read(`articles/${made.id}`)).toMatchObject({ body: "Right text.", revision: 5, status: "withdrawn" });
    expect((await read(`articles/${made.id}/revisions/4`)).body).toBe("Right text.");
    const log = await call(token, "read_audit_log");
    expect(log.entries[0]).toMatchObject({ action: "story.withdrawn", item: made.id });
    expect(log.entries[0].by).toContain("via Claude");
    expect((await call(token, "search", { query: "library durgapur" })).results[0].id).toBe(made.id);
  });
  it("schedules", async () => {
    const { id } = await call(token, "create_story", story({ title: "Park opens next week" }));
    expect((await call(token, "publish_story", { story_id: id, publish_at: "2020-01-01T00:00:00Z" })).error).toContain("future");
    expect(await call(token, "publish_story", { story_id: id, publish_at: new Date(Date.now() + 3_600_000).toISOString() })).toMatchObject({ status: "scheduled" });
  });
  it("never publishes a sensitive story, not even one written by a person", async () => {
    const mine = await call(token, "create_story", story({ title: "Man arrested after market fire" }));
    expect((await call(token, "publish_story", { story_id: mine.id })).error).toContain("person");
    await seed("articles/human", { tenantId: T, kind: "local", status: "review", title: "Court gives verdict in land case", summary: SUMMARY, body: "b", language: "en", stateId: "", districtId: "", sources: [], corrections: [], authorId: "rep", updatedBy: "rep", revision: 1, auditId: "s", publishAt: null, updatedAt: Timestamp.now() });
    expect((await call(token, "publish_story", { story_id: "human" })).error).toContain("person");
  });
  it("keeps global stories behind the switch and real sources", async () => {
    const world = story({ kind: "global", title: "Nations agree ocean treaty", state: undefined, district: undefined, country: "United States", region: "Americas" });
    expect((await call(token, "create_story", world)).error).toContain("source");
    expect((await call(token, "create_story", { ...world, source_urls: ["https://news.google.com/x"] })).error).toContain("original publisher");
    const { id } = await call(token, "create_story", { ...world, source_urls: ["https://www.un.org/a"] });
    expect((await call(token, "publish_story", { story_id: id })).error).toContain("Not allowed");
    await call(token, "update_site_settings", { global_enabled: true });
    expect(await call(token, "publish_story", { story_id: id })).toMatchObject({ status: "published" });
  });
  it("handles videos, complaints, ads and finance", async () => {
    const v = await call(token, "add_video", { headline: "Road repaired", video_url: "https://v.example/a.mp4", district: "Durgapur", category: "Civic" });
    expect(v.status).toBe("pending");
    expect((await call(token, "list_videos")).videos).toHaveLength(1);
    expect(await call(token, "review_video", { video_id: v.id, decision: "publish" })).toMatchObject({ status: "published" });
    await seed("complaints/c1", { tenantId: T, kind: "report", message: "Wrong name in story", status: "open", articleId: "", createdAt: Timestamp.now() });
    expect(await call(token, "update_complaint", { complaint_id: "c1", status: "resolved", resolution: "Fixed" })).toMatchObject({ status: "resolved" });
    await seed("adBookings/b1", { tenantId: T, uid: "adv", name: "Shop", headline: "Sale", url: "https://shop.example", cta: "Visit", stateId: "", districtId: "", start: "2026-12-01", end: "2027-12-31", status: "requested", dailyBudget: 500, createdAt: Timestamp.now() });
    expect(await call(token, "decide_ad_booking", { booking_id: "b1", decision: "approve" })).toMatchObject({ status: "approved" });
    expect((await read("ads/b1")).status).toBe("active");
    await seed("payouts/p1", { tenantId: T, payee: "R", reason: "x", amount: 50000, status: "pending", createdAt: Timestamp.now() });
    expect((await call(token, "finance_summary")).payouts[0]).toMatchObject({ amount: 500 });
    expect((await call(token, "list_staff")).staff.length).toBeGreaterThan(1);
    expect((await call(token, "newsroom_overview")).waiting.ad_requests).toBe(0);
  });
  it("explains bad input and refuses odd ids", async () => {
    expect((await call(token, "create_story", story({ district: "Atlantis" }))).error).toContain("Bankura");
    expect((await call(token, "create_story", story({ image_url: "http://x" }))).error).toContain("https://");
    expect((await call(token, "get_story", { story_id: "a/revisions/1" })).error).toContain("valid");
  });
  it("obeys blocks set by a Super Admin at once", async () => {
    const { id } = await call(token, "create_story", story({ title: "Bus stop gets a roof" }));
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), `memberships/${people.ai.uid}_${T}`), { blocked: ["review", "finance", "settings", "staff", "write", "videos", "ads", "compliance"] }));
    for (const [name, args] of [["publish_story", { story_id: id }], ["finance_summary", {}], ["update_site_settings", { global_enabled: false }], ["list_staff", {}], ["create_story", story()], ["read_audit_log", {}], ["list_ad_bookings", {}],
      ["add_video", { headline: "Road repaired", video_url: "https://v.example/a.mp4", district: "Durgapur", category: "Civic" }]] as const) {
      expect((await call(token, name, args)).error, name).toMatch(/Not allowed|blocked/);
    }
    expect((await call(token, "newsroom_overview")).blocked_areas).toContain("finance");
  });
});
