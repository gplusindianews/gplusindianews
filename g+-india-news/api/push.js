import { createECDH, createHash } from "node:crypto";
import { generateRequestDetails } from "web-push";
import { HttpError, NOW, ORIGIN, TENANT, firestore, post, send } from "../connector/core.js";
import { publicStory } from "../connector/pages.js";

const MAX_READERS = 5000;
const AT_ONCE = 50;

/** The push signing keys come from CONNECTOR_SECRET, so there is no extra key to set up. */
function keys() {
  const secret = process.env.CONNECTOR_SECRET ?? "";
  if (secret.length < 32) throw new HttpError(503, "server_error", "Notifications are not set up: CONNECTOR_SECRET is missing in Vercel.");
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(createHash("sha256").update(`gplus-push:${secret}`).digest());
  return { publicKey: pair.getPublicKey().toString("base64url"), privateKey: pair.getPrivateKey().toString("base64url").padStart(43, "A") };
}

const wants = (reader, story) =>
  story.kind !== "local" || !story.stateId || !reader.stateId
  || (reader.stateId === story.stateId && (!story.districtId || !reader.districtId || reader.districtId === story.districtId));

async function deliver(r, payload, vapidDetails) {
  const { endpoint, method, headers, body } = generateRequestDetails({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, { vapidDetails, TTL: 6 * 3600, urgency: "high" });
  return (await fetch(endpoint, { method, headers, body, redirect: "error", signal: AbortSignal.timeout(5000) })).status;
}

/** Sends one published story to readers' phones, once. firestore.rules decides who may. */
const alertReaders = post(async (req, res, body) => {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
  if (!token) throw new HttpError(401, "invalid_token", "Please sign in first.");
  const vapidDetails = { subject: ORIGIN, ...keys() };
  const story = await publicStory(String(body.story ?? ""));
  if (!story) throw new HttpError(404, "not_found", "Only a story that is live can be sent.");
  const db = firestore(token);
  const readers = (await db.list("pushSubs", [], undefined, MAX_READERS)).filter((r) => wants(r, story));
  if (!readers.length) return send(res, 200, { sent: 0, failed: 0 });
  try {
    // Written first and never twice, so a second click cannot alert everyone again.
    await db.commit([{ path: `pushSent/${story.id}`, create: true, data: { tenantId: TENANT, by: JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).user_id ?? "", at: NOW } }]);
  } catch (e) {
    if (e instanceof HttpError && e.status === 409) throw new HttpError(409, "already_sent", "This story was already sent to phones.");
    throw e;
  }
  const payload = JSON.stringify({ title: story.breaking ? "BREAKING | G+ India News" : "G+ India News", body: story.title, url: `/news/${story.id}`, tag: story.id, lang: story.language });
  const gone = [];
  let sent = 0;
  for (let i = 0; i < readers.length; i += AT_ONCE) {
    await Promise.all(readers.slice(i, i + AT_ONCE).map((r) =>
      deliver(r, payload, vapidDetails).then((status) => {
        if (status < 300) sent += 1;
        else if (status === 404 || status === 410) gone.push(r.id);
        else console.error("Push service answered", status);
      }, (e) => console.error("Push failed", e.message))));
  }
  // Phones that removed the app or switched notifications off.
  if (gone.length) await db.remove(gone.slice(0, 400).map((id) => `pushSubs/${id}`)).catch((e) => console.error(e));
  send(res, 200, { sent, failed: readers.length - sent });
});

export default async function handler(req, res) {
  if (req.method !== "GET") return alertReaders(req, res);
  try {
    send(res, 200, { key: keys().publicKey });
  } catch (e) {
    send(res, 503, { error: "server_error", error_description: e.message });
  }
}
