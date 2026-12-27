import {
  GoogleAuthProvider,
  browserLocalPersistence,
  deleteUser,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from "firebase/auth";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit as firestoreLimit, orderBy, query, type QueryConstraint, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore";
import { auth, db, firebaseEnabled, DEFAULT_TENANT } from "./firebase";
import type { SponsoredAd } from "./adConfig";

export { firebaseEnabled, DEFAULT_TENANT };
export type { User };

// ---- Auth ----

async function ensureUserProfile(user: User): Promise<void> {
  if (!db) return;
  try {
    const userRef = doc(db, "users", user.uid);
    const existing = await getDoc(userRef);
    if (!existing.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email ?? "",
        displayName: user.displayName ?? user.email?.split("@")[0] ?? "Reader",
        photoURL: user.photoURL ?? null,
        role: "viewer",
        isAdmin: false,
        defaultTenantId: DEFAULT_TENANT,
        createdAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.warn("Unable to create your Firestore user profile", error);
  }
}

// Restoring a session is asynchronous: Firebase reads it out of IndexedDB and,
// after a redirect sign-in, has to consume the redirect result first. Until
// that settles the app must not conclude the reader is signed out — otherwise
// tapping Profile straight after a Google redirect drops them back on the
// sign-in screen even though they just signed in.
const PENDING_SIGN_IN = "gplus:pendingSignIn";

let restoreError = "";

// True once, right after a redirect sign-in brought the reader back.
export function consumeRedirectSignIn(): boolean {
  try {
    const pending = sessionStorage.getItem(PENDING_SIGN_IN) === "1";
    if (pending) sessionStorage.removeItem(PENDING_SIGN_IN);
    return pending;
  } catch {
    return false;
  }
}

export function getAuthRestoreError(): string {
  return restoreError;
}

export const authReady: Promise<User | null> = (async () => {
  if (!auth) return null;

  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch (error) {
    console.warn("Browser storage for the session is unavailable", error);
    restoreError = "This browser is blocking site storage, so you cannot stay signed in. Turn off private browsing or allow cookies for this site.";
  }

  try {
    const result = await getRedirectResult(auth);
    if (result?.user) await ensureUserProfile(result.user);
  } catch (error) {
    console.warn("Google redirect sign-in failed", error);
    restoreError = error instanceof Error ? error.message : "Google sign-in did not complete.";
  }

  return new Promise<User | null>((resolve) => {
    const stop = onAuthStateChanged(auth!, (user) => {
      stop();
      resolve(user);
    });
  });
})();

export function onAuthChange(cb: (user: User | null) => void): () => void {
  if (!auth) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (user) => {
    cb(user);
    if (user) void ensureUserProfile(user);
  });
}

export async function signInWithGoogle(): Promise<User | null> {
  if (!auth) throw new Error("Firebase authentication is not configured.");

  await authReady; // persistence is set during bootstrap
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const result = await signInWithPopup(auth, provider);
    void ensureUserProfile(result.user);
    return result.user;
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      // The redirect reloads the page, which resets the app to the portal.
      // Leave a marker so the app can put the reader back where they were
      // heading instead of dropping them on the home page.
      try {
        sessionStorage.setItem(PENDING_SIGN_IN, "1");
      } catch {
        /* storage may be blocked; the redirect still works */
      }
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  }
}

const ROLES = ["viewer", "reporter", "moderator", "admin", "superadmin"] as const;
export type AccountRole = (typeof ROLES)[number];

function asRole(value: unknown): AccountRole | null {
  return ROLES.includes(value as AccountRole) ? (value as AccountRole) : null;
}

/**
 * The membership is the source of truth, with the user document as a fallback.
 * Both reads get their own try/catch on purpose: reading a membership that does
 * not exist is *denied*, not empty — the rule dereferences `resource.data.uid`,
 * which has nothing to dereference. Sharing one try block meant that denial
 * skipped the fallback entirely and every account came back as a viewer.
 */
export async function getCurrentUserRole(): Promise<AccountRole> {
  if (!auth?.currentUser || !db) return "viewer";
  const uid = auth.currentUser.uid;

  try {
    const membership = await getDoc(doc(db, "memberships", `${uid}_${DEFAULT_TENANT}`));
    const role = asRole(membership.data()?.role);
    if (role && membership.data()?.status === "active") return role;
  } catch (error) {
    console.warn("Unable to read your membership; falling back to your profile role", error);
  }

  try {
    const profile = await getDoc(doc(db, "users", uid));
    return asRole(profile.data()?.role) ?? "viewer";
  } catch (error) {
    console.warn("Unable to load account role", error);
    return "viewer";
  }
}

export async function signOutUser(): Promise<void> {
  if (auth) await signOut(auth);
}

/**
 * Delete the signed-in Google account. This revokes the credential itself,
 * which is what ends access. The `users/{uid}` document is left behind:
 * Firestore rules make it client-immutable (`allow delete: if false`), so
 * clearing it needs the backend `deleteAccount` callable, which is not enabled
 * on the free plan. Firebase refuses this on a stale session, so
 * `auth/requires-recent-login` re-prompts for Google and retries.
 */
export async function deleteAccount(): Promise<void> {
  if (!auth?.currentUser) throw new Error("Please sign in first.");
  try {
    await deleteUser(auth.currentUser);
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code !== "auth/requires-recent-login") throw error;
    const provider = new GoogleAuthProvider();
    await reauthenticateWithPopup(auth.currentUser, provider);
    await deleteUser(auth.currentUser!);
  }
}

// Paid Cloud Functions are deliberately disabled on the free Firebase plan.
function call<Req = unknown, Res = unknown>(_name: string) {
  return async (_data?: Req): Promise<Res | null> => null;
}

export type FeedItem = {
  id: string;
  headline: string;
  creatorName: string;
  creatorHandle: string;
  districtId: string;
  category: string;
  tags: string[];
  thumbnailUrl: string | null;
  playbackUrl: string | null;
  durationSec: number | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  isLive: boolean;
  publishedAt: number | null;
};

export const api = {
  async getFeed(input: { tenantId: string; districtId: string; scope?: string; cursor?: number | null; limit?: number }): Promise<{ items: FeedItem[]; nextCursor: number | null }> {
    if (!db) return { items: [], nextCursor: null };
    try {
      const videos = collection(db, "videos");
      // Newest first needs the tenantId/status/publishedAt index; until that is
      // deployed, fall back to an unordered page rather than an empty feed.
      const snapshot = await getDocs(query(videos, where("tenantId", "==", input.tenantId), where("status", "==", "published"), orderBy("publishedAt", "desc"), firestoreLimit(100)))
        .catch(() => getDocs(query(videos, where("status", "==", "published"), firestoreLimit(100))));
      const items = snapshot.docs
        .filter((entry) => {
          const data = entry.data();
          return (!data.tenantId || data.tenantId === input.tenantId) &&
            (!input.districtId || input.scope !== "district" || String(data.districtId ?? "").toLowerCase() === input.districtId.toLowerCase());
        })
        .map((entry) => {
          const data = entry.data();
          const publishedAt = typeof data.publishedAt === "number" ? data.publishedAt : data.publishedAt?.toMillis?.() ?? null;
          return {
            id: entry.id,
            headline: String(data.headline ?? data.title ?? ""),
            creatorName: String(data.creatorName ?? data.authorName ?? ""),
            creatorHandle: String(data.creatorHandle ?? ""),
            districtId: String(data.districtId ?? ""),
            category: String(data.category ?? "News"),
            tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
            thumbnailUrl: typeof data.thumbnailUrl === "string" ? data.thumbnailUrl : null,
            playbackUrl: typeof data.playbackUrl === "string" ? data.playbackUrl : null,
            durationSec: typeof data.durationSec === "number" ? data.durationSec : null,
            viewCount: Number(data.viewCount ?? 0),
            likeCount: Number(data.likeCount ?? 0),
            commentCount: Number(data.commentCount ?? 0),
            isLive: Boolean(data.isLive),
            publishedAt,
          };
        })
        .sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0))
        .slice(0, input.limit ?? 20);
      return { items, nextCursor: null };
    } catch (error) {
      console.warn("Unable to load the public Firestore news feed", error);
      return { items: [], nextCursor: null };
    }
  },
  claimHandle: call<{ handle: string; displayName: string; homeDistrictId: string }, { handle: string }>("claimHandle"),
  createUploadTicket: call("createUploadTicket"),
  toggleLike: call<{ videoId: string }, { liked: boolean }>("toggleLike"),
  recordView: call("recordView"),
  getAds: call<{ tenantId: string; districtId?: string; category?: string; limit?: number }, { ads: unknown[] }>("getAds"),
  recordAdEvent: call<{ adId: string; type: "impression" | "click" }, { ok: boolean }>("recordAdEvent"),
  async getCategories(input: { tenantId: string }) {
    if (!db) return { categories: [] as { slug: string; label: string; emoji: string; color: string }[] };
    const snapshots = await getDocs(collection(db, "categories"));
    return { categories: snapshots.docs.filter((item) => !item.data().tenantId || item.data().tenantId === input.tenantId).map((item) => {
      const data = item.data();
      return { slug: String(data.slug ?? item.id), label: String(data.label ?? item.id), emoji: String(data.emoji ?? ""), color: String(data.color ?? "#E01B22") };
    }) };
  },
  async getAdPlacements(input: { tenantId: string }) {
    if (!db) return { placements: {} as Record<string, boolean | number> };
    const snapshot = await getDoc(doc(db, "adSettings", input.tenantId));
    return { placements: (snapshot.data()?.placements ?? {}) as Record<string, boolean | number> };
  },
  createAdvertiserAccount: call("createAdvertiserAccount"),
  createCampaign: call("createCampaign"),
  createAd: call("createAd"),
  getAdvertiserDashboard: call("getAdvertiserDashboard"),
};

export type AdminRecord = Record<string, unknown> & { id: string };

function requireDatabase() {
  if (!db || !auth?.currentUser) throw new Error("Please sign in before making changes.");
  return db;
}

/**
 * Runs a video query inside the caller's moderation scope. A moderator limited
 * to districts may only ask for those, and `in` takes at most 30 at a time.
 */
async function scopedVideos(tenantId: string, max: number, ...filters: QueryConstraint[]) {
  const database = requireDatabase();
  const member = (await getDoc(doc(database, "memberships", `${auth!.currentUser!.uid}_${tenantId}`))).data();
  const districts: string[] = member?.role === "moderator" ? member.districtScope ?? [] : [];
  const scopes: QueryConstraint[][] = districts.length === 0 ? [[]] : [];
  for (let i = 0; i < districts.length; i += 30) scopes.push([where("districtId", "in", districts.slice(i, i + 30))]);
  const pages = await Promise.all(scopes.map((scope) =>
    getDocs(query(collection(database, "videos"), where("tenantId", "==", tenantId), ...filters, ...scope, firestoreLimit(max)))));
  return pages.flatMap((page) => page.docs);
}

export const platform = {
  /** Approved ads inside their dates, always shown with a SPONSORED label. */
  async listLiveAds(tenantId: string): Promise<SponsoredAd[]> {
    if (!db) return [];
    try {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await getDocs(query(collection(db, "ads"), where("tenantId", "==", tenantId), where("review", "==", "approved"), firestoreLimit(50)));
      return rows.docs.map((d) => d.data())
        .filter((d) => d.status === "active" && (!d.start || d.start <= today) && (!d.end || d.end >= today) && /^https:\/\//.test(d.url))
        .map((d) => ({ headline: String(d.headline), advertiser: String(d.advertiserName ?? ""), cta: String(d.cta ?? "Learn more"), url: String(d.url), imageUrl: String(d.imageUrl ?? ""), stateId: String(d.stateId ?? ""), districtId: String(d.districtId ?? "") }));
    } catch (error) {
      console.warn("Unable to load ads", error);
      return [];
    }
  },
  async list(name: "users" | "categories" | "districts" | "videos" | "memberships" | "reporterRequests" | "campaigns" | "ads") {
    const database = requireDatabase();
    // Rules are not filters: a list must ask only for rows it may read.
    const field = name === "users" ? "defaultTenantId" : "tenantId";
    const snapshots = await getDocs(query(collection(database, name), where(field, "==", DEFAULT_TENANT)));
    return snapshots.docs.map((entry) => ({ id: entry.id, ...entry.data() })) as AdminRecord[];
  },
  async saveCategory(tenantId: string, category: { id: string; label: string; emoji: string; color: string }) {
    await setDoc(doc(requireDatabase(), "categories", category.id), { ...category, slug: category.id, tenantId, updatedAt: serverTimestamp() }, { merge: true });
  },
  async removeCategory(id: string) {
    await deleteDoc(doc(requireDatabase(), "categories", id));
  },
  async saveAdPlacements(tenantId: string, placements: Record<string, unknown>) {
    await setDoc(doc(requireDatabase(), "adSettings", tenantId), { tenantId, placements, updatedAt: serverTimestamp() }, { merge: true });
  },
  // The reader's own users/{uid} document. `homeDistrictId` is the marker that
  // onboarding was completed — it is written by the last onboarding step and is
  // one of the few fields the rules let the reader set on themselves.
  async getProfile(): Promise<{ displayName: string; homeDistrictId: string; handle: string } | null> {
    if (!db || !auth?.currentUser) return null;
    try {
      const profile = await getDoc(doc(db, "users", auth.currentUser.uid));
      if (!profile.exists()) return null;
      const data = profile.data();
      return {
        displayName: String(data.displayName ?? ""),
        homeDistrictId: String(data.homeDistrictId ?? ""),
        handle: String(data.handle ?? ""),
      };
    } catch (error) {
      console.warn("Unable to read your profile", error);
      return null;
    }
  },

  // Anyone who is not a brand-new reader must skip onboarding. A superadmin,
  // admin, moderator or reporter was set up in the console or by an admin and
  // has no `homeDistrictId`, so role and claimed handle count as "done" too —
  // otherwise signing in drops them into the signup form every time.
  async hasCompletedOnboarding(): Promise<boolean> {
    const [profile, role] = await Promise.all([this.getProfile(), getCurrentUserRole()]);
    if (role !== "viewer") return true;
    return Boolean(profile?.homeDistrictId || profile?.handle);
  },

  async updateProfile(fields: { displayName?: string; homeDistrictId?: string }) {
    const database = requireDatabase();
    await setDoc(doc(database, "users", auth!.currentUser!.uid), { ...fields, lastActiveAt: serverTimestamp() }, { merge: true });
  },
  async requestReporter(tenantId: string, districtId: string) {
    const database = requireDatabase();
    const user = auth!.currentUser!;
    await setDoc(doc(database, "reporterRequests", `${user.uid}_${tenantId}`), { uid: user.uid, email: user.email ?? "", displayName: user.displayName ?? "", tenantId, districtId, status: "pending", createdAt: serverTimestamp() });
  },
  async reviewReporter(requestId: string, status: "approved" | "rejected") {
    const database = requireDatabase();
    const requestRef = doc(database, "reporterRequests", requestId);
    const request = await getDoc(requestRef);
    if (!request.exists()) throw new Error("Reporter request not found.");
    const data = request.data();
    await updateDoc(requestRef, { status, reviewedAt: serverTimestamp(), reviewedBy: auth!.currentUser!.uid });
    if (status === "approved") {
      const target = doc(database, "memberships", `${String(data.uid)}_${String(data.tenantId)}`);
      // The rules make a reviewer who has blocks pass them on to new members.
      const own = (await getDoc(doc(database, "memberships", `${auth!.currentUser!.uid}_${String(data.tenantId)}`))).data()?.blocked ?? [];
      const inherit = own.length > 0 && !(await getDoc(target).then((d) => d.exists(), () => false)) ? { blocked: own } : {};
      await setDoc(target, { ...inherit, uid: data.uid, tenantId: data.tenantId, role: "reporter", status: "active", districtScope: data.districtId ? [data.districtId] : [] }, { merge: true });
    }
  },
  async postNews(input: { headline: string; districtId: string; category: string; playbackUrl?: string; thumbnailUrl?: string; tenantId: string }) {
    const database = requireDatabase();
    const user = auth!.currentUser!;
    const role = await getCurrentUserRole();
    const blocked: string[] = role === "admin" || role === "superadmin"
      ? (await getDoc(doc(database, "memberships", `${user.uid}_${DEFAULT_TENANT}`))).data()?.blocked ?? [] : [];
    const direct = (role === "admin" || role === "superadmin") && !blocked.includes("videos");
    return addDoc(collection(database, "videos"), { ...input, creatorId: user.uid, creatorName: user.displayName ?? "", creatorHandle: user.email?.split("@")[0] ?? "", status: direct ? "published" : "pending", createdAt: serverTimestamp(), publishedAt: serverTimestamp(), viewCount: 0, likeCount: 0, commentCount: 0 });
  },
  async moderateVideo(videoId: string, status: "published" | "rejected", reason?: string) {
    await updateDoc(doc(requireDatabase(), "videos", videoId), {
      status,
      reviewedAt: serverTimestamp(),
      reviewedBy: auth!.currentUser!.uid,
      ...(reason ? { rejectionReason: reason } : {}),
      ...(status === "published" ? { publishedAt: serverTimestamp() } : {}),
    });
  },

  // ---- Moderation queue ----

  // Videos waiting for review. Firestore rules only return these to a
  // moderator (or above) whose district scope covers them.
  async listPendingVideos(tenantId: string): Promise<PendingVideo[]> {
    const database = requireDatabase();
    const snapshots = await scopedVideos(tenantId, 50, where("status", "==", "pending"));
    return snapshots
      .filter((entry) => !entry.data().tenantId || entry.data().tenantId === tenantId)
      .map((entry) => {
        const data = entry.data();
        return {
          id: entry.id,
          headline: String(data.headline ?? data.title ?? "Untitled report"),
          description: String(data.description ?? ""),
          creatorId: String(data.creatorId ?? ""),
          handle: data.creatorHandle ? `@${String(data.creatorHandle)}` : "@reporter",
          creatorName: String(data.creatorName ?? "Reporter"),
          district: String(data.districtId ?? ""),
          tenantId: String(data.tenantId ?? tenantId),
          durationSec: typeof data.durationSec === "number" ? data.durationSec : null,
          flags: Array.isArray(data.autoFlags) ? data.autoFlags.map(String) : [],
          escalated: Boolean(data.escalated),
          playbackUrl: data.playbackUrl ? String(data.playbackUrl) : null,
          createdAt: typeof data.createdAt?.toMillis === "function" ? data.createdAt.toMillis() : null,
        };
      })
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  },

  // Today's decisions, for the moderator's "Approved today" / "Rejected today"
  // tabs. Filtered client-side so no composite index is needed.
  async listReviewedToday(tenantId: string): Promise<{ approved: ReviewedVideo[]; rejected: ReviewedVideo[] }> {
    const database = requireDatabase();
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const since = midnight.getTime();

    const read = async (status: "published" | "rejected"): Promise<ReviewedVideo[]> => {
      // Only today's decisions, so a busy archive cannot push them out.
      const snapshots = await scopedVideos(tenantId, 100, where("status", "==", status), where("reviewedAt", ">=", midnight));
      return snapshots
        .map((entry) => {
          const data = entry.data();
          const reviewedAt = typeof data.reviewedAt?.toMillis === "function" ? data.reviewedAt.toMillis() : null;
          return {
            id: entry.id,
            headline: String(data.headline ?? data.title ?? "Untitled report"),
            handle: data.creatorHandle ? `@${String(data.creatorHandle)}` : "@reporter",
            district: String(data.districtId ?? ""),
            tenantId: String(data.tenantId ?? tenantId),
            reviewedAt,
          };
        })
        .filter((v) => (!v.tenantId || v.tenantId === tenantId) && v.reviewedAt !== null && v.reviewedAt >= since)
        .sort((a, b) => (b.reviewedAt ?? 0) - (a.reviewedAt ?? 0));
    };

    const [approved, rejected] = await Promise.all([read("published"), read("rejected")]);
    return { approved, rejected };
  },

  // Escalation keeps the report in the queue but flags it for a senior
  // moderator and leaves an entry in `reports` for the audit trail.
  async escalateVideo(video: { id: string; tenantId: string; district: string }) {
    const database = requireDatabase();
    const reviewer = auth!.currentUser!.uid;
    await setDoc(doc(database, "videos", video.id), { escalated: true, escalatedAt: serverTimestamp(), escalatedBy: reviewer }, { merge: true });
    await addDoc(collection(database, "reports"), {
      videoId: video.id,
      tenantId: video.tenantId,
      districtId: video.district,
      reason: "escalated_by_moderator",
      status: "open",
      reportedBy: reviewer,
      createdAt: serverTimestamp(),
    });
  },

  // Everything a reporter has filed, newest first — the moderator's
  // "View all reports" panel.
  async listCreatorVideos(creatorId: string) {
    const database = requireDatabase();
    const filter = where("creatorId", "==", creatorId);
    const snapshots = creatorId === auth?.currentUser?.uid
      ? (await getDocs(query(collection(database, "videos"), filter, firestoreLimit(50)))).docs
      : await scopedVideos(DEFAULT_TENANT, 50, filter);
    return snapshots
      .map((entry) => {
        const data = entry.data();
        return {
          id: entry.id,
          headline: String(data.headline ?? data.title ?? "Untitled report"),
          status: String(data.status ?? "pending"),
          reason: String(data.rejectionReason ?? ""),
          district: String(data.districtId ?? ""),
          createdAt: typeof data.createdAt?.toMillis === "function" ? data.createdAt.toMillis() : null,
        };
      })
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  },

  // Suspending revokes the membership, not the account: the reporter can still
  // read, but loses upload and district rights until an admin reactivates.
  async suspendMembership(uid: string, tenantId: string) {
    const database = requireDatabase();
    const membershipRef = doc(database, "memberships", `${uid}_${tenantId}`);
    const membership = await getDoc(membershipRef);
    if (!membership.exists()) throw new Error("This reporter has no membership in this tenant.");
    if (membership.data().status === "suspended") throw new Error("This reporter is already suspended.");
    await updateDoc(membershipRef, { status: "suspended", suspendedAt: serverTimestamp(), suspendedBy: auth!.currentUser!.uid });
  },

  // ---- Engagement ----

  // Likes live at videos/{id}/likes/{uid} — one document per reader, which is
  // what the rules allow the client to write. The aggregate `likeCount` is a
  // server-side counter, so the UI adds the reader's own like on top of it.
  async hasLiked(videoId: string): Promise<boolean> {
    if (!db || !auth?.currentUser) return false;
    try {
      const like = await getDoc(doc(db, "videos", videoId, "likes", auth.currentUser.uid));
      return like.exists();
    } catch {
      return false;
    }
  },

  async toggleLike(videoId: string): Promise<boolean> {
    const database = requireDatabase();
    const uid = auth!.currentUser!.uid;
    const likeRef = doc(database, "videos", videoId, "likes", uid);
    if ((await getDoc(likeRef)).exists()) {
      await deleteDoc(likeRef);
      return false;
    }
    await setDoc(likeRef, { uid, createdAt: serverTimestamp() });
    return true;
  },

  // ---- Following ----
  // Kept under users/{uid}/following, the one subtree the rules let a reader
  // own outright.
  async listFollowing(): Promise<FollowedCreator[]> {
    if (!db || !auth?.currentUser) return [];
    try {
      const snapshots = await getDocs(collection(db, "users", auth.currentUser.uid, "following"));
      return snapshots.docs.map((entry) => ({
        id: entry.id,
        name: String(entry.data().name ?? entry.id),
        handle: String(entry.data().handle ?? entry.id),
      }));
    } catch (error) {
      console.warn("Unable to load who you follow", error);
      return [];
    }
  },

  async follow(creator: { id: string; name: string; handle: string }) {
    const database = requireDatabase();
    await setDoc(doc(database, "users", auth!.currentUser!.uid, "following", creator.id), {
      name: creator.name,
      handle: creator.handle,
      createdAt: serverTimestamp(),
    });
  },

  async unfollow(creatorId: string) {
    const database = requireDatabase();
    await deleteDoc(doc(database, "users", auth!.currentUser!.uid, "following", creatorId));
  },

  async listComments(videoId: string): Promise<VideoComment[]> {
    if (!db) return [];
    try {
      const snapshots = await getDocs(query(collection(db, "videos", videoId, "comments"), where("status", "==", "visible"), firestoreLimit(100)));
      return snapshots.docs
        .map((entry) => {
          const data = entry.data();
          return {
            id: entry.id,
            uid: String(data.uid ?? ""),
            name: String(data.name ?? "Reader"),
            body: String(data.body ?? ""),
            createdAt: typeof data.createdAt?.toMillis === "function" ? data.createdAt.toMillis() : null,
          };
        })
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    } catch (error) {
      console.warn("Unable to load comments", error);
      return [];
    }
  },

  async addComment(videoId: string, body: string): Promise<VideoComment> {
    const database = requireDatabase();
    const user = auth!.currentUser!;
    const text = body.trim();
    if (!text) throw new Error("Write something first.");
    if (text.length > 500) throw new Error("Comments are limited to 500 characters.");
    const name = user.displayName ?? user.email?.split("@")[0] ?? "Reader";
    const created = await addDoc(collection(database, "videos", videoId, "comments"), {
      uid: user.uid,
      name,
      body: text,
      status: "visible",
      createdAt: serverTimestamp(),
    });
    return { id: created.id, uid: user.uid, name, body: text, createdAt: Date.now() };
  },
};

export type PendingVideo = {
  id: string;
  headline: string;
  description: string;
  creatorId: string;
  handle: string;
  creatorName: string;
  district: string;
  tenantId: string;
  durationSec: number | null;
  flags: string[];
  escalated: boolean;
  playbackUrl: string | null;
  createdAt: number | null;
};

export type FollowedCreator = {
  id: string;
  name: string;
  handle: string;
};

export type ReviewedVideo = {
  id: string;
  headline: string;
  handle: string;
  district: string;
  tenantId: string;
  reviewedAt: number | null;
};

export type VideoComment = {
  id: string;
  uid: string;
  name: string;
  body: string;
  createdAt: number | null;
};
