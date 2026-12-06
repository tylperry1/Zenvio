# Cookie and Tracking Policy

**Version:** 1.0  
**Effective date (recommended):** December 20, 2026  
**Published at:** /cookies  
**Scope:** What Zenvio stores in your browser, which parts are needed to use the product, and how our first-party website measurement works.

> Review copy generated from the published source (`src/lib/legal/documents`). The page and this file cannot drift.

## Review notes (not published)

**What changed:** New document. Describes every cookie and storage key actually used, separates essential from consent-based measurement, documents GPC/DNT, and states that declining keeps the product working.

**Outstanding legal questions:** Whether a prior-consent banner is required for the strictly necessary session cookie (it is not, under EU rules) and whether the link-redirect measurement needs a separate legal basis are questions for counsel.

**Required owner decisions:** Confirm the retention period for analytics (currently 90 days, configurable) and whether a banner is required for the markets served.

**Required software changes:** The public consent notice, the privacy choices page and GPC/DNT handling are implemented. The /l/{slug} redirect still sets a visitor cookie server-side for visitors who have not answered the banner; treat that measurement as disclosed rather than consented.

---

## Scope

This policy explains the cookies, local storage and measurement technologies used on gozenvio.com, in the Zenvio workspace, and on public pages such as booking pages, client portals, service requests and tracked links. It should be read with our [Privacy Policy](/privacy) and [Terms of Service](/terms).

Contact: [hello@gozenvio.com](mailto:hello@gozenvio.com).

## The short version

We use cookies and browser storage that are needed to sign you in, keep the product secure and remember your preferences. We also measure visits to our own website with a first-party identifier, and only after you accept analytics. We do not use advertising cookies, third-party analytics, cross-site tracking, fingerprinting or tracking pixels.

If you decline analytics, everything still works: sign-in, booking, client portals, documents, messaging and payments are unaffected.

## Essential cookies and storage

These are required to deliver the service you asked for and cannot be switched off through our consent banner.

The session cookie is set by our authentication library when you sign in. It keeps you signed in, is marked httpOnly and Secure on HTTPS, and ends when your session ends or you sign out. Without it, the workspace cannot load.

A small amount of local storage holds things you would not want to lose on refresh: an unsent inbox draft, the sample data in the interactive demo, and items in a marketplace cart. This information stays in your browser unless you send or submit it.

## Analytics identifiers (consent-based)

When you accept analytics, Zenvio sets a first-party visitor identifier in the cookie `zv_vid`, mirrored in local storage as `zv_visitor`, and a per-tab session identifier in session storage as `zv_session`. The identifier is a random string generated in your browser. It is not derived from your device, your network or your email address.

The visitor identifier is pseudonymous, not anonymous. On its own it does not tell us who you are, but it can be associated with a business account when you arrive through one of our tracked campaign links and later create an account. We describe that link in [How tracking works](#how-tracking-works).

Our analytics endpoint is first-party: your browser sends events to `POST /api/analytics/collect` on our own domain. We do not store your IP address with those events. Rate limiting uses short-lived counters that are not kept as analytics data.

## Preference storage

The theme you choose (light, dark or auto) is stored in local storage and in a `zenvio-theme` cookie for one year so the page can render in the right appearance before it loads. It is a display preference only and is never used to measure or profile you.

## Bot protection

Some public forms, such as booking and service requests, may use Cloudflare Turnstile to tell people apart from automated abuse. When that check is enabled, Cloudflare sets the cookies its challenge needs. Those cookies are for security, not advertising, and only appear on forms where the check is active.

## What we do not use

- No advertising or retargeting cookies.
- No third-party analytics scripts, pixels or tags.
- No cross-site tracking and no data brokers.
- No device fingerprinting, canvas fingerprinting or font probing.
- No session recording or heat-map tools.
- No selling or sharing of personal information for cross-context behavioral advertising.

## How tracking works

On public pages we record a page view with the path, the page title, the referring host (not the full referring URL), any `utm_source`, `utm_medium` and `utm_campaign` values in the address, and the visitor and session identifiers. Your browser's user-agent string is used to categorise device type, browser and operating system. When our hosting provider supplies one, we store a coarse two-letter country code; we do not store a city, address or precise location.

Automated traffic is flagged from the user-agent string and excluded from visitor and click counts. Events are aggregated daily and are kept for 90 days by default, after which they are purged.

We also create tracked links, for example `/l/spring-offer`, which redirect to a destination and pass campaign parameters through. Opening one records the visit with the same visitor identifier, and QR codes we generate encode these links. We keep first-touch and last-touch attribution for a visitor so we can tell which campaign brought someone to Zenvio. This measurement applies to Zenvio's own marketing links, and a tracked link may set the visitor cookie when you open it. If you later create an account after arriving through a tracked link, the conversion can be associated with that account.

Signed-in workspace screens, the admin console, sign-in and password-reset pages are excluded from this website measurement.

## Your choices and consent

The first time you visit a public page, a banner asks whether you accept analytics. Nothing is measured until you choose. You can accept or decline, and you can change your mind at any time on the [Privacy Choices](/privacy-choices) page, which also clears your visitor identifier and asks us to stop associating further events with it.

Declining analytics does not reduce functionality. It only stops the measurement described above.

If you clear your browser storage, the banner will ask again. Your choice is stored in `zenvio_analytics_consent` in local storage and does not expire until you change it or clear it.

## Global Privacy Control and Do Not Track

We honor Global Privacy Control (GPC) signals. When your browser sends one, we treat it as a request to opt out of sale or sharing and as a decision to decline analytics, and we do not set the visitor cookie for website measurement.

We also honor the Do Not Track (DNT) setting. If your browser sends `DNT: 1`, website analytics stays off.

## Retention

The visitor cookie and its local-storage copy last up to one year from when they are set, and the session identifier lasts only for the browser tab session. Analytics events and daily aggregates are kept for 90 days by default and then purged. Coarse aggregate counts that no longer identify a visitor may be kept longer. The theme preference lasts one year.

## Changes to this policy

If we add a new cookie or measurement technology, we will update this policy and its version before the change takes effect. Material changes that require a new choice will prompt the banner again.

## Contact

Questions about this policy or about a choice you made: [hello@gozenvio.com](mailto:hello@gozenvio.com).

## Cookie and storage table

| Name | Purpose | Type | Duration | Essential |
| --- | --- | --- | --- | --- |
| Session cookie (set by our authentication library) | Keeps you signed in and protects your session | First-party cookie | Session | Yes |
| zenvio-theme | Remembers light, dark or auto appearance | First-party cookie and local storage | 1 year | No (preference) |
| zv_vid | Pseudonymous visitor identifier for website measurement | First-party cookie | 1 year | No (analytics) |
| zv_visitor | Copy of the visitor identifier so it survives cookie clearing | Local storage | Until cleared | No (analytics) |
| zv_session | Groups page views into one visit | Session storage | Tab session | No (analytics) |
| zenvio_analytics_consent | Records whether you accepted or declined analytics | Local storage | Until changed | No (preference) |
| zenvio_analytics_optout | Legacy opt-out flag, still honored | Local storage | Until changed | No (preference) |
| Inbox draft, demo data, marketplace cart | Keeps unsent work and sample state in your browser | Local storage | Until cleared or sent | Yes (functionality) |
| Cloudflare Turnstile cookies | Bot protection on public forms | Third-party, set only when the check is enabled | Per challenge | Yes (security) |
