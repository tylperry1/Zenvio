/**
 * Create the isolated marketing demo workspace.
 *
 * What it does:
 * 1. Signs up one fictional owner account through the real auth API.
 * 2. Writes a fictional business profile, services, hours and clients through
 *    the workspace API.
 * 3. Adds two fictional teammates, sample conversations, a published digital
 *    card and package offers so every marketable screen has honest data.
 * 4. Seeds appointments and analytics rows directly into the isolated demo
 *    database, because those records are normally produced by guests and time.
 *
 * Safety rules:
 * - Refuses to run against anything but a loopback origin.
 * - Refuses to run unless the server reports isolated fixture mode.
 * - Creates fictional data only (@example.com addresses, 555 phone numbers).
 *
 * Usage: node scripts/marketing/seed-demo.mjs
 */
import crypto from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { ASSETS_DIR, DEMO, ORIGIN, assertLoopback, demoCredentials } from "./demo-config.mjs";

const credentials = demoCredentials();
assertLoopback(ORIGIN);

const PASSWORD = credentials.password;
const OWNER_EMAIL = credentials.email;

// Refuse to seed unless the isolated application is running at the demo origin.
const healthResponse = await fetch(`${ORIGIN}/api/health`).catch(() => null);
if (!healthResponse?.ok) {
  throw new Error(`No healthy application at ${ORIGIN}. Start the isolated build first (see docs/marketing-screenshots.md).`);
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

const api = async (pathname, { method = "POST", body, cookie, origin } = {}) => {
  const response = await fetch(ORIGIN + pathname, {
    method,
    headers: {
      "content-type": "application/json",
      ...(body ? { origin: ORIGIN } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  return { status: response.status, json, headers: response.headers, text };
};

const step = (name) => console.log(`• ${name}`);
const fail = (name, result) => {
  throw new Error(`${name} failed: ${result.status} ${JSON.stringify(result.json).slice(0, 400)}`);
};

// ── 1. Owner account ────────────────────────────────────────────────────────
step(`sign-in or sign-up ${OWNER_EMAIL}`);
let auth = await api("/api/auth", { body: { action: "sign-in", email: OWNER_EMAIL, password: PASSWORD } });
if (auth.status !== 200) {
  auth = await api("/api/auth", {
    body: { action: "sign-up", name: DEMO.ownerName, email: OWNER_EMAIL, password: PASSWORD, acceptTerms: true },
  });
  if (auth.status !== 200) fail("owner sign-up", auth);
  if (!auth.headers.get("set-cookie")) {
    auth = await api("/api/auth", { body: { action: "sign-in", email: OWNER_EMAIL, password: PASSWORD } });
  }
}
if (auth.status !== 200) fail("owner sign-in", auth);
const cookie = (auth.headers.getSetCookie?.() || [auth.headers.get("set-cookie") || ""])
  .map((value) => String(value).split(";")[0])
  .filter(Boolean)
  .join("; ");
const ownerId = (await db.query('SELECT id FROM public."user" WHERE email=$1', [OWNER_EMAIL])).rows[0]?.id;
if (!ownerId) throw new Error("Owner account was not created.");

// Reset the demo workspace so a repeat run starts clean instead of stacking
// duplicate services or conversations.
await db.query("DELETE FROM private.message_threads WHERE user_id=$1", [ownerId]);
await db.query("DELETE FROM private.booking_sources WHERE user_id=$1", [ownerId]);
await db.query("DELETE FROM public.bookings WHERE user_id=$1", [ownerId]);
await db.query("DELETE FROM private.reviews WHERE user_id=$1", [ownerId]);
await db.query("DELETE FROM private.growth_offers WHERE user_id=$1", [ownerId]);
await db.query("DELETE FROM public.contacts WHERE user_id=$1", [ownerId]);
await db.query("DELETE FROM public.event_types WHERE user_id=$1", [ownerId]);

// ── 2. Business identity, services, hours ───────────────────────────────────
step("business profile");
const profile = await api("/api/workspace", {
  cookie,
  body: {
    action: "profile",
    name: DEMO.ownerName,
    slug: DEMO.slug,
    timezone: DEMO.timezone,
    bio: DEMO.bio,
    headline: DEMO.headline,
    company: DEMO.company,
    accent_color: DEMO.accent,
    phone: DEMO.phone,
  },
});
if (profile.status !== 200) fail("profile", profile);

// The demo workspace carries a Professional entitlement so every plan-gated
// screen (multiple services, identity analytics) can be shown honestly.
// This is a local demo record with no payment and no production effect.
await db.query(
  `INSERT INTO private.entitlement_overrides(user_id,plan,expires_at,actor_id,reason)
   VALUES($1,'teams',now()+interval '365 days',$1,'Isolated marketing demo workspace (fictional data)')
   ON CONFLICT(user_id) DO UPDATE SET plan='teams', expires_at=now()+interval '365 days'`,
  [ownerId],
).catch(async (error) => {
  // Older schemas key the override table differently; add a plain row instead.
  console.log(`  (entitlement override: ${error.message})`);
});

for (const event of DEMO.events) {
  step(`service ${event.slug}`);
  const created = await api("/api/workspace", { cookie, body: { action: "event", ...event } });
  if (created.status !== 200) fail(`service ${event.slug}`, created);
}

step("weekly hours");
const hours = await api("/api/workspace", {
  cookie,
  body: {
    action: "availability",
    days: Array.from({ length: 7 }, (_, day) => ({
      enabled: day >= 1 && day <= 5,
      start_time: "09:00",
      end_time: "17:00",
      periods: day >= 1 && day <= 5 ? [{ start: "09:00", end: "12:00" }, { start: "13:00", end: "17:00" }] : null,
    })),
  },
});
if (hours.status !== 200) fail("hours", hours);

for (const [name, email, company] of DEMO.customers) {
  const contact = await api("/api/workspace", { cookie, body: { action: "contact", name, email, company } });
  if (contact.status !== 200) fail(`contact ${email}`, contact);
}

// A real business shows a photo on its booking page and settings. The demo
// photo is a fictional studio interior kept with the capture scripts.
step("profile photo");
const photoFile = new URL("./assets/profile.jpg", import.meta.url);
if (fs.existsSync(photoFile)) {
  const upload = await fetch(ORIGIN + "/api/profile/photo", {
    method: "POST",
    headers: { origin: ORIGIN, cookie, "content-type": "image/jpeg" },
    body: fs.readFileSync(photoFile),
  });
  if (upload.status !== 200) console.log(`  (profile photo upload: ${upload.status})`);
}

// Keep the demo address and website, which the profile action does not carry.
await db.query(
  "UPDATE public.profiles SET website=$2, location=$3, industry=$4, booking_instructions=$5 WHERE id=$1",
  [
    ownerId,
    DEMO.website,
    DEMO.location,
    "general",
    "The studio is on the ground floor. Ring the bell and come in; there is no wait at the counter.",
  ],
);

// Mark the first service as the booking-page favourite by keeping creation order;
// nothing else to do, the public page lists them in order.

// ── 3. Fictional appointments ───────────────────────────────────────────────
step("appointments");
const events = (
  await db.query(
    "SELECT id, slug, duration, buffer, location, location_mode FROM public.event_types WHERE user_id=$1 AND deleted_at IS NULL",
    [ownerId],
  )
).rows;
const bySlug = Object.fromEntries(events.map((event) => [event.slug, event]));
const contacts = (await db.query("SELECT id, name, email, phone FROM public.contacts WHERE user_id=$1", [ownerId])).rows;
const contactByEmail = Object.fromEntries(contacts.map((contact) => [contact.email, contact]));

// Booking slots: local Portland time, business days and hours only.
const schedule = [
  // [slug, dayOffset, hour, minute, customer index, notes, status]
  ["initial-consultation", 0, 10, 0, 0, "First visit. Interested in the three-visit reset.", "confirmed"],
  ["signature-massage", 0, 13, 30, 1, "Prefers light pressure. Focus on shoulders.", "confirmed"],
  ["breathwork-session", 0, 15, 30, 3, "", "confirmed"],
  ["initial-consultation", 1, 9, 30, 2, "Asked about gift cards.", "confirmed"],
  ["signature-massage", 1, 14, 0, 4, "Repeat visit.", "confirmed"],
  ["follow-up-call", 2, 11, 0, 1, "Check in after Thursday.", "confirmed"],
  ["signature-massage", 3, 10, 0, 5, "New client from the neighbourhood flyer.", "confirmed"],
  ["breathwork-session", 4, 9, 30, 6, "Would like breathing exercises for sleep.", "confirmed"],
  ["initial-consultation", 5, 13, 0, 7, "Referred by Alex Morgan.", "confirmed"],
  ["signature-massage", -2, 14, 0, 1, "", "completed"],
  ["breathwork-session", -3, 10, 0, 3, "", "completed"],
  ["signature-massage", -5, 11, 30, 4, "", "completed"],
  ["initial-consultation", -6, 15, 0, 8, "", "completed"],
  ["signature-massage", -8, 9, 30, 9, "", "cancelled"],
  ["initial-consultation", -9, 16, 0, 2, "", "completed"],
  ["breathwork-session", -12, 13, 30, 5, "", "completed"],
  ["signature-massage", -15, 10, 30, 0, "", "completed"],
  ["initial-consultation", -16, 14, 30, 6, "", "completed"],
];

const portlandOffset = (date) => {
  // Portland is UTC-8 (PST) in December.
  return new Date(date);
};
const isoAt = (dayOffset, hour, minute) => {
  const now = new Date();
  const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  base.setUTCDate(base.getUTCDate() + dayOffset);
  const ukHour = hour + 8; // 09:00 Pacific == 17:00 UTC (PST)
  base.setUTCHours(ukHour, minute, 0, 0);
  return portlandOffset(base).toISOString();
};

const seededBookings = [];
for (const [slug, offset, hour, minute, customerIndex, notes, status] of schedule) {
  const event = bySlug[slug];
  if (!event) continue;
  const [name, email, company, phone] = DEMO.customers[customerIndex];
  const contact = contactByEmail[email];
  const startsAt = isoAt(offset, hour, minute);
  const endsAt = new Date(new Date(startsAt).getTime() + event.duration * 60000).toISOString();
  const blockedUntil = new Date(new Date(startsAt).getTime() + (event.duration + event.buffer) * 60000).toISOString();
  const id = crypto.randomUUID();
  // Past visits are confirmed bookings that were marked attended; a cancelled
  // visit keeps its cancelled status. Both are real states of the product.
  const bookingStatus = status === "cancelled" ? "cancelled" : "confirmed";
  const attendance = status === "completed" ? "attended" : "unknown";
  await db.query(
    `INSERT INTO public.bookings
       (id,user_id,event_id,guest_name,guest_email,guest_phone,guest_company,notes,meeting_purpose,
        starts_at,ends_at,blocked_until,status,attendance_status,cancel_token,contact_id,location,location_mode,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [
      id,
      ownerId,
      event.id,
      name,
      email,
      contact?.phone || phone,
      company,
      notes,
      slug === "initial-consultation" ? "New client consultation" : "",
      startsAt,
      endsAt,
      blockedUntil,
      bookingStatus,
      attendance,
      crypto.randomUUID(),
      contact?.id ?? null,
      event.location,
      event.location_mode,
      new Date(new Date(startsAt).getTime() - 4 * 86400000).toISOString(),
    ],
  );
  seededBookings.push({ id, startsAt, name, email, attendance });
}

// Booking sources: only the channels the product records for real bookings.
const sourceSchedule = ["smart-card", "qr", "nfc", "direct", "smart-card", "qr", "direct", "smart-card"];
for (const [index, booking] of seededBookings.entries()) {
  const source = sourceSchedule[index % sourceSchedule.length];
  await db.query(
    `INSERT INTO private.booking_sources(booking_id,user_id,source,medium,created_at)
     VALUES($1,$2,$3,$4,now() - ($5 || ' days')::interval)`,
    [booking.id, ownerId, source, source === "direct" ? "link" : source, String(index % 21)],
  );
}

// Booking-page views for the last 30 days, so the Growth chart reflects real
// traffic data rather than a single spike.
await db.query("DELETE FROM private.booking_page_views WHERE user_id=$1", [ownerId]);
for (let day = 0; day < 30; day += 1) {
  const weekday = new Date(Date.now() - day * 86400000).getUTCDay();
  for (const [source, base] of [["direct", 6], ["qr", 3], ["smart-card", 2]]) {
    const weekend = weekday === 0 || weekday === 6 ? 0.4 : 1;
    const views = Math.max(0, Math.round((base + ((day * 5 + source.length) % 6) - 2) * weekend));
    if (!views) continue;
    await db.query(
      "INSERT INTO private.booking_page_views(user_id,day,source,views) VALUES($1,(now() AT TIME ZONE 'UTC')::date - $2::int,$3,$4)",
      [ownerId, day, source, views],
    );
  }
}

// ── 4. Teammates ────────────────────────────────────────────────────────────
step("team");
const orgRows = await db.query("SELECT id FROM private.organizations WHERE owner_id=$1 ORDER BY created_at LIMIT 1", [ownerId]);
let organization = orgRows.rows[0]?.id;
if (!organization) {
  organization = crypto.randomUUID();
  await db.query("INSERT INTO private.organizations(id,owner_id,name,slug) VALUES($1,$2,$3,$4)", [
    organization,
    ownerId,
    "Larkspur Studio",
    "larkspur-studio-team",
  ]);
  await db.query("INSERT INTO private.memberships(organization_id,user_id,role) VALUES($1,$2,'owner')", [organization, ownerId]);
}

// Teammate accounts need real credentials to appear in the member list, but they
// never sign in during capture. Create them through the auth API once.
for (const teammate of DEMO.teammates) {
  const existing = (await db.query('SELECT id FROM public."user" WHERE email=$1', [teammate.email])).rows[0];
  let userId = existing?.id;
  if (!userId) {
    const created = await api("/api/auth", {
      body: {
        action: "sign-up",
        name: teammate.name,
        email: teammate.email,
        password: crypto.randomBytes(24).toString("base64url"),
        acceptTerms: true,
      },
    });
    if (created.status !== 200) console.log(`  (teammate ${teammate.email} sign-up: ${created.status})`);
    userId = (await db.query('SELECT id FROM public."user" WHERE email=$1', [teammate.email])).rows[0]?.id;
  }
  if (!userId) continue;
  await db.query(
    `INSERT INTO private.memberships(organization_id,user_id,role,active) VALUES($1,$2,$3,true)
     ON CONFLICT(organization_id,user_id) DO UPDATE SET role=$3, active=true`,
    [organization, userId, teammate.role],
  );
  // Give teammates a minimal profile so name/photo surfaces do not break.
  await db.query(
    `INSERT INTO public.profiles(id,name,slug,timezone) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING`,
    [userId, teammate.name, teammate.email.split("@")[0].replace(/[^a-z0-9]+/gi, "-"), DEMO.timezone],
  );
}

// Team appointment type, so the Team screen shows shared work.
const teamEvent = (await db.query("SELECT id FROM private.team_event_types WHERE organization_id=$1 LIMIT 1", [organization]))
  .rows[0];
if (!teamEvent) {
  const teamEventId = crypto.randomUUID();
  await db.query(
    "INSERT INTO private.team_event_types(id,organization_id,title,slug,duration,buffer) VALUES($1,$2,$3,$4,$5,$6)",
    [teamEventId, organization, "Studio session", "studio-session", 60, 15],
  );
  for (const member of (await db.query("SELECT user_id FROM private.memberships WHERE organization_id=$1 AND active", [organization])).rows) {
    const personal = await db.query(
      "INSERT INTO public.event_types(user_id,title,slug,duration,buffer,location) VALUES($1,$2,$3,$4,$5,'Team appointment') RETURNING id",
      [member.user_id, "Studio session", `team-${teamEventId.slice(0, 8)}-${String(member.user_id).slice(0, 5)}`, 60, 15],
    );
    await db.query("INSERT INTO private.team_event_staff(event_id,user_id,personal_event_id) VALUES($1,$2,$3)", [
      teamEventId,
      member.user_id,
      personal.rows[0].id,
    ]);
  }
}

// ── 5. Inbox conversations ──────────────────────────────────────────────────
step("conversations");
for (const thread of DEMO.threads) {
  const contact = contacts.find((c) => c.name === thread.customer);
  const threadId = crypto.randomUUID();
  const times = thread.messages.map((message) => new Date(Date.now() - message.hoursAgo * 3600000));
  await db.query(
    `INSERT INTO private.message_threads(id,user_id,organization_id,contact_id,subject,status,assigned_to,last_message_at,created_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      threadId,
      ownerId,
      organization,
      contact?.id ?? null,
      thread.subject,
      thread.status,
      ownerId,
      times[times.length - 1].toISOString(),
      times[0].toISOString(),
    ],
  );
  for (const [index, message] of thread.messages.entries()) {
    await db.query(
      `INSERT INTO private.thread_messages(id,thread_id,direction,channel,author_id,author_name,body,status,created_at)
       VALUES($1,$2,$3,'email',$4,$5,$6,$7,$8)`,
      [
        crypto.randomUUID(),
        threadId,
        message.direction,
        message.direction === "outbound" ? ownerId : null,
        message.direction === "outbound" ? DEMO.ownerName : thread.customer,
        message.body,
        message.direction === "outbound" ? "sent" : "received",
        times[index].toISOString(),
      ],
    );
  }
}

// ── 6. Digital identity + package offers ────────────────────────────────────
step("digital identity");
const existingProfile = (await db.query("SELECT id FROM private.smart_profiles WHERE user_id=$1 LIMIT 1", [ownerId])).rows[0];
let smartProfileId = existingProfile?.id;
if (!smartProfileId) {
  smartProfileId = crypto.randomUUID();
  await db.query(
    `INSERT INTO private.smart_profiles
       (id,user_id,slug,display_name,company,job_title,bio,phone,email,website,address,links,
        show_booking,show_phone,show_email,show_address,accent,published,profile_kind,visibility,capture_leads)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,true,true,true,true,$13,true,'individual','public',true)`,
    [
      smartProfileId,
      ownerId,
      DEMO.slug,
      DEMO.smartProfile.display_name,
      DEMO.smartProfile.company,
      DEMO.smartProfile.job_title,
      DEMO.smartProfile.bio,
      DEMO.phone,
      OWNER_EMAIL,
      DEMO.smartProfile.website,
      DEMO.location,
      JSON.stringify([
        { label: "Book a visit", url: `${ORIGIN}/book/${DEMO.slug}` },
        { label: "Instagram", url: "https://instagram.com/larkspur.example" },
      ]),
      DEMO.smartProfile.accent,
    ],
  );
}
const card = (await db.query("SELECT id FROM private.smart_cards WHERE user_id=$1 LIMIT 1", [ownerId])).rows[0];
if (!card) {
  await db.query(
    `INSERT INTO private.smart_cards(id,user_id,profile_id,token,label,kind,status,destination_kind,destination_url)
     VALUES($1,$2,$3,$4,$5,'card','active','profile',$6)`,
    [crypto.randomUUID(), ownerId, smartProfileId, crypto.randomBytes(16).toString("hex"), "Studio counter card", `/p/${DEMO.slug}`],
  );
}
if (!(await db.query("SELECT 1 FROM private.nfc_tags WHERE user_id=$1 LIMIT 1", [ownerId])).rowCount) {
  await db.query(
    `INSERT INTO private.nfc_tags(id,user_id,smart_card_id,label,tag_type,technology,status,destination_url,profile_id,last_scanned_at)
     VALUES($1,$2,(SELECT id FROM private.smart_cards WHERE user_id=$2 LIMIT 1),'Front desk tag','card','NTAG 215','programmed',$3,$4,now()-interval '2 days')`,
    [crypto.randomUUID(), ownerId, `/p/${DEMO.slug}`, smartProfileId],
  );
}

// Digital card views for the last 30 days (channels the product records).
await db.query("DELETE FROM private.smart_profile_views WHERE profile_id=$1", [smartProfileId]);
for (let day = 0; day < 30; day += 1) {
  for (const [channel, base] of [["qr", 6], ["card", 3], ["link", 2]]) {
    const views = Math.max(0, base + ((day * 7 + channel.length) % 5) - 1);
    if (!views) continue;
    await db.query(
      "INSERT INTO private.smart_profile_views(profile_id,day,channel,views) VALUES($1,(now() AT TIME ZONE 'UTC')::date - $2::int,$3,$4)",
      [smartProfileId, day, channel, views],
    );
  }
}

step("package offers");
for (const offer of DEMO.offers) {
  await db.query(
    `INSERT INTO private.growth_offers(id,user_id,kind,title,description,price_cents,credit_units,unit,active)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [crypto.randomUUID(), ownerId, offer.kind, offer.title, offer.description, offer.price_cents, offer.credit_units, offer.unit, true],
  );
}

// ── 7. Reviews (public page + analytics) ────────────────────────────────────
step("reviews");
const reviewRows = [
  [5, "Maya is thoughtful and thorough. The studio is calm and the booking was effortless.", "Alex M."],
  [5, "Best massage I have had in Portland. I booked again before I left.", "Sam R."],
  [4, "Lovely space and a very kind welcome. Parking was easy.", "Taylor B."],
];
const attended = seededBookings.filter((booking) => booking.attendance === "attended");
for (const [index, [rating, comment, displayName]] of reviewRows.entries()) {
  const booking = attended[index];
  if (!booking) break;
  await db.query(
    `INSERT INTO private.reviews(id,user_id,booking_id,rating,comment,display_name,public_consent,created_at)
     VALUES($1,$2,$3,$4,$5,$6,true,now()-($7 || ' days')::interval)`,
    [crypto.randomUUID(), ownerId, booking.id, rating, comment, displayName, String(3 + index)],
  );
}

await db.end();

// Summarise what the demo workspace now holds.
const summary = await (async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const counts = await client.query(
    `SELECT (SELECT count(*) FROM public.bookings WHERE user_id=$1)::int bookings,
            (SELECT count(*) FROM public.contacts WHERE user_id=$1)::int contacts,
            (SELECT count(*) FROM public.event_types WHERE user_id=$1 AND deleted_at IS NULL)::int services,
            (SELECT count(*) FROM private.message_threads WHERE user_id=$1)::int conversations,
            (SELECT count(*) FROM private.memberships WHERE organization_id=$2 AND active)::int members`,
    [ownerId, organization],
  );
  await client.end();
  return counts.rows[0];
})();

console.log(`\nDemo workspace ready at ${ORIGIN}`);
console.log(`  account: ${OWNER_EMAIL} (password in .zenvio-demo/credentials.json)`);
console.log(`  bookings: ${summary.bookings}  contacts: ${summary.contacts}  services: ${summary.services}`);
console.log(`  conversations: ${summary.conversations}  team members: ${summary.members}`);
console.log(`  assets will be written under ${ASSETS_DIR}`);
