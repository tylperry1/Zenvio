# Screenshot subset (versioned)

A small set of the best real Zenvio screenshots, kept in the repository so the
images survive even if the full local library is lost.

The full library (44 captures, 75 PNGs and 42 branded layouts, about 40 MB) lives
in `ZENVIO-MARKETING-ASSETS/`, outside version control. This folder holds 27
images: 15 desktop screens, 6 mobile screens and 6 branded layouts.

## Layout

- `desktop/<Feature>/` — 1440 x 900 viewport captures at 2x pixel density.
- `mobile/<Feature>/` — 390 x 844 viewport captures at 2x pixel density.
- `marketing-ready/Website/`, `marketing-ready/Promotional-Carousels/` — branded
  layouts built from the same screenshots.

## Compression

Each image is a PNG with a reduced colour palette (256 colours, quality 88). The
set went from 8.2 MB to 3.2 MB with no visible change at normal viewing size.
Pixel dimensions are unchanged.

## Where the images come from

Every image is a screenshot of the real application, captured from a local
production build at `http://localhost:3111` against an isolated Postgres
database with a fictional business, Larkspur Studio (owner Maya Ellison,
`@example.com` addresses, 555 phone numbers). Nothing is a mockup, and no image
comes from gozenvio.com or from a real customer.

## Refresh after a release

```bash
npm run marketing:seed
npm run marketing:capture
npm run marketing:compose
npm run marketing:subset      # rewrites this folder
```

Full setup and limits: [docs/marketing-screenshots.md](../marketing-screenshots.md).
