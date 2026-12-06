# Accessibility statement

**Version:** 1.0 · **Last reviewed:** December 6, 2026
**Published at:** https://gozenvio.com/accessibility

## Our target

Zenvio is working toward **WCAG 2.2 Level AA** across the marketing site, sign-up and sign-in, booking pages, Smart Cards, the workspace and the Master Admin console. This is an engineering target, not a certification. Zenvio does not claim WCAG conformance, and does not use an accessibility overlay instead of fixing markup.

## What we do

- Semantic HTML with one main landmark and a logical heading order on public and legal pages.
- Visible focus styles and keyboard-operable controls, including the analytics consent notice.
- Form fields with associated labels and inline errors announced with `role="alert"`.
- Dialogs built on the shared modal component with labelled titles and focus handling.
- Reduced-motion support, reflow at browser zoom, and layouts tested at 390px and 1440px.
- Charts that pair colour with text labels.
- Automated axe-core scanning of public pages (see the audit), plus manual keyboard checks on changed surfaces.

## Known limitations

- Master Admin and analytics dashboards have had less manual screen-reader testing because they need an authenticated session and production-shaped data.
- Some data tables scroll horizontally on narrow screens; focusable wrappers were added, but reading order on a phone is not ideal.
- The interactive demo is a demonstration surface, not the full product.
- Installed-app (PWA) icon variations are decorative; platform icon caching can show an earlier icon for a day or until the app is re-added.

## Feedback

Email [hello@gozenvio.com](mailto:hello@gozenvio.com?subject=Accessibility%20feedback) with the page, what you were trying to do, and the browser or assistive technology you use. No account is required to report a barrier. Privacy-related requests go through the [privacy request form](https://gozenvio.com/privacy-request).

## Status

Findings, severities, fixes and evidence live in the Compliance Center, restricted to the platform owner. This statement is reviewed with each accessibility audit; changes are published here rather than silently edited.
