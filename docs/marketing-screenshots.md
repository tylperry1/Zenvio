# Marketing screenshot system

This system captures real screenshots of the Zenvio application and turns them
into marketing-ready images. It runs only against a local, isolated build with a
fictional demo workspace. It never connects to production and never uses real
customer data.

```
scripts/marketing/
  demo-config.mjs   demo business, viewports, the list of screens to capture
  seed-demo.mjs     creates the demo account and fictional data
  capture.mjs       drives Chromium, checks each screen, saves PNGs and reports
  compose.mjs       places genuine screenshots in Zenvio-branded layouts
  assets/profile.jpg  fictional studio photo used as the demo booking photo
ZENVIO-MARKETING-ASSETS/
  Screenshots/<Desktop|Tablet|Mobile>/<Feature>/…
  Marketing-Ready/<Facebook|LinkedIn|Product-Hunt|Website|Promotional-Carousels>/…
  Reports/Screenshot-Inventory.md, Capture-Results.md, Failed-Captures.md
```

## 1. Prepare the isolated environment

Use a disposable local Postgres database and a local build. Do not reuse a
production connection string.

```bash
npm ci
export DATABASE_URL=postgres://postgres@127.0.0.1:55432/zenvio
export DATABASE_URL_UNPOOLED=$DATABASE_URL
export BETTER_AUTH_SECRET=local-only-secret-not-for-production
export BETTER_AUTH_URL=http://localhost:3111
export NEXT_PUBLIC_APP_URL=http://localhost:3111
export ZENVIO_ISOLATED_FIXTURES=true     # allows sign-up without a mail provider
export BILLING_CHECKOUT_ENABLED=false    # no live payments, ever
node scripts/migrate.mjs                 # applies every migration
npm run build
npx next start --hostname 127.0.0.1 --port 3111
```

`ORIGIN` must stay loopback. `scripts/marketing/demo-config.mjs` refuses any
other host, so a capture can never hit gozenvio.com.

Browser requirements: `npx playwright install chromium`. On a machine without
system libraries or fonts, Chromium may not start; install the usual Playwright
dependencies (`npx playwright install-deps chromium`, which needs root) or point
`FONTCONFIG_FILE` at a font directory that contains at least DejaVu Sans.

## 2. Create the demo workspace

```bash
npm run marketing:seed
```

This creates one fictional business, **Larkspur Studio** (owner Maya Ellison,
`@example.com` addresses, 555 phone numbers) with:

- a business profile, address, website, booking photo and weekly studio hours;
- four appointment types, ten clients, eighteen appointments (upcoming, past and
  one cancellation) and booking-source rows for analytics;
- two teammates and one shared team appointment type;
- five inbox conversations with replies; a published digital card, an NFC tag and
  30 days of card views; two package offers; three public reviews.

The generated demo password is written to `.zenvio-demo/credentials.json` and is
git-ignored. Set `ZENVIO_DEMO_EMAIL` and `ZENVIO_DEMO_PASSWORD` to override it.

The demo account holds a local `private.entitlement_overrides` row with the
Professional plan so plan-gated screens (multiple active services, identity
analytics) can be shown. It is a demo record in the isolated database; it changes
no billing and no production state. Re-running the seed resets the demo data
instead of duplicating it.

## 3. Capture screenshots

```bash
npm run marketing:capture                       # every screen, every viewport
npm run marketing:capture -- --only Dashboard   # one feature
npm run marketing:capture -- --viewport mobile-390,desktop-1440
npm run marketing:capture -- --dry              # list what would run
```

Viewports: 390 x 844, 430 x 932, 768 x 1024, 1440 x 900 and 1920 x 1080, captured
at device scale factor 2 for print-quality PNGs. The 1440, 1920 and 390 views also
save a full-page version.

Before a file is saved, the capture checks that the page returned 200, that the
expected heading and feature text are present, that no image is broken, that no
"Application error" screen rendered, that the page does not scroll sideways, and
that no uncaught page error occurred. It also waits for fonts, images and
animations. The analytics notice is declined through its real button; nothing is
hidden with injected CSS. A screen that fails is listed in
`Reports/Failed-Captures.md` and no image is written for it.

The booking screens use the real form: the script chooses an open day, picks a
time, fills the guest details and confirms. That creates one extra appointment in
the demo workspace each run, which is expected.

## 4. Compose marketing images

```bash
npm run marketing:compose
```

Six hero screenshots are placed in five branded layouts: Facebook 1200 x 630,
LinkedIn 1200 x 627, Product Hunt 1270 x 760, website hero 1600 x 900, and
carousel formats 1080 x 1080, 1080 x 1350 and 1920 x 1080. The screenshot is
scaled and rounded, never retouched; all promotional copy sits outside it.
Brand inputs are the official reversed wordmark, Zenvio ink and cobalt, and the
Inter typeface (downloaded once into `.zenvio-demo/fonts`). If the typeface cannot
be downloaded, the script reports the fallback in `Marketing-Ready/compositions.json`.

## 5. What is captured

| Feature | Route |
| --- | --- |
| Dashboard | `/app` |
| Calendar | `/app/calendar` in month view |
| Appointments | `/app?view=bookings` |
| Customers | `/app/clients` |
| CRM record | `/app/clients` with the first client opened |
| Business Profile | `/app/business-profile` |
| Digital card | `/app/identity` and `/p/larkspur-studio` |
| Booking | `/book/larkspur-studio/initial-consultation` and its confirmation |
| Team | `/app/team` |
| Messaging | `/app/inbox` |
| Analytics | `/app/growth/overview` and `/app/identity/analytics` |
| Settings | `/app?view=settings` |

Only implemented screens are captured. Unfinished or gated surfaces (payments
checkout, marketplace checkout, document signing, HQ) are not advertised here.

## 6. Updating the library after a release

1. Pull the new code and rebuild (`npm run build`).
2. Restart the local server, then run `npm run marketing:seed` and
   `npm run marketing:capture`.
3. Read `Reports/Capture-Results.md` and `Reports/Failed-Captures.md`. Fix the
   application, not the check, if a screen fails.
4. Run `npm run marketing:compose` to refresh the branded images.
5. Run `npm run marketing:subset` to refresh the versioned subset in
   `docs/marketing/screenshots/`.

To add a screen, add an entry to `SHOTS` in `scripts/marketing/demo-config.mjs`
with its route, the text that proves the feature is on screen and the viewports to
use. Actions such as opening a client record or completing a booking are defined in
`capture.mjs`.

## 7. Notes from the first capture

- The calendar is captured in month view. In week view this build prints the
  range as `Dec 10 – 2026 (day: 16)` because Node 24's ICU 78 formats
  `{day, year}` that way; the month label is unaffected. This is an environment
  quirk, not a layout change made for the screenshot.
- The demo workspace shows `http://localhost:3111` as its booking address in
  Settings. That is the real local origin; it is not rewritten to look like
  production.
- The floating "Ask Zenvio" support button is part of the product and stays in
  the screenshots.

## 8. Limits

- The screenshots show a fictional business. They prove the product works; they do
  not represent a real customer.
- Google Calendar, SMS, Stripe and email delivery are not connected in the demo,
  so screens that would show live provider data show their normal not-connected
  state instead.
- The capture ran against a production build served locally. No screenshot was
  taken from gozenvio.com.
