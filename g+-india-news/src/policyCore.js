// Plain JavaScript because the connector (api/) runs it too, without a build.
// Deterministic newsroom policy. No model decides what is safe to publish:
// the word list below is repeated in firestore.rules (`sensitive`), which is
// what actually blocks a publish. Keep the two lists identical.

const SENSITIVE_EN =
  /\b(kill|killed|killing|dead|death|dies|murder|rape|raped|molest|suicide|terror|terrorist|blast|bomb|riot|communal|lynch|lynched|caste|blasphemy|minor|minors|election|elections|poll|polls|court|verdict|arrested|accused|leaked|coup|war)\b/i;
const SENSITIVE_LOCAL =
  /हत्या|मौत|बलात्कार|दुष्कर्म|आत्महत्या|दंगा|सांप्रदायिक|चुनाव|गिरफ्तार|धमाका|नाबालिग|খুন|মৃত্যু|ধর্ষণ|আত্মহত্যা|দাঙ্গা|সাম্প্রদায়িক|নির্বাচন|ভোট|গ্রেফতার|বিস্ফোরণ|নাবালিকা/;

/** @param {string} title @param {string} [summary] @returns {boolean} */
export function isSensitive(title, summary = "") {
  const text = `${title} ${summary}`;
  return SENSITIVE_EN.test(text) || SENSITIVE_LOCAL.test(text);
}

// Primary or openly licensed publishers. Everything else needs a full review.
const TRUSTED = ["un.org", "who.int", "worldbank.org", "reliefweb.int", "imf.org", "nasa.gov", "wikinews.org", "europa.eu"];
// Aggregators: their links hide the real source, so they are never accepted.
const BLOCKED = ["news.google.com", "news.yahoo.com", "msn.com", "flipboard.com"];

/** @param {string} url @returns {string} */
export function hostOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}
/** @param {string} host @param {string[]} list */
const within = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));

/**
 * A: trusted source, quick check. B: normal review. C: second person required.
 * @param {string} title @param {string} summary @param {string} url
 * @returns {"A" | "B" | "C" | "blocked"}
 */
export function riskClass(title, summary, url) {
  const host = hostOf(url);
  if (!host || within(host, BLOCKED)) return "blocked";
  if (isSensitive(title, summary)) return "C";
  return within(host, TRUSTED) ? "A" : "B";
}

/** Same story, same key: drops tracking parameters, fragments and `www.`.
 * @param {string} url @returns {string} */
export function canonicalUrl(url) {
  const u = new URL(url);
  u.hash = "";
  u.hostname = u.hostname.replace(/^www\./, "");
  for (const key of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|ocid|cmpid)/i.test(key)) u.searchParams.delete(key);
  return u.toString().replace(/\/$/, "");
}

/** @param {string} s */
const words = (s) => new Set(s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2));
/** Two headlines about the same event, by shared words (Jaccard ≥ 0.6).
 * @param {string} a @param {string} b @returns {boolean} */
export function sameStory(a, b) {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared) >= 0.6;
}
