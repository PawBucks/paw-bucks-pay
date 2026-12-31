// The only wording merchant campaigns can send. Businesses choose a template and
// fixed options; the server writes the text, so requests never carry message content.
// Shared by merchant-send-campaign and the Campaigns page preview. Keep import-free.

export const CAMPAIGN_SERVICES = {
  grooming: "grooming",
  walking: "dog walking",
  daycare: "daycare",
  boarding: "boarding",
  training: "training",
  pet_sitting: "pet sitting",
  veterinary: "veterinary care",
} as const;

export const CAMPAIGN_DISCOUNTS = [5, 10, 15, 20, 25, 30, 40, 50] as const;
export const CAMPAIGN_DAYS = [3, 7, 14, 30] as const;

export type CampaignOption = "service" | "discount" | "days";

interface Choices {
  service: string;
  discount: number;
  days: number;
}

interface Template {
  label: string;
  options: readonly CampaignOption[];
  title: string;
  message: (c: Choices) => string;
}

export const CAMPAIGN_TEMPLATES = {
  openings: {
    label: "Open appointments",
    options: ["service"],
    title: "Open appointments this week",
    message: (c) => `We have ${c.service} appointments open this week. Visit our page on PawBucks to choose a time.`,
  },
  book_again: {
    label: "Time to book again",
    options: ["service"],
    title: "Time for another visit?",
    message: (c) => `We'd love to see your pet again. Book your next ${c.service} visit on PawBucks when you're ready.`,
  },
  discount: {
    label: "Limited-time discount",
    options: ["service", "discount", "days"],
    title: "A special offer for you",
    message: (c) => `Enjoy ${c.discount}% off ${c.service} for the next ${c.days} days. Mention this message when you book or visit.`,
  },
  new_service: {
    label: "New service",
    options: ["service"],
    title: "We've added a new service",
    message: (c) => `We now offer ${c.service}. See the details on our PawBucks page.`,
  },
  holiday_hours: {
    label: "Holiday hours",
    options: [],
    title: "Our holiday hours",
    message: () => "Our hours are changing for the holidays. Please check our PawBucks page before you visit.",
  },
  thank_you: {
    label: "Thank you",
    options: [],
    title: "Thank you",
    message: () => "Thank you for trusting us with your pet. We look forward to seeing you both again soon.",
  },
} satisfies Record<string, Template>;

export type CampaignTemplateId = keyof typeof CAMPAIGN_TEMPLATES;

/** Returns the finished text, or null when the template or a needed option is not on the lists above. */
export function renderCampaign(templateId: unknown, options: unknown): { title: string; message: string } | null {
  if (typeof templateId !== "string" || !Object.keys(CAMPAIGN_TEMPLATES).includes(templateId)) return null;
  const template: Template = CAMPAIGN_TEMPLATES[templateId as CampaignTemplateId];
  const given = (options && typeof options === "object" ? options : {}) as Record<string, unknown>;

  const choices: Choices = { service: "", discount: 0, days: 0 };
  if (template.options.includes("service")) {
    if (typeof given.service !== "string" || !Object.keys(CAMPAIGN_SERVICES).includes(given.service)) return null;
    choices.service = CAMPAIGN_SERVICES[given.service as keyof typeof CAMPAIGN_SERVICES];
  }
  if (template.options.includes("discount")) {
    const discount = CAMPAIGN_DISCOUNTS.find((d) => d === given.discount);
    if (!discount) return null;
    choices.discount = discount;
  }
  if (template.options.includes("days")) {
    const days = CAMPAIGN_DAYS.find((d) => d === given.days);
    if (!days) return null;
    choices.days = days;
  }
  return { title: template.title, message: template.message(choices) };
}
