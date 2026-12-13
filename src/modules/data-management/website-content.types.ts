/** Shapes of the built-in website content in website-content.data.ts. */

type Json = unknown;

export interface SeedCaseStudy {
  title: string;
  excerpt: string | null;
  readingTime: string;
  ctaLabel: string;
  isFeatured: boolean;
  slug: string;
  industryTag: string | null;
  coverImage: string | null;
  category: string;
  metrics: Json;
  snapshot: Json;
  challenge: Json;
  approachSteps: Json;
  deliverables: string[];
  transformation: Json;
  results: Json;
  keyTakeaways: string[];
  testimonial: Json;
}

export interface SeedPlaybook {
  title: string;
  excerpt: string | null;
  readingTime: string | null;
  author: string;
  bestFor: string | null;
  ctaLabel: string;
  isFeatured: boolean;
  slug: string;
  type: string;
  category: string;
  keyTakeaways: string[];
  whoIsItFor: string[];
  outcomes: string[];
  frameworkSteps: Json;
  samplePreviews: Json;
  relatedServices: Json;
}

export interface SeedTravelInsight {
  title: string;
  slug: string;
  description: string | null;
  timeReadMin: number;
  author: string;
  coverImgUrl: string | null;
  content: string;
  insights: string[];
  takeAway: string[];
  tags: string[];
  isFeatured: boolean;
  category: string;
  relatedServiceSlugs: string[];
}

export interface SeedTeamMember {
  name: string;
  designation: string;
  bio: string | null;
  profileImg: string | null;
  displayOrder: number;
}

export interface SeedDesign {
  title: string;
  slug: string;
  clientName: string | null;
  /** ISO date (YYYY-MM-DD). */
  deliveryDate: string | null;
  images: Array<{ url: string | null; alt?: string }>;
}

export interface WebsiteContent {
  caseStudies: SeedCaseStudy[];
  playbooks: SeedPlaybook[];
  travelInsights: SeedTravelInsight[];
  teamMembers: SeedTeamMember[];
  designs: SeedDesign[];
}

/** In the order of the admin's Website Content menu. */
export const WEBSITE_DATASETS = [
  'services',
  'caseStudies',
  'designs',
  'travelInsights',
  'playbooks',
  'teamMembers',
] as const;
export type WebsiteDataset = (typeof WEBSITE_DATASETS)[number];
