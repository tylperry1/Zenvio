/**
 * Stable contextual help targets. Product surfaces link through this map so an
 * article rename is a one-line change and no page hard-codes a Help Center path.
 * Every href here corresponds to a published article in src/lib/help/content.mjs.
 */
export const helpTopics = {
  availability: {
    href: "/help/scheduling-availability/set-your-weekly-hours",
    label: "Setting your weekly hours",
  },
  bookingRules: {
    href: "/help/scheduling-availability/booking-rules-notice-window-and-intervals",
    label: "Booking rules",
  },
  timeZones: {
    href: "/help/scheduling-availability/time-zone-behaviour",
    label: "How time zones work",
  },
  bookingPage: {
    href: "/help/booking-pages/create-a-booking-page",
    label: "Creating a booking page",
  },
  bookingDesign: {
    href: "/help/booking-pages/customize-your-booking-page-design",
    label: "Designing your booking page",
  },
  smartCard: {
    href: "/help/smart-cards/create-your-smart-card",
    label: "Creating your Smart Card",
  },
  billing: {
    href: "/help/billing-subscriptions/plans-and-whats-included",
    label: "Plans and what is included",
  },
  allowances: {
    href: "/help/billing-subscriptions/extra-seats-and-add-ons",
    label: "Seats, add-ons and allowances",
  },
  profile: {
    href: "/help/account-profile/update-your-profile-and-time-zone",
    label: "Updating your profile",
  },
  team: {
    href: "/help/teams-collaboration/roles-and-permissions",
    label: "Roles and permissions",
  },
  calendar: {
    href: "/help/integrations/connect-google-calendar",
    label: "Connecting a calendar",
  },
  intake: {
    href: "/help/booking-pages/collect-intake-answers",
    label: "Collecting intake answers",
  },
} as const;

export type HelpTopic = keyof typeof helpTopics;
