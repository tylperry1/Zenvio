/**
 * Deterministic Help Center search.
 *
 * No AI, no network, no hidden ranking: the same query and articles always
 * produce the same ordered results. The public Help Center uses this directly,
 * so search works even when no AI provider is configured or approved.
 *
 * Pure module (no server imports) so it is unit-tested by `npm test`.
 */

/** Words people use that mean the same thing in this product. */
export const SYNONYMS = {
  cancel: ["cancellation", "cancelled", "canceled", "reschedule", "call off"],
  reschedule: ["move", "rebook", "change appointment", "postpone"],
  refund: ["refunds", "money back", "charged", "charge", "invoice", "billing"],
  invoice: ["receipt", "billing history", "statement"],
  password: ["signin", "sign in", "login", "log in", "reset", "credentials"],
  "sign in": ["signin", "login", "log in", "password"],
  timezone: ["time zone", "gmt", "utc", "dst", "daylight", "clock"],
  calendar: ["google", "outlook", "microsoft", "sync", "ical"],
  reminder: ["reminders", "notification", "notifications", "email", "follow up"],
  seats: ["seat", "members", "team members", "licenses", "licences"],
  card: ["smart card", "nfc", "qr", "digital card", "business card"],
  qr: ["qr code", "scan", "smart card"],
  wallet: ["apple wallet", "google wallet", "pass"],
  client: ["customer", "contact", "clients", "customer record"],
  team: ["teammate", "member", "staff", "collaborator"],
  plan: ["subscription", "pricing", "upgrade", "downgrade", "tier"],
  cancelplan: ["cancel subscription", "cancellation"],
  booking: ["book", "appointment", "schedule", "booking link", "booking page"],
  broken: ["error", "not working", "bug", "issue", "problem", "fails"],
  privacy: ["security", "data", "gdpr", "confidential", "access"],
  twofactor: ["2fa", "two factor", "two-factor", "mfa"],
  integration: ["connect", "sync", "plugin", "app"],
};

const PHRASES = Object.keys(SYNONYMS).filter((key) => key.includes(" "));

/** Lowercase, strip diacritics and most punctuation, collapse spacing. */
export function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9@./:+\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Crude but predictable stemming: enough for "bookings" → "booking". */
export function stem(word) {
  if (word.length <= 3) return word;
  for (const suffix of ["ations", "ation", "ings", "ing", "ies", "ied", "ers", "es", "ed", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      const base = word.slice(0, -suffix.length);
      if (suffix === "ies" || suffix === "ied") return base + "y";
      return base;
    }
  }
  return word;
}

export function tokenize(value) {
  return normalizeText(value)
    .split(" ")
    .filter((word) => word.length >= 2)
    .map(stem);
}

/** Bounded Levenshtein distance — returns limit + 1 once it is exceeded. */
export function editDistance(a, b, limit = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
      if (current[j] < best) best = current[j];
    }
    if (best > limit) return limit + 1;
    previous = current;
  }
  return previous[b.length];
}

/** Typo allowance grows with word length; short words must match exactly. */
export function typoAllowance(word) {
  if (word.length >= 9) return 2;
  if (word.length >= 5) return 1;
  return 0;
}

/** Markdown is stripped before indexing so syntax never matches a query. */
export function stripMarkdown(markdown) {
  return String(markdown ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[*_~>]/g, " ")
    .replace(/^\s*:::[a-z]+\s*$/gim, " ")
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Build the searchable representation once per request. */
export function indexArticle(article) {
  const title = article.title || "";
  const description = article.description || "";
  const keywords = Array.isArray(article.keywords) ? article.keywords.join(" ") : String(article.keywords || "");
  const category = article.categoryName || article.category?.name || article.categorySlug || article.category || "";
  const bodyText = stripMarkdown(article.body || "");
  const titleTokens = tokenize(title);
  const keywordTokens = tokenize(keywords);
  const descriptionTokens = tokenize(description);
  const categoryTokens = tokenize(category);
  const bodyTokens = tokenize(bodyText);
  const all = [...titleTokens, ...keywordTokens, ...descriptionTokens, ...categoryTokens, ...bodyTokens];
  return {
    article,
    title,
    description,
    category: String(article.categoryName || article.category?.name || article.categorySlug || article.category || ""),
    categorySlug: String(article.categorySlug || article.category?.slug || article.category || ""),
    slug: String(article.slug || ""),
    kind: String(article.kind || "article"),
    featured: article.featured === true,
    updatedAt: String(article.updatedAt || article.updated_at || ""),
    titleTokens,
    keywordTokens,
    descriptionTokens,
    categoryTokens,
    bodyTokens,
    bodyText,
    tokens: all,
    vocabulary: [...new Set(all)],
  };
}

function countMatches(tokens, term) {
  let count = 0;
  for (const token of tokens) if (token === term) count += 1;
  return count;
}

function startsWithTerm(tokens, term) {
  return tokens.some((token) => token.startsWith(term) && token !== term);
}

/** Resolve one query token to vocabulary terms, with expansions and a typo pass. */
function resolveToken(token, vocabulary) {
  const resolved = new Set([token]);
  for (const [key, values] of Object.entries(SYNONYMS)) {
    const keyTokens = tokenize(key);
    const valueTokens = values.flatMap((value) => tokenize(value));
    if (keyTokens.includes(token)) valueTokens.forEach((value) => resolved.add(value));
    if (valueTokens.includes(token)) keyTokens.forEach((value) => resolved.add(value));
  }
  if (vocabulary.has(token)) return { terms: [...resolved], fuzzy: false };
  const allowance = typoAllowance(token);
  if (allowance === 0) return { terms: [...resolved], fuzzy: false };
  const near = [...vocabulary].filter(
    (word) => Math.abs(word.length - token.length) <= allowance && editDistance(token, word, allowance) <= allowance,
  );
  if (!near.length) return { terms: [...resolved], fuzzy: false };
  // Deterministic choice: shortest distance, then alphabetical.
  near.sort((a, b) => editDistance(token, a, allowance) - editDistance(token, b, allowance) || a.localeCompare(b));
  near.slice(0, 3).forEach((word) => resolved.add(word));
  return { terms: [...resolved], fuzzy: true };
}

export function buildVocabulary(indexed) {
  const vocabulary = new Set();
  for (const item of indexed) for (const token of item.vocabulary) vocabulary.add(token);
  return vocabulary;
}

/** A short plain-text window around the first match, for result cards. */
export function excerptFor(item, terms, maxLength = 190) {
  const text = item.bodyText;
  if (!text) return "";
  const normalized = normalizeText(text);
  let position = -1;
  for (const term of terms) {
    const at = normalized.indexOf(term);
    if (at >= 0 && (position < 0 || at < position)) position = at;
  }
  if (position < 0) return text.slice(0, maxLength).trim() + (text.length > maxLength ? "…" : "");
  // Map normalized offset roughly back to the original text.
  const ratio = text.length / Math.max(normalized.length, 1);
  let start = Math.max(0, Math.round(position * ratio) - 45);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    if (space > 0 && space - start < 20) start = space + 1;
  }
  let end = Math.min(text.length, start + maxLength);
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > start) end = space;
  }
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/**
 * Rank published articles for a query.
 * Returns `{ results, terms, fuzzy }` where each result carries `score` and
 * `excerpt`. Returns an empty result set for a query with no matches.
 */
export function rankArticles(articles, query, options = {}) {
  const normalizedQuery = normalizeText(query).slice(0, 120);
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);
  const indexed = (articles || []).map(indexArticle);
  if (!normalizedQuery) return { results: [], terms: [], fuzzy: false, total: 0 };

  const vocabulary = buildVocabulary(indexed);
  const rawTokens = normalizedQuery.split(" ").filter(Boolean);
  const resolved = rawTokens.map((token) => resolveToken(stem(token), vocabulary));
  const terms = [...new Set(resolved.flatMap((entry) => entry.terms))];
  const fuzzy = resolved.some((entry) => entry.fuzzy);

  const scored = [];
  for (const item of indexed) {
    if (options.categorySlug && item.categorySlug !== options.categorySlug) continue;
    if (options.excludeKind && item.kind === options.excludeKind) continue;

    let score = 0;
    let matchedTokens = 0;

    for (const entry of resolved) {
      let tokenScore = 0;
      for (const term of entry.terms) {
        if (item.title.toLowerCase() === term) tokenScore = Math.max(tokenScore, 26);
        if (item.titleTokens.includes(term)) tokenScore = Math.max(tokenScore, 22);
        else if (startsWithTerm(item.titleTokens, term)) tokenScore = Math.max(tokenScore, 12);
        if (item.keywordTokens.includes(term)) tokenScore = Math.max(tokenScore, 15);
        if (item.categoryTokens.includes(term)) tokenScore = Math.max(tokenScore, 11);
        if (item.descriptionTokens.includes(term)) tokenScore = Math.max(tokenScore, 9);
        const bodyHits = countMatches(item.bodyTokens, term);
        if (bodyHits) tokenScore = Math.max(tokenScore, Math.min(bodyHits, 6) * 3 + 2);
      }
      if (tokenScore > 0) matchedTokens += 1;
      score += tokenScore;
    }

    // Every word must contribute, otherwise a single common word floods results.
    if (!matchedTokens) continue;
    if (rawTokens.length > 1 && matchedTokens < Math.ceil(rawTokens.length / 2)) score *= 0.4;

    if (item.title.toLowerCase().includes(normalizedQuery)) score += 30;
    if (item.description.toLowerCase().includes(normalizedQuery)) score += 12;
    if (item.bodyText.toLowerCase().includes(normalizedQuery)) score += 6;
    if (item.featured) score += 2;

    scored.push({
      id: item.article.id || item.slug,
      slug: item.slug,
      title: item.title,
      description: item.description,
      category: item.category,
      categorySlug: item.categorySlug,
      kind: item.kind,
      updatedAt: item.updatedAt,
      featured: item.featured,
      score: Math.round(score * 10) / 10,
      excerpt: excerptFor(item, terms),
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.featured) - Number(a.featured) ||
      String(b.updatedAt).localeCompare(String(a.updatedAt)) ||
      a.title.localeCompare(b.title),
  );

  return { results: scored.slice(0, limit), terms, fuzzy, total: scored.length };
}

/**
 * Typeahead suggestions. Empty query returns featured articles so the box is
 * never a dead end.
 */
export function suggestArticles(articles, query, options = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 6, 1), 12);
  if (!normalizeText(query)) {
    return (articles || [])
      .filter((article) => article.featured === true)
      .slice(0, limit)
      .map((article) => ({
        slug: article.slug,
        title: article.title,
        category: article.categoryName || article.category?.name || article.categorySlug || "",
        description: article.description || "",
      }));
  }
  return rankArticles(articles, query, { limit }).results.map((result) => ({
    slug: result.slug,
    title: result.title,
    category: result.category,
    description: result.description,
    excerpt: result.excerpt,
  }));
}

/**
 * Split text into segments so a renderer can mark matches without HTML.
 * Never returns markup — the caller renders React text nodes.
 */
export function highlightSegments(text, terms) {
  const value = String(text ?? "");
  const usable = (terms || [])
    .map((term) => String(term || "").trim())
    .filter((term) => term.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (!value || !usable.length) return [{ text: value, match: false }];
  const escaped = usable.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")})`, "gi");
  const segments = [];
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) segments.push({ text: value.slice(last, at), match: false });
    segments.push({ text: match[0], match: true });
    last = at + match[0].length;
  }
  if (last < value.length) segments.push({ text: value.slice(last), match: false });
  return segments.length ? segments : [{ text: value, match: false }];
}

/** Build a table of contents from a markdown body (h2/h3 only). */
export function tableOfContents(markdown) {
  const lines = String(markdown ?? "").split("\n");
  const items = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const level = match[1].length;
    const text = match[2].replace(/[*_`]/g, "").trim();
    items.push({ level, text, id: headingId(text) });
  }
  return items;
}

export function headingId(text) {
  return normalizeText(text)
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
}
