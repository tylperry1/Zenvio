// Copies the best screenshots into docs/marketing/screenshots as smaller PNGs,
// so a version of the image library lives in the repository.
// Run after `npm run marketing:compose`:
//   node scripts/marketing/publish-subset.mjs

import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'ZENVIO-MARKETING-ASSETS';
const OUT = 'docs/marketing/screenshots';

const DESKTOP = [
  'Dashboard/dashboard-1440x900.png',
  'Calendar/calendar-1440x900.png',
  'Appointments/appointments-1440x900.png',
  'Customers/customers-1440x900.png',
  'CRM/crm-1440x900.png',
  'Business-Profile/business-profile-1440x900.png',
  'Digital-Cards/digital-card-1440x900.png',
  'Digital-Cards/public-digital-card-1440x900-component.png',
  'Booking/booking-page-1440x900.png',
  'Booking/booking-confirmation-1440x900.png',
  'Team/team-1440x900.png',
  'Messaging/inbox-1440x900.png',
  'Analytics/growth-overview-1440x900.png',
  'Analytics/identity-analytics-1440x900.png',
  'Settings/settings-1440x900.png',
];

const MOBILE = [
  'Dashboard/dashboard-390x844.png',
  'Calendar/calendar-390x844.png',
  'Appointments/appointments-390x844.png',
  'Digital-Cards/public-digital-card-390x844-component.png',
  'Booking/booking-page-390x844.png',
  'Messaging/inbox-390x844.png',
];

const READY = [
  'Website/dashboard-hero-1600x900.png',
  'Website/booking-hero-1600x900.png',
  'Promotional-Carousels/dashboard-square-1080x1080.png',
  'Promotional-Carousels/calendar-square-1080x1080.png',
  'Promotional-Carousels/digital-card-portrait-1080x1350.png',
  'Promotional-Carousels/inbox-square-1080x1080.png',
];

const plan = [
  ...DESKTOP.map((f) => [path.join(SRC, 'Screenshots/Desktop', f), path.join(OUT, 'desktop', f)]),
  ...MOBILE.map((f) => [path.join(SRC, 'Screenshots/Mobile', f), path.join(OUT, 'mobile', f)]),
  ...READY.map((f) => [path.join(SRC, 'Marketing-Ready', f), path.join(OUT, 'marketing-ready', f)]),
];

let before = 0;
let after = 0;
const rows = [];

for (const [from, to] of plan) {
  if (!fs.existsSync(from)) throw new Error('Missing source image: ' + from);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const info = await sharp(from).png({ palette: true, quality: 88, effort: 10 }).toFile(to);
  const inSize = fs.statSync(from).size;
  before += inSize;
  after += info.size;
  rows.push([path.basename(to), inSize, info.size, `${info.width}x${info.height}`]);
}

console.log(
  `${plan.length} images: ${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`,
);
for (const [name, inSize, outSize, dims] of rows) {
  console.log(
    `${name}  ${(inSize / 1024).toFixed(0)}KB -> ${(outSize / 1024).toFixed(0)}KB  ${dims}`,
  );
}
