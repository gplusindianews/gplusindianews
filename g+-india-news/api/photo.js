import { HttpError, firestore } from "../connector/core.js";

// /photo/<id>.jpg, see the rewrites in vercel.json. Photos never change.
export default async function handler(req, res) {
  const answer = (status, type, cache, body) => {
    res.statusCode = status;
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", cache);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(req.method === "HEAD" ? undefined : body);
  };
  if (req.method !== "GET" && req.method !== "HEAD") return answer(405, "text/plain", "no-store", "");
  const id = String(new URL(req.url, "http://x").searchParams.get("id") ?? req.query?.id ?? "").replace(/\.jpg$/, "");
  try {
    const photo = /^\w{1,40}$/.test(id) ? await firestore(null).get(`photos/${id}`) : null;
    const data = Buffer.from(photo?.data ?? "", "base64");
    if (data[0] !== 0xff || data[1] !== 0xd8) return answer(404, "text/plain", "public, max-age=0, s-maxage=30", "Not found");
    answer(200, "image/jpeg", "public, max-age=86400, s-maxage=86400", data);
  } catch (e) {
    if (e instanceof HttpError && e.status === 403) return answer(404, "text/plain", "no-store", "Not found");
    console.error(e);
    answer(503, "text/plain", "no-store", "");
  }
}
