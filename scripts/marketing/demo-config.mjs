/**
 * Shared configuration for the marketing screenshot system.
 *
 * Everything here describes a fictional demo business. No production data,
 * credentials or customer records are used. The demo account is created in an
 * isolated local Postgres database by `seed-demo.mjs`, and the generated
 * password is written to `.zenvio-demo/credentials.json` (git-ignored).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const ROOT = process.cwd();
export const ASSETS_DIR = path.join(ROOT, "ZENVIO-MARKETING-ASSETS");
export const STATE_DIR = path.join(ROOT, ".zenvio-demo");
export const CREDENTIALS_FILE = path.join(STATE_DIR, "credentials.json");

/** The demo origin must stay loopback: this system never touches production. */
export const ORIGIN = (process.env.CAPTURE_ORIGIN || "http://localhost:3111").replace(/\/$/, "");

function assertLoopback(origin) {
  const host = new URL(origin).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(
      `Refusing to run against ${origin}. The marketing capture system only runs against a local, isolated demo build.`,
    );
  }
}

export function demoCredentials() {
  if (process.env.ZENVIO_DEMO_EMAIL && process.env.ZENVIO_DEMO_PASSWORD) {
    return { email: process.env.ZENVIO_DEMO_EMAIL, password: process.env.ZENVIO_DEMO_PASSWORD };
  }
  try {
    return JSON.parse(fs.readFileSync(CREDENTIALS_FILE, "utf8"));
  } catch {
    const credentials = {
      email: "maya.ellison@example.com",
      password: crypto.randomBytes(24).toString("base64url"),
    };
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(CREDENTIALS_FILE, JSON.stringify(credentials, null, 2) + "\n", { mode: 0o600 });
    return credentials;
  }
}

/** The fictional business this library demonstrates. */
export const DEMO = {
  ownerName: "Maya Ellison",
  email: "maya.ellison@example.com",
  company: "Larkspur Studio",
  slug: "larkspur-studio",
  headline: "Boutique wellness studio in Portland, Oregon.",
  bio: "Larkspur Studio is a small wellness studio for massage, breathwork and slow, useful conversations. Book a visit and we will take it from there.",
  phone: "+1 503 555 0147",
  timezone: "America/Los_Angeles",
  accent: "#2F5D50",
  website: "https://larkspur.example.com",
  location: "418 SE Ash Street, Portland, OR",
  teammates: [
    { name: "Jordan Lee", email: "jordan.lee@example.com", role: "administrator" },
    { name: "Priya Raman", email: "priya.raman@example.com", role: "staff" },
  ],
  events: [
    {
      title: "Initial consultation",
      slug: "initial-consultation",
      description:
        "A relaxed 30 minutes to talk through what you need and find the right next step. No pressure, no preparation required.",
      duration: 30,
      buffer: 15,
      color: "#2F5D50",
      location: "Larkspur Studio",
      location_mode: "at_business",
      active: true,
    },
    {
      title: "Signature massage",
      slug: "signature-massage",
      description:
        "Sixty minutes of focused bodywork in the studio. Arrive ten minutes early, leave slowly.",
      duration: 60,
      buffer: 15,
      color: "#7A5C3E",
      location: "Larkspur Studio",
      location_mode: "at_business",
      active: true,
    },
    {
      title: "Breathwork session",
      slug: "breathwork-session",
      description:
        "Guided breathing practice for rest and focus. Comfortable clothes recommended.",
      duration: 45,
      buffer: 15,
      color: "#3E5C7A",
      location: "Larkspur Studio",
      location_mode: "at_business",
      active: true,
    },
    {
      title: "Follow-up call",
      slug: "follow-up-call",
      description: "A short call to check in after your visit.",
      duration: 15,
      buffer: 15,
      color: "#6B5B95",
      location: "Phone call",
      location_mode: "virtual",
      active: true,
    },
  ],
  customers: [
    ["Alex Morgan", "alex.morgan@example.com", "Studio North", "+1 503 555 0110"],
    ["Sam Rivera", "sam.rivera@example.com", "Independent", "+1 503 555 0111"],
    ["Taylor Brooks", "taylor.brooks@example.com", "Brook & Co.", "+1 503 555 0112"],
    ["Jordan Whitfield", "jordan.whitfield@example.com", "Sunday Studio", "+1 503 555 0113"],
    ["Rowan Patel", "rowan.patel@example.com", "Fieldnote Design", "+1 503 555 0114"],
    ["Casey Nguyen", "casey.nguyen@example.com", "Cedar Health", "+1 503 555 0115"],
    ["Morgan Ellis", "morgan.ellis@example.com", "Ellis Ceramics", "+1 503 555 0116"],
    ["Avery Thompson", "avery.thompson@example.com", "Northline", "+1 503 555 0117"],
    ["Riley Chen", "riley.chen@example.com", "Independent", "+1 503 555 0118"],
    ["Jamie Alvarez", "jamie.alvarez@example.com", "Alvarez Coaching", "+1 503 555 0119"],
  ],
  threads: [
    {
      customer: "Alex Morgan",
      subject: "Alex Morgan",
      status: "pending_response",
      messages: [
        { direction: "inbound", body: "Hi Maya, I would love to book a massage for next week. Do you have anything late in the day?", hoursAgo: 26 },
        { direction: "outbound", body: "Hi Alex, good to hear from you. Thursday at 4:00 pm is open, and I have held it for you. Want me to confirm it?", hoursAgo: 23 },
        { direction: "inbound", body: "Thursday at 4 works. Thank you!", hoursAgo: 2 },
      ],
    },
    {
      customer: "Sam Rivera",
      subject: "Sam Rivera",
      status: "open",
      messages: [
        { direction: "inbound", body: "Thanks for the session yesterday. My shoulders have not felt this good in months.", hoursAgo: 8 },
        { direction: "outbound", body: "That is so good to hear, Sam. See you in three weeks.", hoursAgo: 5 },
      ],
    },
    {
      customer: "Taylor Brooks",
      subject: "Taylor Brooks",
      status: "open",
      messages: [
        { direction: "inbound", body: "Do you offer gift cards? I would like to get one for a friend.", hoursAgo: 31 },
        { direction: "outbound", body: "We do. I will send the link with your visit notes tonight.", hoursAgo: 28 },
        { direction: "inbound", body: "Perfect, thank you.", hoursAgo: 27 },
      ],
    },
    {
      customer: "Rowan Patel",
      subject: "Rowan Patel",
      status: "closed",
      messages: [
        { direction: "inbound", body: "Confirming the breathwork session on Friday is still on?", hoursAgo: 74 },
        { direction: "outbound", body: "Yes, Friday at 10:00 am. You are on the list.", hoursAgo: 72 },
      ],
    },
    {
      customer: "Casey Nguyen",
      subject: "Casey Nguyen",
      status: "open",
      messages: [
        { direction: "inbound", body: "I need to move my appointment. Something came up at the clinic.", hoursAgo: 11 },
      ],
    },
  ],
  offers: [
    {
      kind: "package",
      title: "Three-visit reset",
      description: "Three sixty-minute massage visits, used within six months. Contact the studio to book each visit.",
      price_cents: 25500,
      credit_units: 3,
      unit: "VISITS",
    },
    {
      kind: "package",
      title: "Breathwork foundation",
      description: "Four guided breathwork sessions to build a simple daily practice.",
      price_cents: 18000,
      credit_units: 4,
      unit: "SESSIONS",
    },
  ],
  smartProfile: {
    display_name: "Maya Ellison",
    company: "Larkspur Studio",
    job_title: "Founder & bodyworker",
    bio: "Massage, breathwork and unhurried conversations in south-east Portland.",
    website: "https://larkspur.example.com",
    accent: "#2F5D50",
  },
};

export const VIEWPORTS = {
  "mobile-390": { width: 390, height: 844, kind: "Mobile", label: "iPhone 15 (390 x 844)", scale: 2, isMobile: true },
  "mobile-430": { width: 430, height: 932, kind: "Mobile", label: "iPhone 15 Pro Max (430 x 932)", scale: 2, isMobile: true },
  "tablet-768": { width: 768, height: 1024, kind: "Tablet", label: "iPad Mini (768 x 1024)", scale: 2, isMobile: true },
  "desktop-1440": { width: 1440, height: 900, kind: "Desktop", label: "Laptop (1440 x 900)", scale: 2, isMobile: false },
  "desktop-1920": { width: 1920, height: 1080, kind: "Desktop", label: "Full HD (1920 x 1080)", scale: 2, isMobile: false },
};

/** Feature folders and the routes that belong to them. */
export const SHOTS = [
  {
    feature: "Dashboard",
    slug: "dashboard",
    route: "/app",
    ready: "h1",
    expect: /Larkspur Studio|Good (morning|afternoon|evening)|Today/i,
    viewports: ["desktop-1440", "desktop-1920", "tablet-768", "mobile-390", "mobile-430"],
    fullPage: true,
  },
  {
    feature: "Calendar",
    slug: "calendar",
    route: "/app/calendar",
    ready: "h1",
    expect: /Calendar/i,
    action: "calendar-month",
    viewports: ["desktop-1440", "desktop-1920", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Appointments",
    slug: "appointments",
    route: "/app?view=bookings",
    ready: "h1",
    expect: /Appointments|Upcoming/i,
    viewports: ["desktop-1440", "desktop-1920", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Customers",
    slug: "customers",
    route: "/app/clients",
    ready: "h1",
    expect: /Customers|Clients/i,
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "CRM",
    slug: "crm",
    route: "/app/clients",
    ready: "h1",
    expect: /Customers|Clients/i,
    action: "open-first-customer",
    viewports: ["desktop-1440", "mobile-390"],
    fullPage: false,
  },
  {
    feature: "Business-Profile",
    slug: "business-profile",
    route: "/app/business-profile",
    ready: "h1",
    expect: /Business Profile|Business profile/i,
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Digital-Cards",
    slug: "digital-card",
    route: "/app/identity",
    ready: "h1",
    expect: /Digital [Ii]dentity|Digital card/i,
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Digital-Cards",
    slug: "public-digital-card",
    route: "/p/larkspur-studio",
    ready: "body",
    expect: /Maya Ellison|Larkspur Studio/i,
    component: ".sc-public-card",
    viewports: ["mobile-390", "desktop-1440"],
    fullPage: true,
    public: true,
  },
  {
    feature: "Booking",
    slug: "booking-page",
    route: "/book/larkspur-studio/initial-consultation",
    ready: "h1",
    expect: /Initial consultation|Select a Date & Time/i,
    action: "select-booking-day",
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
    public: true,
  },
  {
    feature: "Booking",
    slug: "booking-confirmation",
    route: "/book/larkspur-studio/initial-consultation",
    ready: "h1",
    expect: /Initial consultation/i,
    action: "complete-booking",
    viewports: ["desktop-1440", "mobile-390"],
    fullPage: false,
    public: true,
  },
  {
    feature: "Team",
    slug: "team",
    route: "/app/team",
    ready: "h1",
    expect: /Team/i,
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Messaging",
    slug: "inbox",
    route: "/app/inbox",
    ready: "h1",
    expect: /Inbox/i,
    action: "open-first-conversation",
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Analytics",
    slug: "growth-overview",
    route: "/app/growth/overview",
    ready: "h1",
    expect: /Growth/i,
    viewports: ["desktop-1440", "tablet-768", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Analytics",
    slug: "identity-analytics",
    route: "/app/identity/analytics",
    ready: "h1",
    expect: /Analytics|Digital identity/i,
    viewports: ["desktop-1440", "mobile-390"],
    fullPage: true,
  },
  {
    feature: "Settings",
    slug: "settings",
    route: "/app?view=settings",
    ready: "h1",
    expect: /Settings|Your account/i,
    viewports: ["desktop-1440", "mobile-390"],
    fullPage: true,
  },
];

export { assertLoopback };
