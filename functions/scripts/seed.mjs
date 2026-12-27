/**
 * Seed the Firestore project with everything the app needs to be usable:
 * the tenant, its districts and categories, a set of demo accounts covering
 * every role, and a superadmin promotion for a real Google account.
 *
 * Run from the functions/ directory (its node_modules already has
 * firebase-admin), with credentials for the project:
 *
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *   node scripts/seed.mjs                          # tenant + districts + categories + demo users
 *   node scripts/seed.mjs --promote=you@gmail.com  # also make that account superadmin
 *   node scripts/seed.mjs --promote=you@gmail.com --skip-demo
 *
 * Safe to re-run: every write merges, and existing demo accounts are reused.
 */
import { initializeApp, applicationDefault, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "gplusindianews-95a4b";
const TENANT_ID = "gplus";
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "GplusDemo!2026";

const args = process.argv.slice(2);
const promoteEmail = args.find((a) => a.startsWith("--promote="))?.split("=")[1] ?? null;
const skipDemo = args.includes("--skip-demo");

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
initializeApp({
  credential: raw ? cert(JSON.parse(raw)) : applicationDefault(),
  projectId: PROJECT_ID,
});

const db = getFirestore();
const auth = getAuth();
const now = FieldValue.serverTimestamp();

const DISTRICTS = [
  { id: "durgapur", name: "Durgapur", stateId: "west-bengal" },
  { id: "asansol", name: "Asansol", stateId: "west-bengal" },
  { id: "bankura", name: "Bankura", stateId: "west-bengal" },
  { id: "purulia", name: "Purulia", stateId: "west-bengal" },
  { id: "bardhaman", name: "Bardhaman", stateId: "west-bengal" },
  { id: "kolkata", name: "Kolkata", stateId: "west-bengal" },
];

const CATEGORIES = [
  { slug: "civic", label: "Civic", emoji: "🏛️", color: "#E01B22" },
  { slug: "crime", label: "Crime", emoji: "🚨", color: "#B91C1C" },
  { slug: "politics", label: "Politics", emoji: "🗳️", color: "#7C3AED" },
  { slug: "sport", label: "Sport", emoji: "🏏", color: "#059669" },
  { slug: "weather", label: "Weather", emoji: "🌧️", color: "#0284C7" },
];

// One demo account per role, so every screen can be opened and checked.
const DEMO_USERS = [
  { key: "superadmin", role: "superadmin", name: "Demo Superadmin", handle: "demo_superadmin", scope: [] },
  { key: "admin", role: "admin", name: "Demo Admin", handle: "demo_admin", scope: [] },
  { key: "moderator", role: "moderator", name: "Demo Moderator", handle: "demo_moderator", scope: ["durgapur", "asansol"] },
  { key: "reporter", role: "reporter", name: "Demo Reporter", handle: "demo_reporter", scope: ["durgapur"] },
  { key: "viewer", role: "viewer", name: "Demo Viewer", handle: "demo_viewer", scope: [] },
];

async function seedTenant() {
  await db.doc(`tenants/${TENANT_ID}`).set(
    {
      name: "G+ India News",
      slug: TENANT_ID,
      brandColor: "#E01B22",
      logoSvg: "",
      tagline: "Sach Ka Saamna, Sach Ke Sath",
      districts: DISTRICTS.map((d) => d.id),
      status: "active",
      createdAt: now,
    },
    { merge: true },
  );
  console.log(`tenant  ${TENANT_ID}`);
}

async function seedDistricts() {
  for (const d of DISTRICTS) {
    await db.doc(`districts/${d.id}`).set(
      {
        tenantId: TENANT_ID,
        name: d.name,
        nameLocal: {},
        stateId: d.stateId,
        geohashPrefix: "",
        videoCount: 0,
        status: "active",
      },
      { merge: true },
    );
    console.log(`district ${d.id}`);
  }
}

async function seedCategories() {
  for (const c of CATEGORIES) {
    await db.doc(`categories/${TENANT_ID}__${c.slug}`).set(
      { tenantId: TENANT_ID, ...c, status: "active", createdAt: now },
      { merge: true },
    );
    console.log(`category ${c.slug}`);
  }
}

/** Reuse the account when it already exists — this script is re-runnable. */
async function ensureAuthUser(email, displayName) {
  try {
    return await auth.getUserByEmail(email);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    return auth.createUser({ email, emailVerified: true, password: DEMO_PASSWORD, displayName });
  }
}

async function writeMembership(uid, role, scope) {
  await db.doc(`memberships/${uid}_${TENANT_ID}`).set(
    {
      uid,
      tenantId: TENANT_ID,
      role,
      districtScope: scope,
      trustScore: role === "viewer" ? 0 : 80,
      status: "active",
      publishedCount: 0,
      rejectedCount: 0,
      addedBy: "seed",
      createdAt: now,
    },
    { merge: true },
  );
}

async function seedDemoUsers() {
  for (const demo of DEMO_USERS) {
    const email = `${demo.key}@demo.gplusindianews.in`;
    const user = await ensureAuthUser(email, demo.name);

    await db.doc(`users/${user.uid}`).set(
      {
        uid: user.uid,
        email,
        displayName: demo.name,
        handle: demo.handle,
        avatarInitial: demo.name.charAt(0),
        photoURL: null,
        role: demo.role,
        isAdmin: demo.role === "admin" || demo.role === "superadmin",
        defaultTenantId: TENANT_ID,
        homeDistrictId: "durgapur",
        languages: ["hi", "bn"],
        createdAt: now,
        lastActiveAt: now,
      },
      { merge: true },
    );
    await db.doc(`usernames/${demo.handle}`).set({ uid: user.uid, createdAt: now }, { merge: true });
    await writeMembership(user.uid, demo.role, demo.scope);

    console.log(`demo     ${demo.role.padEnd(10)} ${email}  (password: ${DEMO_PASSWORD})`);
  }
}

/** Promote a real Google account. The account must have signed in at least once. */
async function promote(email) {
  let user;
  try {
    user = await auth.getUserByEmail(email);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
    console.error(`\n${email} has no Firebase account yet — sign in with Google once, then re-run.`);
    process.exitCode = 1;
    return;
  }

  await db.doc(`users/${user.uid}`).set(
    {
      uid: user.uid,
      email,
      displayName: user.displayName ?? email.split("@")[0],
      role: "superadmin",
      isAdmin: true,
      defaultTenantId: TENANT_ID,
      homeDistrictId: "durgapur",
      lastActiveAt: now,
    },
    { merge: true },
  );
  await writeMembership(user.uid, "superadmin", []);

  console.log(`\nsuperadmin  ${email}  (uid ${user.uid})`);
}

async function main() {
  console.log(`Seeding ${PROJECT_ID}\n`);
  await seedTenant();
  await seedDistricts();
  await seedCategories();
  if (!skipDemo) {
    console.log("");
    await seedDemoUsers();
  }
  if (promoteEmail) await promote(promoteEmail);
  console.log("\nDone. Sign out and back in for the new role to load.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
