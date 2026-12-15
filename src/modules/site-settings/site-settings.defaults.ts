/**
 * Website settings: SEO, contact details, social links and contact page copy.
 * The defaults match what the website showed before these became editable,
 * so nothing changes until someone saves new values in the admin.
 */

export interface LabelledValue {
  label: string;
  value: string;
}

export interface PageSeo {
  title: string;
  description: string;
}

export interface WebsiteSettings {
  seo: {
    siteName: string;
    /** `%s` is replaced with the page title, e.g. "%s | TripUp Studio". */
    titleTemplate: string;
    defaultTitle: string;
    defaultDescription: string;
    keywords: string[];
    ogImage: string;
    twitterHandle: string;
    allowIndexing: boolean;
    googleVerification: string;
    /** Per-page overrides keyed by path, e.g. "/contact". */
    pages: Record<string, PageSeo>;
  };
  contact: {
    emails: LabelledValue[];
    phones: LabelledValue[];
    whatsapp: string;
    addressLine: string;
    city: string;
    country: string;
    /** Short line shown under "Based in", e.g. "Dhaka — working globally". */
    locationSummary: string;
    officeHours: string;
    mapEmbedUrl: string;
    mapLink: string;
  };
  social: {
    facebook: string;
    instagram: string;
    linkedin: string;
    x: string;
    youtube: string;
    tiktok: string;
    behance: string;
    dribbble: string;
  };
  contactPage: {
    eyebrow: string;
    heading: string;
    intro: string;
    directHeading: string;
    directText: string;
    formHeading: string;
    formText: string;
    successTitle: string;
    successMessage: string;
  };
}

/** Pages whose title and description can be set one by one. */
export const SEO_PAGES = [
  '/',
  '/our-work',
  '/why-us',
  '/out-of-the-box',
  '/pricing',
  '/about',
  '/contact',
  '/resources/travel-insights',
  '/resources/guides-playbooks',
  '/resources/video-sessions',
  '/resources/case-studies',
  '/resources/designs',
  '/privacy',
  '/terms',
] as const;

export const SOCIAL_KEYS = [
  'facebook',
  'instagram',
  'linkedin',
  'x',
  'youtube',
  'tiktok',
  'behance',
  'dribbble',
] as const;

export const DEFAULT_WEBSITE_SETTINGS: WebsiteSettings = {
  seo: {
    siteName: 'TripUp Studio',
    titleTemplate: '%s | TripUp Studio',
    defaultTitle: 'TripUp Studio — Growth partner for travel brands',
    defaultDescription:
      "Bangladesh's first growth partner for travel brands: strategy, design, content and performance marketing.",
    keywords: [
      'travel marketing',
      'travel agency marketing',
      'tourism branding',
      'Bangladesh',
    ],
    ogImage: '',
    twitterHandle: '@tripupstudio',
    allowIndexing: true,
    googleVerification: '',
    pages: {},
  },
  contact: {
    emails: [{ label: 'General', value: 'hello@tripupstudio.com' }],
    phones: [
      { label: 'UK', value: '+44 20 1234 5678' },
      { label: 'US', value: '+1 212 555 0199' },
    ],
    whatsapp: '',
    addressLine: '',
    city: 'London',
    country: 'United Kingdom',
    locationSummary: 'London, UK — working globally',
    officeHours: '',
    mapEmbedUrl:
      'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d158858.18237290063!2d-0.2664037!3d51.5286!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x47d8a00baf21de75%3A0x52963a5addd52a99!2sLondon%2C%20UK!5e0!3m2!1sen!2s!4v1710000000000',
    mapLink: '',
  },
  social: {
    facebook: 'https://www.facebook.com/tripupstudios/',
    instagram: 'https://www.instagram.com/tripupstudio',
    linkedin: 'https://www.linkedin.com/in/tripupstudio/',
    x: 'https://x.com/tripupstudio',
    youtube: '',
    tiktok: '',
    behance: '',
    dribbble: '',
  },
  contactPage: {
    eyebrow: 'Get in Touch',
    heading: "Let's talk about your growth.",
    intro:
      "Whether you have a project in mind or just want to explore how we can help — we'd love to hear from you.",
    directHeading: 'Reach out directly',
    directText:
      "Prefer a conversation? Book a free discovery call and we'll walk through your goals together.",
    formHeading: 'Send us a message',
    formText:
      "Fill in the form below and we'll get back to you within 24 hours.",
    successTitle: 'Message sent!',
    successMessage: "We'll get back to you within 24 hours.",
  },
};
