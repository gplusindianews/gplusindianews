import {
  type DocumentData, type QueryConstraint, Timestamp, addDoc, collection, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query,
  serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from "firebase/firestore";
import * as lite from "firebase/firestore/lite";
import { auth, db, publicDb, DEFAULT_TENANT } from "./firebase";
import type { AccountRole } from "./api";
import type { Access, Position } from "./roles";
import { canonicalUrl, hostOf, riskClass, sameStory } from "./policy";

const T = DEFAULT_TENANT;

export type StoryKind = "local" | "national" | "global";
export type StoryStatus = "draft" | "review" | "changes" | "rejected" | "published" | "withdrawn";
export type Source = { name: string; url: string };
export type Correction = { note: string; at: number };
export const VERDICTS = ["", "True", "False", "Misleading", "Unverified"] as const;

export type Story = {
  id: string;
  kind: StoryKind;
  status: StoryStatus;
  title: string;
  summary: string;
  body: string;
  language: "en" | "hi" | "bn";
  category: string;
  stateId: string;
  districtId: string;
  continent: string;
  country: string;
  imageUrl: string;
  sources: Source[];
  aiAssisted: boolean;
  breaking: boolean;
  featured: boolean;
  verdict: string;
  group: string; // stories sharing a group are language versions of one another
  corrections: Correction[];
  authorId: string;
  authorName: string;
  revision: number;
  deskNote: string;
  publishAt: number | null;
  updatedAt: number | null;
};
export type StoryInput = Omit<Story, "id" | "status" | "corrections" | "authorId" | "authorName" | "revision" | "deskNote" | "updatedAt" | "publishAt">;

export const EMPTY_STORY: StoryInput = {
  kind: "local", title: "", summary: "", body: "", language: "en", category: "Civic", stateId: "", districtId: "", continent: "World",
  country: "", imageUrl: "", sources: [], aiAssisted: false, breaking: false, featured: false, verdict: "", group: "",
};

export const STORY_CATEGORIES = ["Civic", "Crime", "Politics", "Business", "Sports", "Weather", "Education", "Jobs", "Health", "Technology", "Climate", "Entertainment"];
export const CONTINENTS = ["World", "Asia", "Europe", "Americas", "Africa", "Middle East"];

function database() {
  if (!db) throw new Error("The database is not configured.");
  return db;
}
function me() {
  const user = auth?.currentUser;
  if (!user) throw new Error("Please sign in first.");
  return user;
}
const ms = (v: unknown): number | null => {
  const stamp = v as { toMillis?: () => number } | null | undefined; // from either Firestore client
  return typeof stamp?.toMillis === "function" ? stamp.toMillis() : typeof v === "number" ? v : null;
};

function toStory(id: string, d: DocumentData): Story {
  return {
    ...EMPTY_STORY, status: "draft", corrections: [], authorId: "", authorName: "", revision: 1, deskNote: "",
    ...(d as Partial<Story>), id, publishAt: ms(d.publishAt), updatedAt: ms(d.updatedAt),
  };
}

// ---- Reader ----

async function publishedStories(kinds: StoryKind[], max: number): Promise<Story[]> {
  if (!publicDb) return [];
  const { collection, getDocs, limit, orderBy, query, where, Timestamp } = lite;
  const run = (ago: number) =>
    getDocs(query(
      collection(publicDb!, "articles"), where("tenantId", "==", T), where("status", "==", "published"), where("kind", "in", kinds),
      where("publishAt", "<=", Timestamp.fromMillis(Date.now() - ago)), orderBy("publishAt", "desc"), limit(max),
    ));
  // The rules compare publishAt with the server clock, so a phone running fast
  // is refused. Step back two minutes, then a day, before giving up.
  const retry = (ago: number) => (error: { code?: string }) => {
    if (error?.code !== "permission-denied") throw error;
    return run(ago);
  };
  try {
    const snap = await run(1000).catch(retry(120_000)).catch(retry(24 * 3_600_000));
    return snap.docs.map((d) => toStory(d.id, d.data()));
  } catch (error) {
    console.warn("Unable to load stories", error);
    return [];
  }
}
export const loadHomeStories = () => publishedStories(["local", "national"], 100);
export const loadGlobalStories = () => publishedStories(["global"], 60);

export async function loadStory(id: string): Promise<Story | null> {
  if (!publicDb) return null;
  try {
    const snap = await lite.getDoc(lite.doc(publicDb, "articles", id));
    return snap.exists() ? toStory(snap.id, snap.data()) : null;
  } catch {
    return null; // unpublished stories are refused, not empty
  }
}

export type SiteSettings = {
  globalEnabled: boolean;
  publisherName: string;
  publisherAddress: string;
  officerName: string;
  officerContact: string;
};
export const EMPTY_SETTINGS: SiteSettings = { globalEnabled: false, publisherName: "", publisherAddress: "", officerName: "", officerContact: "" };
export async function loadSettings(): Promise<SiteSettings> {
  if (!db) return EMPTY_SETTINGS;
  try {
    return { ...EMPTY_SETTINGS, ...((await getDoc(doc(database(), "siteSettings", T))).data() as Partial<SiteSettings> | undefined) };
  } catch {
    return EMPTY_SETTINGS;
  }
}

export type ComplaintKind = "grievance" | "correction" | "report" | "feedback";
export async function fileComplaint(input: { kind: ComplaintKind; message: string; name: string; contact: string; articleId?: string }): Promise<string> {
  const ref = await addDoc(collection(database(), "complaints"), {
    tenantId: T, kind: input.kind, message: input.message.trim(), name: input.name.trim(), contact: input.contact.trim(),
    articleId: input.articleId ?? "", uid: auth?.currentUser?.uid ?? null, status: "open", createdAt: serverTimestamp(),
  });
  return ref.id;
}

// ---- Staff ----

export async function loadAccess(): Promise<Access | null> {
  const user = auth?.currentUser;
  if (!user || !db) return null;
  try {
    const d = (await getDoc(doc(db, "memberships", `${user.uid}_${T}`))).data();
    if (!d || d.status !== "active") return null;
    return {
      uid: user.uid, role: d.role as AccountRole, position: (d.position ?? "") as Position,
      stateScope: d.stateScope ?? [], districtScope: d.districtScope ?? [], blocked: d.blocked ?? [],
    };
  } catch {
    return null; // no membership: the rules refuse the read
  }
}

/** Why the signed-in account has no newsroom, in words its owner can act on. */
export async function explainNoAccess(): Promise<{ email: string; uid: string; reason: string } | null> {
  const user = auth?.currentUser;
  if (!user || !db) return null;
  const say = (reason: string) => ({ email: user.email ?? "", uid: user.uid, reason });
  const name = `${user.uid}_${T}`;
  try {
    const d = (await getDoc(doc(db, "memberships", name))).data();
    if (!d) return say("No staff entry exists for this account.");
    if (d.status !== "active") return say(`The staff entry has status "${d.status ?? ""}". It must be exactly "active".`);
    return say(`The staff entry has role "${d.role ?? ""}", which has no newsroom access.`);
  } catch (e) {
    // The rules refuse the read both when the entry is missing and when its uid differs.
    return say((e as { code?: string }).code === "permission-denied"
      ? "No staff entry matches this account. Either there is none, or its name or uid field differs from the account ID below."
      : "Your access could not be checked. Check your connection and reload the page.");
  }
}

/** One commit: the change plus its audit entry. The rules refuse one without the other. */
async function audited(path: [string, string?], data: DocumentData, action: string, mode: "create" | "update", extra?: (id: string, batch: ReturnType<typeof writeBatch>) => void) {
  const uid = me().uid;
  const ref = path[1] ? doc(database(), path[0], path[1]) : doc(collection(database(), path[0]));
  const entry = doc(collection(database(), "auditLog"));
  const batch = writeBatch(database());
  if (mode === "create") batch.set(ref, { ...data, auditId: entry.id });
  else batch.update(ref, { ...data, auditId: entry.id });
  batch.set(entry, { tenantId: T, actor: uid, actorName: me().displayName ?? me().email ?? uid, target: ref.id, action, at: serverTimestamp() });
  extra?.(ref.id, batch);
  await batch.commit();
  return ref.id;
}

function saveStoryDoc(story: Partial<Story> & Pick<Story, "title" | "summary" | "body" | "status">, id: string | undefined, revision: number, action: string, mode: "create" | "update") {
  const { id: _id, publishAt, updatedAt: _u, ...fields } = story as Story;
  return audited(
    ["articles", id],
    { ...fields, tenantId: T, revision, updatedBy: me().uid, updatedAt: serverTimestamp(), ...(publishAt !== undefined ? { publishAt: publishAt === null ? null : Timestamp.fromMillis(publishAt) } : {}) },
    action, mode,
    (docId, batch) => batch.set(doc(database(), "articles", docId, "revisions", String(revision)), {
      by: me().uid, at: serverTimestamp(), status: story.status, title: story.title, summary: story.summary, body: story.body,
    }),
  );
}

export function createStory(input: StoryInput, status: "draft" | "review", id?: string) {
  const user = me();
  const story = {
    ...input, status, corrections: [], authorId: user.uid, authorName: user.displayName ?? "Staff", deskNote: "", publishAt: null,
    createdAt: serverTimestamp(),
  };
  return saveStoryDoc(story as unknown as Story, id, 1, `story.${status}`, "create");
}

/** Edit and/or move a story. A live story needs `correction`, shown to readers. */
export function updateStory(story: Story, changes: Partial<StoryInput>, status: StoryStatus, opts: { publishAt?: number; correction?: string; deskNote?: string } = {}) {
  const next = { ...story, ...changes, status };
  const patch: Partial<Story> & Pick<Story, "title" | "summary" | "body" | "status"> = {
    ...changes, title: next.title, summary: next.summary, body: next.body, status,
    ...(opts.deskNote !== undefined ? { deskNote: opts.deskNote } : {}),
    ...(opts.correction ? { corrections: [...story.corrections, { note: opts.correction, at: Date.now() }] } : {}),
    ...(status === "published" && (story.status !== "published" || opts.publishAt) ? { publishAt: opts.publishAt ?? Date.now() - 1000 } : {}),
  };
  return saveStoryDoc(patch, story.id, story.revision + 1, opts.correction ? "story.corrected" : `story.${status}`, "update");
}

const chunk = <X,>(xs: X[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** The stories this person may see, asked for in the shape the rules allow. */
export async function loadDeskStories(access: Access): Promise<Story[]> {
  const { role, position, uid } = access;
  const queries: QueryConstraint[][] = [];
  if (role === "admin" || role === "superadmin" || ["editor_in_chief", "national_editor", "compliance_officer"].includes(position)) queries.push([]);
  else {
    queries.push([where("authorId", "==", uid)]);
    const home = where("kind", "in", ["local", "national"]);
    if (position === "ai_manager") queries.push([where("kind", "==", "global")]);
    if (position === "state_editor") for (const c of chunk(access.stateScope, 10)) queries.push([home, where("stateId", "in", c)]);
    if (position === "bureau_chief") for (const c of chunk(access.districtScope, 10)) queries.push([home, where("districtId", "in", c)]);
  }
  const snaps = await Promise.all(queries.map((q) => getDocs(query(collection(database(), "articles"), where("tenantId", "==", T), ...q, orderBy("updatedAt", "desc"), limit(300)))));
  const byId = new Map<string, Story>();
  for (const snap of snaps) for (const d of snap.docs) byId.set(d.id, toStory(d.id, d.data()));
  return [...byId.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

// ---- Global desk ----

export type Lead = { id: string; title: string; url: string; domain: string; country: string; seenAt: string; risk: "A" | "B" | "C" };

async function urlKey(url: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalUrl(url)));
  return "g" + [...new Uint8Array(hash)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function toLeads(raw: { url?: string; title?: string; domain?: string; sourcecountry?: string; seendate?: string }[], known: Story[]): Promise<Lead[]> {
  const leads: Lead[] = [];
  for (const item of raw) {
    if (!item.url || !item.title) continue;
    const title = item.title.replace(/\s+/g, " ").trim();
    const risk = riskClass(title, "", item.url);
    if (risk === "blocked" || title.length < 5) continue;
    if (leads.some((l) => sameStory(l.title, title)) || known.some((s) => s.kind === "global" && sameStory(s.title, title))) continue;
    const id = await urlKey(item.url);
    if (known.some((s) => s.id === id) || leads.some((l) => l.id === id)) continue;
    leads.push({ id, title: title.slice(0, 200), url: item.url, domain: item.domain || hostOf(item.url), country: item.sourcecountry ?? "", seenAt: item.seendate ?? "", risk });
  }
  return leads;
}

/** GDELT finds links only (headline, URL, outlet). No article text is copied. */
export async function findLeads(topic: string, known: Story[]): Promise<Lead[]> {
  const params = new URLSearchParams({ query: `${topic} sourcelang:english`, mode: "artlist", format: "json", maxrecords: "50", timespan: "1d", sort: "hybridrel" });
  let text = "";
  try {
    const res = await fetch(`https://api.gdeltproject.org/api/v2/doc/doc?${params}`);
    text = await res.text();
    if (!res.ok) throw new Error(String(res.status));
  } catch {
    throw new Error("GDELT could not be reached. Wait a few seconds and try again, or paste a link below.");
  }
  let body: { articles?: Parameters<typeof toLeads>[0] };
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("GDELT is limiting requests (one every 5 seconds). Try again shortly.");
  }
  return toLeads(body.articles ?? [], known);
}

export const leadToStory = (lead: Lead): StoryInput => ({ ...EMPTY_STORY, kind: "global", category: "Politics", title: lead.title, sources: [{ name: lead.domain, url: lead.url }] });

// ---- Tables ----

export type Row = DocumentData & { id: string };
type Table = "complaints" | "auditLog" | "partners" | "invoices" | "payments" | "payouts" | "adBookings" | "memberships" | "reporterRequests" | "videos" | "districts";
export async function loadRows(table: Table, ...extra: QueryConstraint[]): Promise<Row[]> {
  // Growing tables are read newest first; the finance page adds up what it
  // reads, so it reads far more. Memberships and partners stay small.
  const newest = table === "auditLog" ? [orderBy("at", "desc")]
    : ["complaints", "adBookings", "invoices", "payments", "payouts"].includes(table) ? [orderBy("createdAt", "desc")] : [];
  const max = ["invoices", "payments", "payouts", "memberships"].includes(table) ? 5000 : 300;
  const snap = await getDocs(query(collection(database(), table), where("tenantId", "==", T), ...extra, ...newest, limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Row);
}
export const countRows = async (table: Table | "users", ...extra: QueryConstraint[]): Promise<number> =>
  (await getCountFromServer(query(collection(database(), table), where(table === "users" ? "defaultTenantId" : "tenantId", "==", T), ...extra))).data().count;
export { where, ms };

export const saveSettings = (s: SiteSettings) => setDoc(doc(database(), "siteSettings", T), { ...s, updatedAt: serverTimestamp() }, { merge: true });
export const resolveComplaint = (id: string, status: "acknowledged" | "resolved", resolution: string) =>
  updateDoc(doc(database(), "complaints", id), { status, resolution, handledBy: me().uid, handledAt: serverTimestamp() });
export const savePartner = (p: DocumentData) => addDoc(collection(database(), "partners"), { ...p, tenantId: T, status: "active", createdAt: serverTimestamp() });
export const endPartner = (id: string) => updateDoc(doc(database(), "partners", id), { status: "ended" });
export const setStaff = (uid: string, fields: { role: AccountRole; position: Position; stateScope: string[]; districtScope: string[]; blocked?: string[] }, isNew: boolean) =>
  setDoc(doc(database(), "memberships", `${uid}_${T}`), { uid, tenantId: T, status: "active", ...fields, ...(isNew ? { createdAt: serverTimestamp() } : {}) }, { merge: true });

export const requestBooking = (b: DocumentData) =>
  addDoc(collection(database(), "adBookings"), { ...b, tenantId: T, uid: me().uid, contactEmail: me().email ?? "", status: "requested", createdAt: serverTimestamp() });
export const myBookings = () => loadRows("adBookings", where("uid", "==", me().uid));
export const setBooking = (id: string, status: string) =>
  updateDoc(doc(database(), "adBookings", id), { status, handledBy: me().uid, updatedAt: serverTimestamp() });

/** Approve a booking and create its ad in one commit. The ad keeps the booking's id. */
export async function approveBooking(b: Row) {
  const batch = writeBatch(database());
  batch.update(doc(database(), "adBookings", b.id), { status: "approved", handledBy: me().uid, updatedAt: serverTimestamp() });
  batch.set(doc(database(), "ads", b.id), {
    tenantId: T, advertiserId: b.uid, advertiserName: b.name, headline: b.headline, url: b.url, imageUrl: b.imageUrl ?? "", cta: b.cta,
    stateId: b.stateId, districtId: b.districtId, start: b.start, end: b.end, review: "approved", status: "active", approvedBy: me().uid, createdAt: serverTimestamp(),
  });
  await batch.commit();
}
export async function stopBooking(id: string) {
  const batch = writeBatch(database());
  batch.update(doc(database(), "adBookings", id), { status: "ended", handledBy: me().uid, updatedAt: serverTimestamp() });
  batch.update(doc(database(), "ads", id), { status: "paused" });
  await batch.commit();
}

/** Whole paise, so totals never drift. The rules recompute the same sum. */
export function invoiceTotals(rupees: number, gstRate: number) {
  const amount = Math.round(rupees * 100);
  const tax = Math.round((amount * gstRate) / 100);
  return { amount, gstRate, tax, total: amount + tax };
}
export const createInvoice = (customer: string, description: string, rupees: number, gstRate: number) =>
  audited(["invoices"], { tenantId: T, customer, description, ...invoiceTotals(rupees, gstRate), status: "draft", createdBy: me().uid, createdAt: serverTimestamp() }, "invoice.draft", "create");
export const moveInvoice = (id: string, status: "issued" | "void" | "paid") =>
  audited(["invoices", id], { status, updatedAt: serverTimestamp(), ...(status === "issued" ? { approvedBy: me().uid } : {}) }, `invoice.${status}`, "update");
export const recordPayment = (invoiceId: string, amount: number, method: string, reference: string) =>
  audited(["payments"], { tenantId: T, invoiceId, amount, method, reference, recordedBy: me().uid, createdAt: serverTimestamp() }, "payment.recorded", "create");
export const createPayout = (payee: string, reason: string, rupees: number) =>
  audited(["payouts"], { tenantId: T, payee, reason, amount: Math.round(rupees * 100), status: "pending", createdBy: me().uid, createdAt: serverTimestamp() }, "payout.requested", "create");
export const movePayout = (id: string, status: "approved" | "rejected" | "paid") =>
  audited(["payouts", id], { status, updatedAt: serverTimestamp(), ...(status === "paid" ? {} : { approvedBy: me().uid }) }, `payout.${status}`, "update");
