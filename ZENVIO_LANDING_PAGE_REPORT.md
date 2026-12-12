# Zenvio landing page — recreation and implementation report

Development workspace only. No deployment, no merge to `main`, no Stripe or
environment change.

## 1. What was built

`src/app/page.tsx` is rebuilt to follow the reference image, top to bottom:

1. Dark announcement strip.
2. Sticky white header: logo left, Home / Features / Pricing / About centred,
   Sign in and Get started right.
3. Two-column hero: copy left, calendar illustration right, client record card
   below it.
4. Six-item white feature strip.
5. Section 01 Scheduling — copy left, booking options right.
6. Section 02 Documents — envelope card left, copy right.
7. Section 03 Smart cards — full-width navy, copy left, profile and QR cards right.
8. Section 04 Pricing — billing toggle, four plans, team note, comparison
   table, add-ons disclosure.
9. FAQ — heading left, four accordions right.
10. Final CTA — navy rounded card.
11. White four-column footer.

Every illustration is HTML and CSS. There are no gradients, no stock photos and
no product screenshots.

## 2. Screenshots

Desktop (1440 px), before and after:

- ![Before](qa-evidence/landing-before-desktop-1440.png)
- ![After](qa-evidence/landing-after-desktop-1440.png)
- ![Feature strip](qa-evidence/landing-after-strip-1440.png)
- ![Scheduling](qa-evidence/landing-after-01-scheduling.png)
- ![Documents](qa-evidence/landing-after-02-documents.png)
- ![Smart cards](qa-evidence/landing-after-03-smart.png)
- ![Pricing](qa-evidence/landing-after-04-pricing.png)
- ![Annual pricing](qa-evidence/landing-after-04d-annual.png)
- ![Comparison table](qa-evidence/landing-after-04b-table.png)
- ![Add-ons](qa-evidence/landing-after-04c-addons.png)
- ![FAQ](qa-evidence/landing-after-05-faq.png)
- ![Footer](qa-evidence/landing-after-06-footer.png)

Mobile and tablet:

- ![Before, 390](qa-evidence/landing-before-mobile-390.png)
- ![After, 390](qa-evidence/landing-after-mobile-390-hero.png)
- ![After, 320](qa-evidence/landing-after-mobile-320-hero.png)
- ![Menu, 390](qa-evidence/landing-after-mobile-390-menu.png)
- ![Pricing, 390](qa-evidence/landing-after-mobile-390-pricing.png)
- ![Smart cards, 390](qa-evidence/landing-after-mobile-390-smart.png)
- ![Tablet, 768](qa-evidence/landing-after-tablet-768.png)

## 3. Components and files

New:

| File | Purpose |
| --- | --- |
| `src/app/landing.css` | The whole landing stylesheet, scoped to `.zv-landing` |
| `src/components/landing/hero-calendar.tsx` | Calendar illustration and client record card |
| `src/components/landing/booking-options.tsx` | Booking options card with a working copy button |
| `src/components/landing/pricing-plans.tsx` | Billing toggle, plan cards, comparison table, add-ons |
| `src/components/landing/faq-accordion.tsx` | Accessible FAQ accordion |
| `src/components/landing/qr-share.tsx` | Share and download the demo QR |

Changed:

| File | Change |
| --- | --- |
| `src/app/page.tsx` | Rebuilt to the reference structure; keeps the launch gates, the legal disclosure and structured data |
| `src/components/public-site-footer.tsx` | Optional `variant="landing"` four-column footer; the default footer is unchanged for other pages |
| `tests/customer-navigation.test.mjs`, `tests/launch-audit-honesty.test.mjs`, `tests/platform-social.test.mjs`, `tests/pricing-sync-consistency.test.mjs` | Assertions updated for the new page. They still check what they were written for: no dead pricing links, one pricing catalog, the shared footer |

Also changed for the open launch: the header, the pricing page and the landing
now send every visitor to `/sign-up` with "Get started" or "Create account".
The waitlist branch is gone from those public calls to action, and
`/early-access` redirects to `/sign-up`.

Unchanged on purpose: `public-site-nav.tsx`, `marketing.css`, the `/features`
page and the authenticated application. `marketing.css` is still the stylesheet
for other public pages.

The landing palette lives on `.zv-landing` only (`--lp-bg: #f8f9fc`,
`--lp-navy: #0f1226`, `--lp-blue: #2b4eff`). It never writes a global token, so
the signed-in app keeps its own brand colours.

## 4. Functional testing

Run against the dev server in this workspace.

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | pass, 0 errors |
| `node --test tests/*.test.mjs` | 852 pass, 0 fail |
| Header stays at the top while scrolling | `top: 0` after scrolling 2000 px |
| Announcement "Member sign in" | `/sign-in`, 200 |
| Sign in | `/sign-in`, 200 |
| Header CTA "Get started" | `/sign-up`, 200 |
| Hero "Create account" | `/sign-up`, 200 |
| Plan buttons "Start free" / "Choose Starter" / "Choose Professional" / "Choose Team" | `/sign-up`, 200 |
| Old `/early-access` URL | 308 redirect to `/sign-up` |
| "Explore the demo" | `/demo`, 200 |
| Anchor links (`/#scheduling`, `/#documents`, `/#smart-cards`, `/#addons`) | land 88 px below the header, both by click and by direct URL |
| Billing toggle | every card and the table switch; see section 5 |
| Add-ons disclosure | opens and closes; nine real add-ons with catalog prices |
| FAQ accordion | one open at a time; Enter toggles; `aria-expanded` tracks state |
| Copy booking link | writes `gozenvio.com/jamie` to the clipboard, label changes to "Copied", status announced |
| QR download | downloads `zenvio-demo-qr.svg` |
| QR share | uses the Web Share API, or copies the demo URL |
| Mobile menu | opens with Home, Features, Pricing, About, Help, Contact, Sign in and the CTA |
| Keyboard focus | visible outline on the billing buttons and every link/button |

## 5. Pricing verification

Prices and allowances are read from `src/lib/pricing-catalog.mjs`
(`CATALOG_ID: 2026-11-v4`), the same file the billing routes and `/pricing` use.
Nothing is typed into the page.

| Plan | Monthly | Annual | Card lines |
| --- | --- | --- | --- |
| Free | $0 | $0 | 1 user, 100 contacts, 30 bookings per month, 100 MB storage |
| Starter | $9.99 | $95.88 | 1,000 contacts, unlimited bookings, 1 GB, 250 marketing emails, 5 envelopes |
| Professional (Most popular, navy card) | $19.99 | $191.88 | 10,000 contacts, 2,000 marketing emails, 20 envelopes, 200 AI credits |
| Team | $34.99 | $335.88 | 3 included users, 30,000 contacts, 5,000 marketing emails, 50 envelopes |

- Team note: "Team includes 3 users. Additional members $5.00/month each
  ($48.00/year when billed annually)."
- Comparison table: monthly price, annual total, contacts, storage, e-signature
  envelopes, AI credits. The measured values are 100 / 1,000 / 10,000 / 30,000
  contacts, 100 MB / 1 GB / 5 GB / 15 GB storage, 0 / 5 / 20 / 50 envelopes and
  0 / 25 / 200 / 500 AI credits.
- Annual totals were read back from the rendered page after the toggle:
  `$0`, `$95.88`, `$191.88`, `$335.88`, all labelled "Billed annually".
- The "Save 20%" label matches the catalog: 95.88 against 12 × 9.99 is a 20%
  saving.
- Plan buttons go to `/sign-up` only when `publicRegistrationOpen(controls)` is
  true; otherwise they use the existing join destination. No button links to a
  plan id or a checkout URL.

## 6. Links and routes

Every internal destination on the page was requested and answered 200:

`/`, `/sign-in`, `/sign-up`, `/features`, `/pricing`, `/about`, `/help`,
`/contact`, `/demo`, `/demo?view=bookings`, `/demo?view=settings`, `/privacy`,
`/terms`, `/legal`, `/accessibility`, `/cookies`, `/early-access`.

The only external link is the approved Product Hunt badge.

## 7. Accessibility

- One `h1`; every section has an `h2`; cards and FAQ questions are `h3`.
- Landmarks: one banner header, one `main#main-content`, one contentinfo footer,
  and labelled navigation for the header, the mobile menu and each footer
  column.
- Skip link to the main content.
- The plan table sits in a labelled, focusable scroll region; every cell has a
  `scope`.
- Accordion buttons carry `aria-expanded` and `aria-controls`; the panel is
  labelled by its button.
- Closed FAQ panels are collapsed with `grid-template-rows`, so their text stays
  reachable to search engines but is visually hidden. Keyboard use is intact.
- Illustrations are labelled: the calendar figure, the sample profile, the
  envelope card and the QR image each describe themselves as sample data.
- Focus outlines are 2 px cobalt on every interactive element.
- `prefers-reduced-motion` removes the panel and button transitions and turns
  off smooth scrolling.

## 8. Responsive results

Measured page width against viewport width — no horizontal overflow at any size:

| Width | Layout | Document width |
| --- | --- | --- |
| 320 | hero stacked, strip 2 columns, plans 1 column, header CTA inside the menu | 305 / 305 |
| 360 | same, two-line announcement | 345 / 345 |
| 375 | same | 360 / 360 |
| 390 | same | 375 / 375 |
| 430 | same | 415 / 415 |
| 768 | hero stacked, strip 3 columns, plans 2 columns | 753 / 753 |
| 1024 | two-column hero, plans 4 columns | 1009 / 1009 |
| 1440 | full desktop layout | 1425 / 1425 |
| 1920 | full desktop layout | 1905 / 1905 |

On phones the calendar becomes a vertical day list, so nothing is squeezed into
five narrow columns. The comparison table scrolls inside its own box.

## 9. Remaining limitations

1. **Early access is retired.** Zenvio is open, so the header, the hero and every
   plan button lead to `/sign-up`. The old `/early-access` URL now answers 308 and
   redirects to `/sign-up`. The reservation API and its table still exist, but no
   public page uses them.
2. **Registration was not completed end to end** in this workspace because it has
   no database. The link, the page and the redirect were verified; the account
   creation flow was not run.
3. **"Security" in the footer points to `/legal`.** No `/security` page exists in
   the repository, and I did not invent one.
4. **"Business profile" in the footer points to `/demo?view=settings`.** Public
   profiles live at `/p/[slug]` and need a real business slug; the demo is the
   honest public example.
5. **The booking link is an example.** It reads `gozenvio.com/jamie`, is labelled
   "Example link · not a live booking page", and the copy button copies that
   text. It is not a live public address.
6. **Add-ons cannot be bought.** Every add-on in the catalog is marked
   unavailable, so the disclosure says purchasing is not open and only lists the
   approved prices.
7. **The profile QR is live artwork, the profile page is not.** The QR encodes
   the real `/demo` URL and can be shared or downloaded. The profile card is
   labelled "Sample profile · not a live page".
8. **Dark theme.** The landing keeps its light palette when the visitor's system
   theme is dark, verified by forcing `prefers-color-scheme: dark`. The header
   logo switches to the dark-ink mark so it stays visible on white.
9. **No production build was run.** The page compiles and renders in `next dev`,
   the type check passes and every test passes. A production build was not run
   because the build script runs migrations first and this workspace has no
   database.
