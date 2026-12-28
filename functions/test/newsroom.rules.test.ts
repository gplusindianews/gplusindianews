import { readFileSync } from "fs";
import { resolve } from "path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { initializeTestEnvironment, RulesTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import {
  Timestamp, collection, doc, getDoc, getDocs, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from "firebase/firestore";

// The reader app talks to Firestore directly, so these rules are the only
// server-side enforcement of the newsroom workflow, the desks and finance.

const T = "gplus";
let env: RulesTestEnvironment;
let n = 0;
const as = (uid: string) => env.authenticatedContext(uid).firestore();
const guest = () => env.unauthenticatedContext().firestore();
const past = () => Timestamp.fromMillis(Date.now() - 3_600_000);

const article = (over: Record<string, unknown> = {}) => ({
  tenantId: T, kind: "local", status: "review", title: "New bus route opens in Durgapur", language: "en",
  summary: "A new city bus route starts on Monday between the station and City Centre.", body: "Body text.",
  stateId: "west-bengal", districtId: "durgapur", sources: [], corrections: [], authorId: "rep", updatedBy: "rep",
  revision: 1, auditId: "seed", createdAt: past(), publishAt: null, ...over,
});

const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));

/** Write `data` to `path` together with its audit entry, the way the app does. */
function commit(uid: string, path: string, data: Record<string, unknown>, mode: "set" | "update" = "update") {
  const db = as(uid);
  const auditId = `a${n++}`;
  const batch = writeBatch(db);
  const ref = doc(db, path);
  const full = { ...data, auditId };
  if (mode === "set") batch.set(ref, full);
  else batch.update(ref, full);
  batch.set(doc(db, "auditLog", auditId), { tenantId: T, actor: uid, target: ref.id, action: "x", at: serverTimestamp() });
  return batch.commit();
}
const publish = (uid: string, extra: Record<string, unknown> = {}) =>
  commit(uid, "articles/s1", { status: "published", publishAt: past(), updatedBy: uid, revision: 2, ...extra });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "gplus-newsroom-test",
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8") },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  const member = (uid: string, role: string, position = "", extra = {}) =>
    seed(`memberships/${uid}_${T}`, { uid, tenantId: T, role, position, status: "active", districtScope: [], stateScope: [], ...extra });
  await Promise.all([
    member("boss", "superadmin"), member("adm", "admin"), member("adm2", "admin"), member("rep", "reporter"),
    member("mod", "moderator", "", { districtScope: ["durgapur"] }),
    member("chief", "moderator", "editor_in_chief"),
    member("wb", "moderator", "state_editor", { stateScope: ["west-bengal"] }),
    member("bihar", "moderator", "state_editor", { stateScope: ["bihar"] }),
    member("dist", "moderator", "bureau_chief", { districtScope: ["durgapur"] }),
    member("ai", "viewer", "ai_manager"), member("comp", "viewer", "compliance_officer"),
    member("fin", "viewer", "finance_manager"), member("fin2", "viewer", "finance_manager"), member("own", "viewer", "owner"),
    member("sales", "viewer", "sales_executive"),
  ]);
});

describe("existing screens can actually load their lists", () => {
  beforeEach(async () => {
    await seed("videos/p", { tenantId: T, districtId: "durgapur", status: "pending", creatorId: "rep" });
    await seed("videos/p/comments/c", { uid: "rep", body: "hi", status: "visible" });
    await seed("users/rep", { uid: "rep", email: "rep@example.com", role: "viewer", isAdmin: false, defaultTenantId: T });
  });
  const pending = (uid: string, ...more: ReturnType<typeof where>[]) =>
    getDocs(query(collection(as(uid), "videos"), where("tenantId", "==", T), where("status", "==", "pending"), ...more));

  it("admin and scoped moderator see the pending queue", async () => {
    await assertSucceeds(pending("adm"));
    await assertSucceeds(pending("mod", where("districtId", "in", ["durgapur"])));
    await assertFails(pending("mod", where("districtId", "in", ["kolkata"])));
  });
  it("comments are readable by guests", () =>
    assertSucceeds(getDocs(query(collection(guest(), "videos/p/comments"), where("status", "==", "visible")))));
  it("profiles (emails) are closed to other readers, open to admins", async () => {
    await assertFails(getDoc(doc(as("stranger"), "users/rep")));
    await assertSucceeds(getDoc(doc(as("rep"), "users/rep")));
    await assertSucceeds(getDocs(query(collection(as("adm"), "users"), where("defaultTenantId", "==", T))));
  });
  it("a reader cannot raise their own profile role", () =>
    assertFails(updateDoc(doc(as("rep"), "users/rep"), { role: "superadmin", isAdmin: true })));
  it("a reader still owns their private subcollections", () =>
    assertSucceeds(setDoc(doc(as("rep"), "users/rep/following/x"), { name: "x" })));
});

describe("memberships", () => {
  const ref = (uid: string, who: string) => doc(as(uid), `memberships/${who}_${T}`);
  it("an admin can place staff but not touch peers, seniors or self", async () => {
    await assertSucceeds(updateDoc(ref("adm", "rep"), { role: "moderator", position: "bureau_chief" }));
    await assertFails(updateDoc(ref("adm", "adm2"), { role: "viewer" }));
    await assertFails(updateDoc(ref("adm", "boss"), { role: "viewer" }));
    await assertFails(updateDoc(ref("adm", "adm"), { role: "viewer", position: "sales_executive" }));
  });
  it("only a superadmin hands out money and top editorial positions", async () => {
    await assertFails(updateDoc(ref("adm", "rep"), { position: "finance_manager" }));
    await assertSucceeds(updateDoc(ref("boss", "rep"), { position: "finance_manager" }));
    await assertSucceeds(updateDoc(ref("boss", "rep"), { role: "admin" }));
  });
});

describe("stories", () => {
  it("a reporter files for review but cannot publish", async () => {
    await assertSucceeds(commit("rep", "articles/new", { ...article({ createdAt: serverTimestamp() }) }, "set"));
    await assertFails(commit("rep", "articles/new2", { ...article({ status: "published", publishAt: past() }) }, "set"));
    await seed("articles/s1", article());
    await assertFails(publish("rep"));
  });
  it("a story change without an audit entry is refused", async () => {
    await seed("articles/s1", article());
    await assertFails(updateDoc(doc(as("chief"), "articles/s1"), {
      status: "published", publishAt: past(), updatedBy: "chief", revision: 2, auditId: "missing",
    }));
  });
  it("a state editor publishes only inside their state, and cannot move a story out of it", async () => {
    await seed("articles/s1", article());
    await assertFails(publish("bihar"));
    await assertFails(publish("wb", { stateId: "bihar" }));
    await assertSucceeds(publish("wb"));
  });
  it("a bureau chief publishes only their district", async () => {
    await seed("articles/s1", article({ districtId: "kolkata" }));
    await assertFails(publish("dist"));
    await seed("articles/s1", article());
    await assertSucceeds(publish("dist"));
  });
  it("sensitive stories need a second person with chief or compliance rights", async () => {
    await seed("articles/s1", article({ title: "Two dead in highway accident", authorId: "adm" }));
    await assertFails(publish("adm"));
    await assertFails(publish("wb"));
    await assertSucceeds(publish("chief"));
  });
  it("the sensitive list also covers Hindi and Bengali", async () => {
    for (const title of ["दुर्गापुर में युवक की हत्या", "দুর্গাপুরে যুবকের মৃত্যু হয়েছে"]) {
      await seed("articles/s1", article({ title }));
      await assertFails(publish("wb"));
    }
  });
  it("readers see published stories only, and not before their publish time", async () => {
    await seed("articles/draft", article());
    await seed("articles/later", article({ status: "published", publishAt: Timestamp.fromMillis(Date.now() + 3_600_000) }));
    await seed("articles/live", article({ status: "published", publishAt: past() }));
    await assertFails(getDoc(doc(guest(), "articles/draft")));
    await assertFails(getDoc(doc(guest(), "articles/later")));
    await assertSucceeds(getDoc(doc(guest(), "articles/live")));
    await assertSucceeds(getDocs(query(
      collection(guest(), "articles"), where("tenantId", "==", T), where("status", "==", "published"),
      where("kind", "in", ["local", "national"]), where("publishAt", "<=", Timestamp.fromMillis(Date.now() - 1000)), orderBy("publishAt", "desc"),
    )));
  });
  it("a live story changes only with a correction note; withdrawal is allowed; nothing is deleted", async () => {
    await seed("articles/s1", article({ status: "published", publishAt: past() }));
    const base = { updatedBy: "chief", revision: 2 };
    await assertFails(commit("chief", "articles/s1", { ...base, body: "Silently changed" }));
    await assertSucceeds(commit("chief", "articles/s1", { ...base, body: "Fixed", corrections: [{ note: "Fixed the date." }] }));
    await assertSucceeds(commit("chief", "articles/s1", { ...base, revision: 3, status: "withdrawn" }));
  });
  it("each desk's own queue query works", async () => {
    await seed("articles/s1", article());
    const q = (uid: string, ...w: ReturnType<typeof where>[]) => getDocs(query(collection(as(uid), "articles"), where("tenantId", "==", T), ...w));
    await assertSucceeds(q("chief"));
    await assertSucceeds(q("comp"));
    await assertSucceeds(q("rep", where("authorId", "==", "rep")));
    await assertSucceeds(q("wb", where("kind", "in", ["local", "national"]), where("stateId", "in", ["west-bengal"])));
    await assertSucceeds(q("ai", where("kind", "==", "global")));
    await assertFails(q("wb"));
    await assertFails(q("ai"));
    await assertFails(q("fin"));
  });
});

describe("global desk", () => {
  const global = (over = {}) => article({ kind: "global", authorId: "ai", stateId: "", districtId: "", sources: [{ name: "x", url: "https://example.com/a" }], ...over });
  it("the kill switch, sources and English are enforced on publish", async () => {
    await seed("articles/s1", global());
    await assertFails(publish("chief")); // no settings yet: off
    await seed(`siteSettings/${T}`, { globalEnabled: false });
    await assertFails(publish("chief"));
    await seed(`siteSettings/${T}`, { globalEnabled: true });
    await assertFails(publish("chief", { sources: [] }));
    await assertFails(publish("chief", { language: "hi" }));
    await assertFails(publish("ai"));
    await assertFails(publish("wb"));
    await assertSucceeds(publish("chief"));
  });
  it("only the global desk files global stories", async () => {
    await assertSucceeds(commit("ai", "articles/g", global({ createdAt: serverTimestamp() }), "set"));
    await assertFails(commit("rep", "articles/g2", global({ authorId: "rep", createdAt: serverTimestamp() }), "set"));
  });
});

describe("complaints and audit", () => {
  const c = { tenantId: T, kind: "grievance", message: "This story is wrong because...", name: "", contact: "", articleId: "", uid: null, status: "open" };
  it("guests can file, only compliance can read", async () => {
    await assertSucceeds(setDoc(doc(guest(), "complaints/c1"), { ...c, createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(guest(), "complaints/c2"), { ...c, status: "resolved", createdAt: serverTimestamp() }));
    await assertFails(getDoc(doc(guest(), "complaints/c1")));
    await assertFails(getDoc(doc(as("rep"), "complaints/c1")));
    await assertSucceeds(getDoc(doc(as("comp"), "complaints/c1")));
  });
  it("audit entries cannot be forged, edited or read by others", async () => {
    await assertFails(setDoc(doc(as("rep"), "auditLog/f"), { tenantId: T, actor: "chief", target: "x", at: serverTimestamp() }));
    await seed("auditLog/x", { tenantId: T, actor: "rep", target: "x" });
    await assertFails(updateDoc(doc(as("boss"), "auditLog/x"), { actor: "adm" }));
    await assertFails(getDoc(doc(as("rep"), "auditLog/x")));
    await assertSucceeds(getDoc(doc(as("comp"), "auditLog/x")));
  });
});

describe("finance", () => {
  const inv = { tenantId: T, customer: "ABC", amount: 100_000, gstRate: 18, tax: 18_000, total: 118_000, status: "draft", createdBy: "fin" };
  const pay = { tenantId: T, payee: "P", amount: 50_000, status: "pending", createdBy: "fin" };
  it("invoice totals must add up, and admins outside finance see nothing", async () => {
    await assertSucceeds(commit("fin", "invoices/i1", inv, "set"));
    await assertFails(commit("fin", "invoices/i2", { ...inv, total: 100_000 }, "set"));
    await assertFails(commit("adm", "invoices/i3", { ...inv, createdBy: "adm" }, "set"));
    await assertFails(getDoc(doc(as("adm"), "invoices/i1")));
    await assertFails(getDoc(doc(as("sales"), "invoices/i1")));
  });
  it("an invoice is issued by a second person and its amount is then fixed", async () => {
    await commit("fin", "invoices/i1", inv, "set");
    await assertFails(commit("fin", "invoices/i1", { status: "issued", approvedBy: "fin" }));
    await assertSucceeds(commit("fin2", "invoices/i1", { status: "issued", approvedBy: "fin2" }));
    await assertFails(commit("fin2", "invoices/i1", { amount: 1 }));
    await assertSucceeds(commit("fin", "payments/p1", { tenantId: T, invoiceId: "i1", amount: 118_000, recordedBy: "fin" }, "set"));
  });
  it("a payout is approved only by an owner who did not raise it, then paid", async () => {
    await commit("fin", "payouts/o1", pay, "set");
    await assertFails(commit("fin", "payouts/o1", { status: "approved", approvedBy: "fin" }));
    await assertFails(commit("fin2", "payouts/o1", { status: "approved", approvedBy: "fin2" }));
    await assertFails(commit("fin", "payouts/o1", { status: "paid" }));
    await assertSucceeds(commit("own", "payouts/o1", { status: "approved", approvedBy: "own" }));
    await assertSucceeds(commit("fin", "payouts/o1", { status: "paid" }));
    await commit("own", "payouts/o2", { ...pay, createdBy: "own" }, "set");
    await assertFails(commit("own", "payouts/o2", { status: "approved", approvedBy: "own" }));
  });

  it("turns only an approved booking into an ad, and only for the ads desk", async () => {
    await seed("adBookings/b9", { uid: "client", tenantId: T, status: "requested", dailyBudget: 500, name: "Shop" });
    const ad = (by: string) => ({ tenantId: T, advertiserId: "client", approvedBy: by, url: "https://example.in", review: "approved", status: "active" });
    const approve = (uid: string, withBooking: boolean) => {
      const db = as(uid);
      const batch = writeBatch(db);
      if (withBooking) batch.update(doc(db, "adBookings/b9"), { status: "approved", handledBy: uid });
      batch.set(doc(db, "ads/b9"), ad(uid));
      return batch.commit();
    };
    await assertFails(approve("adm", false));
    await assertFails(approve("rep", true));
    await assertSucceeds(approve("adm", true));
    await assertSucceeds(getDocs(query(collection(guest(), "ads"), where("tenantId", "==", T), where("review", "==", "approved"))));
    await assertFails(updateDoc(doc(as("adm"), "ads/b9"), { url: "https://other.in" }));
  });

  describe("AI account with owner access", () => {
    const ai = (blocked: string[]) => seed(`memberships/bot_${T}`, { uid: "bot", tenantId: T, role: "admin", position: "ai_owner", status: "active", stateScope: [], districtScope: [], blocked });
    const settings = () => setDoc(doc(as("bot"), `siteSettings/${T}`), { globalEnabled: true });
    const hire = (uid: string, blocked?: string[]) => setDoc(doc(as("bot"), `memberships/${uid}_${T}`), { uid, tenantId: T, role: "reporter", position: "reporter", status: "active", ...(blocked ? { blocked } : {}) });
    const approve = () => commit("bot", "payouts/bp", { status: "approved", approvedBy: "bot" });
    const users = () => getDocs(query(collection(as("bot"), "users"), where("defaultTenantId", "==", T)));
    const video = () => updateDoc(doc(as("bot"), "videos/bv"), { status: "published" });
    beforeEach(async () => {
      await seed("payouts/bp", { tenantId: T, payee: "x", amount: 100, status: "pending", createdBy: "someone" });
      await seed("users/u1", { uid: "u1", defaultTenantId: T, email: "x" });
      await seed("articles/s1", article());
      await seed("videos/bv", { tenantId: T, districtId: "durgapur", creatorId: "c", status: "pending" });
    });

    it("can do everything an owner can", async () => {
      await ai([]);
      await assertSucceeds(approve());
      await assertSucceeds(settings());
      await assertSucceeds(users());
      await assertSucceeds(publish("bot"));
      await assertSucceeds(video());
    });

    it("loses exactly the blocked parts", async () => {
      const blocked = ["payouts", "settings", "staff", "review", "videos"];
      await ai(blocked);
      for (const work of [approve, settings, users, video, () => hire("n1", blocked), () => publish("bot")]) await assertFails(work());
      await assertSucceeds(getDoc(doc(as("bot"), "payouts/bp"))); // the rest of finance stays open
    });

    it("cannot get round a block", async () => {
      await ai(["finance"]);
      await assertFails(getDoc(doc(as("bot"), "payouts/bp")));
      await assertFails(approve());
      await assertFails(hire("n2")); // new staff inherit the blocks
      await assertSucceeds(hire("n2", ["finance"]));
      await assertFails(updateDoc(doc(as("bot"), `memberships/n2_${T}`), { blocked: [] }));
      await assertFails(updateDoc(doc(as("bot"), `memberships/bot_${T}`), { blocked: [] }));
      await assertSucceeds(updateDoc(doc(as("boss"), `memberships/bot_${T}`), { blocked: [] }));
    });

    it("is appointed only by a superadmin", async () => {
      const appoint = (by: string, role: string) => setDoc(doc(as(by), `memberships/x_${T}`), { uid: "x", tenantId: T, role, position: "ai_owner", status: "active" });
      await assertFails(appoint("adm", "moderator"));
      await assertSucceeds(appoint("boss", "admin"));
    });
  });

  it("works for a superadmin entry typed by hand with only the four required fields", async () => {
    await seed(`memberships/first_${T}`, { uid: "first", tenantId: T, role: "superadmin", status: "active" });
    const story = article({ status: "review", authorId: "first", updatedBy: "first", revision: 1 });
    await assertSucceeds(commit("first", "articles/hand", story, "set"));
    await assertSucceeds(commit("first", "articles/hand", { status: "published", publishAt: past(), updatedBy: "first", revision: 2 }));
    await assertSucceeds(getDocs(query(collection(as("first"), "articles"), where("tenantId", "==", T))));
  });
});
