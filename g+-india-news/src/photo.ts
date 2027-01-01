import { Bytes, addDoc, collection, serverTimestamp } from "firebase/firestore";
import { DEFAULT_TENANT, auth, db } from "./firebase";

// Story photos live in Firestore, because Firebase Storage needs the paid plan.
// The site serves them at /photo/<id>.jpg (api/photo.js).
const SITE = "https://gplusindianews.vercel.app";
const MAX_BYTES = 300_000; // also what WhatsApp accepts for a link preview

/** A smaller JPEG. Redrawing also drops hidden data such as the GPS position. */
async function shrink(file: File): Promise<Uint8Array> {
  const source = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = source;
    await img.decode().catch(() => { throw new Error("This file could not be opened as a photo. Use a JPG or PNG."); });
    for (const [side, quality] of [[1280, 0.82], [1280, 0.68], [1080, 0.62], [900, 0.55], [700, 0.5]]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const pen = canvas.getContext("2d")!;
      pen.fillStyle = "#fff"; // a transparent PNG would turn black
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
      if (blob && blob.size <= MAX_BYTES) return new Uint8Array(await blob.arrayBuffer());
    }
    throw new Error("This photo could not be made small enough. Try another one.");
  } finally {
    URL.revokeObjectURL(source);
  }
}

/** Stores the photo and returns its public link. */
export async function uploadPhoto(file: File): Promise<string> {
  if (!db || !auth?.currentUser) throw new Error("Please sign in first.");
  const data = Bytes.fromUint8Array(await shrink(file));
  try {
    const saved = await addDoc(collection(db, "photos"), { tenantId: DEFAULT_TENANT, by: auth.currentUser.uid, createdAt: serverTimestamp(), data });
    return `${SITE}/photo/${saved.id}.jpg`;
  } catch (e) {
    if ((e as { code?: string }).code === "permission-denied") throw new Error("Photo upload is not allowed for this account, or the new database rules are not published yet.");
    throw e;
  }
}
