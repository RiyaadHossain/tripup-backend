import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_WEBSITE_SETTINGS,
  SEO_PAGES,
  SOCIAL_KEYS,
  type LabelledValue,
  type PageSeo,
  type WebsiteSettings,
} from './site-settings.defaults';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function text(v: unknown, fallback: string, max = 500): string {
  if (typeof v !== 'string') return fallback;
  return v.trim().slice(0, max);
}

/** An http(s) link, or empty. Anything else is rejected with a clear message. */
function link(v: unknown, fallback: string, field: string): string {
  if (v === undefined) return fallback;
  const s = text(v, '', 2000);
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return s;
  } catch {
    /* fall through */
  }
  throw new BadRequestException(
    `${field} must be a full web address starting with https://`,
  );
}

function list(v: unknown, fallback: LabelledValue[], max = 6): LabelledValue[] {
  if (!Array.isArray(v)) return fallback;
  return v
    .filter(isObj)
    .map((i) => ({
      label: text(i.label, '', 40),
      value: text(i.value, '', 120),
    }))
    .filter((i) => i.value)
    .slice(0, max);
}

/**
 * Merges a saved or submitted object over the defaults, keeping only known
 * fields, trimming text and checking links. Used both when saving and when
 * reading, so older saved values still produce a complete object.
 */
export function sanitizeWebsiteSettings(input: unknown): WebsiteSettings {
  const d = DEFAULT_WEBSITE_SETTINGS;
  const src = isObj(input) ? input : {};
  const seo = isObj(src.seo) ? src.seo : {};
  const contact = isObj(src.contact) ? src.contact : {};
  const social = isObj(src.social) ? src.social : {};
  const page = isObj(src.contactPage) ? src.contactPage : {};

  const pages: Record<string, PageSeo> = {};
  const rawPages = isObj(seo.pages) ? seo.pages : d.seo.pages;
  for (const path of SEO_PAGES) {
    const p = rawPages[path];
    if (!isObj(p)) continue;
    const title = text(p.title, '', 120);
    const description = text(p.description, '', 320);
    if (title || description) pages[path] = { title, description };
  }

  const template = text(seo.titleTemplate, d.seo.titleTemplate, 120);
  if (template && !template.includes('%s')) {
    throw new BadRequestException(
      'Title template must include %s where the page title goes',
    );
  }

  return {
    seo: {
      siteName: text(seo.siteName, d.seo.siteName, 80),
      titleTemplate: template,
      defaultTitle: text(seo.defaultTitle, d.seo.defaultTitle, 120),
      defaultDescription: text(
        seo.defaultDescription,
        d.seo.defaultDescription,
        320,
      ),
      keywords: Array.isArray(seo.keywords)
        ? seo.keywords
            .map((k) => text(k, '', 60))
            .filter(Boolean)
            .slice(0, 30)
        : d.seo.keywords,
      ogImage: link(seo.ogImage, d.seo.ogImage, 'Share image'),
      twitterHandle: text(seo.twitterHandle, d.seo.twitterHandle, 40),
      allowIndexing:
        typeof seo.allowIndexing === 'boolean'
          ? seo.allowIndexing
          : d.seo.allowIndexing,
      googleVerification: text(
        seo.googleVerification,
        d.seo.googleVerification,
        120,
      ),
      pages,
    },
    contact: {
      emails: list(contact.emails, d.contact.emails),
      phones: list(contact.phones, d.contact.phones),
      whatsapp: text(contact.whatsapp, d.contact.whatsapp, 40),
      addressLine: text(contact.addressLine, d.contact.addressLine, 200),
      city: text(contact.city, d.contact.city, 80),
      country: text(contact.country, d.contact.country, 80),
      locationSummary: text(
        contact.locationSummary,
        d.contact.locationSummary,
        120,
      ),
      officeHours: text(contact.officeHours, d.contact.officeHours, 120),
      mapEmbedUrl: link(
        contact.mapEmbedUrl,
        d.contact.mapEmbedUrl,
        'Map embed link',
      ),
      mapLink: link(contact.mapLink, d.contact.mapLink, 'Map link'),
    },
    social: Object.fromEntries(
      SOCIAL_KEYS.map((k) => [k, link(social[k], d.social[k], `${k} link`)]),
    ) as WebsiteSettings['social'],
    contactPage: Object.fromEntries(
      (
        Object.keys(d.contactPage) as (keyof WebsiteSettings['contactPage'])[]
      ).map((k) => [k, text(page[k], d.contactPage[k], 400)]),
    ) as WebsiteSettings['contactPage'],
  };
}
