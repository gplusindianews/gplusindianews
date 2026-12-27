import "server-only";
import { getApps, initializeApp, applicationDefault, cert } from "firebase-admin/app";
import { getFirestore, Firestore } from "firebase-admin/firestore";
import { FeedVideo } from "./types";

export function slug(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "-");
}

// Only published Firestore documents are returned. An unavailable or empty
// database produces an empty feed instead of fabricated news.

let cached: Firestore | null | undefined;

function getDb(): Firestore | null {
  if (cached !== undefined) return cached;
  try {
    if (!getApps().length) {
      const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
      const projectId = process.env.FIREBASE_PROJECT_ID || "gplusindianews-95a4b";
      if (raw) initializeApp({ credential: cert(JSON.parse(raw)), projectId });
      else initializeApp({ credential: applicationDefault(), projectId });
    }
    cached = getFirestore();
  } catch {
    cached = null;
  }
  return cached;
}

function docToFeed(id: string, d: FirebaseFirestore.DocumentData): FeedVideo {
  return {
    id,
    headline: d.headline ?? "",
    creatorName: d.creatorName ?? "Reporter",
    creatorHandle: d.creatorHandle ?? "",
    districtId: d.districtId ?? "",
    districtName: d.districtName ?? d.districtId ?? "",
    state: d.state ?? "",
    category: d.category ?? "Civic",
    tags: Array.isArray(d.tags) ? d.tags : [],
    thumbnailUrl: d.thumbnailUrl ?? null,
    playbackUrl: d.playbackUrl ?? null,
    seed: id,
    place: d.place ?? d.districtName ?? d.districtId ?? "",
    date: d.publishedAt?.toDate?.().toLocaleDateString?.("en-IN", { day: "numeric", month: "short", year: "numeric" }) ?? "",
    // Structured data needs ISO 8601, not the display string above. Only set
    // when Firestore actually has a timestamp — never fabricated.
    publishedAtIso: d.publishedAt?.toDate?.().toISOString?.() ?? null,
    description: typeof d.description === "string" ? d.description : "",
    isLive: !!d.isLive,
  };
}

export async function getVideos(opts: {
  tenantId: string;
  districtId?: string;
  state?: string;
  category?: string;
  limit?: number;
}): Promise<FeedVideo[]> {
  const db = getDb();
  if (!db) return [];
  try {
    let q: FirebaseFirestore.Query = db
      .collection("videos")
      .where("tenantId", "==", opts.tenantId)
      .where("status", "==", "published");
    if (opts.districtId) q = q.where("districtId", "==", opts.districtId);
    q = q.orderBy("rankScore", "desc").limit(opts.limit ?? 24);
    const snap = await q.get();
    let items = snap.docs.map((s) => docToFeed(s.id, s.data()));
    if (opts.state) items = items.filter((v) => slug(v.state) === opts.state);
    if (opts.category) items = items.filter((v) => slug(v.category) === slug(opts.category!));
    return items;
  } catch {
    return [];
  }
}

export async function getVideo(id: string): Promise<FeedVideo | null> {
  const db = getDb();
  if (db) {
    try {
      const snap = await db.doc(`videos/${id}`).get();
      if (snap.exists && snap.get("status") === "published") return docToFeed(snap.id, snap.data()!);
    } catch {
      return null;
    }
  }
  return null;
}
