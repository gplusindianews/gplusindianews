// Shared by the functions in api/. No dependencies: Firebase is called over
// REST with the connected person's own sign-in, so firestore.rules decides
// what they may do here exactly as it does in the app.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export const ORIGIN = "https://gplusindianews.vercel.app"; // also in public/.well-known
export const TENANT = process.env.VITE_DEFAULT_TENANT || "gplus";
const PROJECT = process.env.VITE_FIREBASE_PROJECT_ID || "gplusindianews-95a4b";
const API_KEY = process.env.VITE_FIREBASE_API_KEY || "AIzaSyCIXJC1ZP8z25vfbBtdZsIpl_c-VoV7V80"; // public web key
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const dbHost = process.env.FIRESTORE_EMULATOR_HOST;
const TOKEN_URL = `${authHost ? `http://${authHost}/` : "https://"}securetoken.googleapis.com/v1/token?key=${API_KEY}`;
const DOCS = `projects/${PROJECT}/databases/(default)/documents`;
const DB = `${dbHost ? `http://${dbHost}` : "https://firestore.googleapis.com"}/v1/${DOCS}`;

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---- Sealed values: nothing is stored on the server ----

function key() {
  const secret = process.env.CONNECTOR_SECRET ?? "";
  if (secret.length < 32) throw new HttpError(503, "server_error", "The connector is not set up: add CONNECTOR_SECRET (at least 32 characters) in Vercel, then redeploy.");
  return createHash("sha256").update(`gplus-connector:${secret}`).digest();
}
/** Encrypts `data` for one purpose. It cannot be read, changed, or used for another purpose. */
export function seal(kind, data) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv).setAAD(Buffer.from(kind));
  const body = Buffer.concat([c.update(JSON.stringify(data)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}
export function unseal(kind, text) {
  const k = key();
  try {
    const raw = Buffer.from(String(text), "base64url");
    if (raw.length < 29) return null;
    const d = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(kind)).setAuthTag(raw.subarray(12, 28));
    const data = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString());
    return data.exp && data.exp < Date.now() ? null : data;
  } catch {
    return null;
  }
}
export const sha256url = (text) => createHash("sha256").update(text).digest("base64url");

// ---- HTTP ----

export async function readBody(req) {
  const given = req.body; // Vercel parses it; plain Node does not
  if (given !== undefined && typeof given !== "string" && !Buffer.isBuffer(given)) return given ?? {};
  let text = given === undefined ? "" : String(given);
  if (given === undefined) for await (const part of req) if ((text += part).length > 1_000_000) throw new HttpError(413, "invalid_request", "Too large.");
  if (!text) return {};
  if (/x-www-form-urlencoded/.test(req.headers["content-type"] ?? "")) return Object.fromEntries(new URLSearchParams(text));
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_request", "The request body is not valid JSON.");
  }
}
export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (body === undefined) return res.end();
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
/** POST only, with OAuth-shaped errors. */
export const post = (work) => async (req, res) => {
  if (req.method !== "POST") return send(res, 405, { error: "invalid_request" }, { Allow: "POST" });
  try {
    await work(req, res, await readBody(req));
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    const known = e instanceof HttpError;
    send(res, known ? e.status : 500, { error: known ? e.code : "server_error", error_description: known ? e.message : "Something went wrong." });
  }
};

// ---- OAuth clients ----

// Only these two services may receive a sign-in, whatever a client asks for.
const CALLBACKS = [
  ["Claude", /^https:\/\/claude\.(ai|com)\/api\/mcp\/auth_callback$/],
  ["ChatGPT", /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]+)$/],
];
export const serviceFor = (uri) => CALLBACKS.find(([, shape]) => shape.test(String(uri)))?.[0] ?? null;

export function checkAuthorize(p) {
  const client = unseal("client", p?.client_id);
  if (!client) throw new HttpError(400, "invalid_client", "This connection request is not valid. Start again from Claude or ChatGPT.");
  const service = serviceFor(p.redirect_uri);
  if (!service || !client.uris.includes(p.redirect_uri)) throw new HttpError(400, "invalid_request", "The return address is not allowed.");
  if (p.response_type !== "code" || p.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(p.code_challenge ?? "")) throw new HttpError(400, "invalid_request", "The connection request is incomplete.");
  return service;
}

// ---- Firebase ----

/** A fresh Firebase sign-in from a refresh token. */
export async function refreshSignIn(refreshToken) {
  const r = await fetch(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: `${ORIGIN}/` },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: String(refreshToken) }),
  });
  if (!r.ok) {
    if (r.status >= 500 || r.status === 429) throw new HttpError(503, "temporarily_unavailable", "Google sign-in is busy. Try again.");
    throw new HttpError(400, "invalid_grant", "The sign-in has ended. Connect again.");
  }
  const d = await r.json();
  const claims = JSON.parse(Buffer.from(d.id_token.split(".")[1], "base64url").toString());
  return { idToken: d.id_token, refreshToken: d.refresh_token, uid: d.user_id, name: claims.name || claims.email || d.user_id, email: claims.email ?? "", exp: claims.exp * 1000 };
}

export const NOW = Symbol("server time");
const enc = (v) =>
  v === null || v === undefined ? { nullValue: null }
  : v instanceof Date ? { timestampValue: v.toISOString() }
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
  : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === "object" ? { mapValue: { fields: fields(v) } }
  : { stringValue: String(v) };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
const dec = (v) =>
  "integerValue" in v ? Number(v.integerValue)
  : "arrayValue" in v ? (v.arrayValue.values ?? []).map(dec)
  : "mapValue" in v ? plain(v.mapValue.fields)
  : "nullValue" in v ? null
  : Object.values(v)[0];
const plain = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, dec(v)]));
const row = (d) => ({ id: d.name.split("/").pop(), ...plain(d.fields) });
export const newId = () => randomBytes(15).toString("base64url").replace(/[-_]/g, "x");

/** Firestore as one signed-in person, or signed out with null. */
export function firestore(idToken) {
  const call = async (path, body) => {
    const r = await fetch(DB + path, { method: body ? "POST" : "GET", headers: { ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}), "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.ok) return r.json();
    const detail = await r.text();
    if (r.status === 404) return null;
    if (r.status === 403) throw new HttpError(403, "denied", "Not allowed. This area may be blocked for the AI account, or someone changed the item first: read it again and retry.");
    if (r.status === 401) throw new HttpError(401, "invalid_token", "The sign-in has expired.");
    if (r.status === 409) throw new HttpError(409, "conflict", "Someone changed this at the same moment. Read it again and retry.");
    console.error("Firestore", r.status, detail.slice(0, 500));
    throw new HttpError(502, "database", "The database did not answer. Try again in a minute.");
  };
  return {
    get: async (path) => {
      const d = await call(`/${path}`);
      return d && row(d);
    },
    /** where: [field, op, value][] ; order: [field, "DESCENDING"] */
    list: async (table, where = [], order, limit = 50) => {
      const filters = [["tenantId", "EQUAL", TENANT], ...where].map(([f, op, v]) => ({ fieldFilter: { field: { fieldPath: f }, op, value: enc(v) } }));
      const found = await call(":runQuery", { structuredQuery: {
        from: [{ collectionId: table }], where: { compositeFilter: { op: "AND", filters } }, limit,
        ...(order ? { orderBy: [{ field: { fieldPath: order[0] }, direction: order[1] }] } : {}),
      } });
      return found.filter((x) => x.document).map((x) => row(x.document));
    },
    remove: (paths) => call(":commit", { writes: paths.map((path) => ({ delete: `${DOCS}/${path}` })) }),
    /** All or nothing. Each write: { path, data, create? }. NOW becomes the server's time. */
    commit: (writes) => call(":commit", { writes: writes.map(({ path, data, create, merge }) => {
      const set = Object.entries(data).filter(([, v]) => v !== NOW && v !== undefined);
      return {
        update: { name: `${DOCS}/${path}`, fields: fields(Object.fromEntries(set)) },
        ...(create ? {} : { updateMask: { fieldPaths: set.map(([k]) => k) } }),
        ...(merge ? {} : { currentDocument: { exists: !create } }),
        updateTransforms: Object.entries(data).filter(([, v]) => v === NOW).map(([fieldPath]) => ({ fieldPath, setToServerValue: "REQUEST_TIME" })),
      };
    }) }),
  };
}

/** An AI account, where a Super Admin's blocks apply, or a Super Admin's own account, which has none. */
export async function aiAccess(db, uid) {
  let m = null;
  try {
    m = await db.get(`memberships/${uid}_${TENANT}`);
  } catch (e) {
    if (e.status !== 403) throw e; // the rules refuse the read when there is no entry
  }
  const owner = m?.role === "superadmin";
  if (!m || m.status !== "active" || (!owner && m.position !== "ai_owner")) {
    throw new HttpError(403, "access_denied", "This account cannot connect. Use a Super Admin account, or one that a Super Admin has given the position \"AI assistant with owner access\" in Newsroom, Staff.");
  }
  return { owner, blocked: owner ? [] : m.blocked ?? [] };
}
