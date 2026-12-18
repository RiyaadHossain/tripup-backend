/**
 * Reads a leads CSV (usually downloaded from Google Sheets) and checks every
 * row. Nothing here touches the database: it turns the file into leads that
 * are ready to save, plus plain-language notes about each row, written for
 * the sales team (no technical wording).
 */
import {
  LeadPriority,
  LeadSource,
  LeadStatus,
} from 'generated/src/prisma/client';

export type ImportField =
  | 'businessName'
  | 'email'
  | 'phone'
  | 'location'
  | 'status'
  | 'priority'
  | 'source'
  | 'niche'
  | 'facebookLink'
  | 'linkedInLink'
  | 'instagramLink'
  | 'twitterLink'
  | 'website'
  | 'contactPerson'
  | 'notes'
  | 'isPotential'
  | 'recommendedOpportunity'
  | 'strength'
  | 'qualification'
  | 'proposedService';

/** Friendly names used in messages and in the column list. */
export const FIELD_LABELS: Record<ImportField, string> = {
  businessName: 'Business name',
  email: 'Email',
  phone: 'Phone',
  location: 'Location',
  status: 'Status',
  priority: 'Priority',
  source: 'Source',
  niche: 'Type / niche',
  facebookLink: 'Facebook',
  linkedInLink: 'LinkedIn',
  instagramLink: 'Instagram',
  twitterLink: 'X / Twitter',
  website: 'Website',
  contactPerson: 'Contact person',
  notes: 'Notes',
  isPotential: 'Potential lead',
  recommendedOpportunity: 'Gap / opportunity',
  strength: 'Strength (1–5)',
  qualification: 'Qualification (1–5)',
  proposedService: 'What we offer',
};

export const MAX_IMPORT_ROWS = 5000;

/* --------------------------------- reading --------------------------------- */

/**
 * Splits CSV text into rows of cells. Handles quoted cells, doubled quotes
 * ("") and line breaks inside quoted cells, so row N here is row N in the
 * spreadsheet. Uses commas unless the first line clearly uses semicolons or tabs.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const counts = { ',': 0, ';': 0, '\t': 0 } as Record<string, number>;
  let q = false;
  for (const ch of firstLine) {
    if (ch === '"') q = !q;
    else if (!q && ch in counts) counts[ch]++;
  }
  const delimiter =
    counts['\t'] > counts[','] && counts['\t'] >= counts[';']
      ? '\t'
      : counts[';'] > counts[',']
        ? ';'
        : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && cell.trim() === '') {
      cell = '';
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim()));
}

/* --------------------------------- columns --------------------------------- */

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Order matters: the first rule whose words appear in the header wins. */
const COLUMN_RULES: Array<[ImportField, RegExp]> = [
  [
    'contactPerson',
    /\b(contact (person|name)|owner|founder|decision maker|person)\b/,
  ],
  ['facebookLink', /\b(facebook|fb)\b/],
  ['instagramLink', /\b(instagram|insta|ig)\b/],
  ['linkedInLink', /\blinked ?in\b/],
  ['twitterLink', /\b(twitter|x)\b/],
  ['email', /\b(e ?mail|mail)\b/],
  [
    'phone',
    /\b(phone|mobile|cell|tel|telephone|whatsapp|contact number|number)\b/,
  ],
  ['website', /\b(website|web site|site|url|domain|web)\b/],
  ['niche', /\b(type|niche|category|industry|segment)\b/],
  [
    'businessName',
    /\b(agency|business|company|brand|organi[sz]ation|lead name|name)\b/,
  ],
  ['location', /\b(location|city|address|country|state|area|region)\b/],
  ['source', /\bsource\b/],
  ['status', /\bstatus\b/],
  ['priority', /\bpriority\b/],
  ['qualification', /\b(qualification|qualified|rating|score)\b/],
  ['strength', /\bstrengths?\b/],
  [
    'recommendedOpportunity',
    /\b(gap|gaps|opportunity|weakness|weaknesses|problem)\b/,
  ],
  ['proposedService', /\b(offer|service|services|proposed|pitch)\b/],
  ['isPotential', /\bpotential\b/],
  ['notes', /\b(note|notes|comment|comments|remark|remarks)\b/],
];

export function fieldForHeader(header: string): ImportField | null {
  const h = norm(header);
  if (!h) return null;
  for (const [field, rx] of COLUMN_RULES) if (rx.test(h)) return field;
  return null;
}

export interface ImportColumn {
  /** Column letter as in Google Sheets (A, B, … AA). */
  letter: string;
  header: string;
  field: ImportField | null;
  label: string | null;
  /** Why the column is not used, when it isn't. */
  ignoredReason?: string;
}

export const columnLetter = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/* ---------------------------------- values --------------------------------- */

/** Things people type to mean "nothing here". Treated as empty, no message. */
const BLANKS = new Set([
  '',
  'n a',
  'na',
  'none',
  'nil',
  'null',
  'not found',
  'not available',
  'no',
  'nope',
  'unknown',
  'tbd',
  'nothing',
]);
const isBlank = (v: string) => BLANKS.has(norm(v)) || /^[-–—_.?\s]+$/.test(v);

const STATUS_WORDS: Record<string, LeadStatus> = {
  new: LeadStatus.NEW,
  old: LeadStatus.OLD,
  email: LeadStatus.EMAIL_SENT,
  'email sent': LeadStatus.EMAIL_SENT,
  emailed: LeadStatus.EMAIL_SENT,
  mailed: LeadStatus.EMAIL_SENT,
  dm: LeadStatus.DM_SENT,
  'dm sent': LeadStatus.DM_SENT,
  dmed: LeadStatus.DM_SENT,
  messaged: LeadStatus.DM_SENT,
  'message sent': LeadStatus.DM_SENT,
  'cold call': LeadStatus.COLD_CALL,
  called: LeadStatus.COLD_CALL,
  call: LeadStatus.COLD_CALL,
  'followed up': LeadStatus.FOLLOWED_UP,
  'follow up': LeadStatus.FOLLOWED_UP,
  followup: LeadStatus.FOLLOWED_UP,
  responded: LeadStatus.RESPONDED,
  respond: LeadStatus.RESPONDED,
  replied: LeadStatus.RESPONDED,
  reply: LeadStatus.RESPONDED,
  ignored: LeadStatus.IGNORED,
  'no response': LeadStatus.IGNORED,
  'no reply': LeadStatus.IGNORED,
  converted: LeadStatus.CONVERTED,
  convert: LeadStatus.CONVERTED,
  won: LeadStatus.CONVERTED,
  closed: LeadStatus.CONVERTED,
  client: LeadStatus.CONVERTED,
};

const PRIORITY_WORDS: Record<string, LeadPriority> = {
  high: LeadPriority.HIGH,
  h: LeadPriority.HIGH,
  urgent: LeadPriority.HIGH,
  hot: LeadPriority.HIGH,
  top: LeadPriority.HIGH,
  '1': LeadPriority.HIGH,
  medium: LeadPriority.MEDIUM,
  med: LeadPriority.MEDIUM,
  m: LeadPriority.MEDIUM,
  normal: LeadPriority.MEDIUM,
  warm: LeadPriority.MEDIUM,
  '2': LeadPriority.MEDIUM,
  low: LeadPriority.LOW,
  l: LeadPriority.LOW,
  cold: LeadPriority.LOW,
  '3': LeadPriority.LOW,
};

const SOURCE_WORDS: Record<string, LeadSource> = {
  facebook: LeadSource.FACEBOOK,
  fb: LeadSource.FACEBOOK,
  linkedin: LeadSource.LINKEDIN,
  'linked in': LeadSource.LINKEDIN,
  instagram: LeadSource.INSTAGRAM,
  insta: LeadSource.INSTAGRAM,
  ig: LeadSource.INSTAGRAM,
  twitter: LeadSource.TWITTER,
  x: LeadSource.TWITTER,
  reddit: LeadSource.REDDIT,
  'google maps': LeadSource.GOOGLE_MAPS,
  'google map': LeadSource.GOOGLE_MAPS,
  gmaps: LeadSource.GOOGLE_MAPS,
  maps: LeadSource.GOOGLE_MAPS,
  google: LeadSource.GOOGLE_MAPS,
  website: LeadSource.WEBSITE,
  web: LeadSource.WEBSITE,
  'cold email': LeadSource.COLD_EMAIL,
  email: LeadSource.COLD_EMAIL,
  'cold call': LeadSource.COLD_CALL,
  call: LeadSource.COLD_CALL,
  phone: LeadSource.COLD_CALL,
  direct: LeadSource.DIRECT_CONTACT,
  'direct contact': LeadSource.DIRECT_CONTACT,
  referral: LeadSource.REFERRAL,
  referred: LeadSource.REFERRAL,
  'personal connection': LeadSource.PERSONAL_CONNECTION,
  personal: LeadSource.PERSONAL_CONNECTION,
  other: LeadSource.OTHER,
};

const SOCIAL_HOSTS: Partial<
  Record<ImportField, { hosts: RegExp; base: string; name: string }>
> = {
  facebookLink: {
    hosts: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/,
    base: 'https://www.facebook.com/',
    name: 'Facebook',
  },
  instagramLink: {
    hosts: /(^|\.)(instagram\.com|instagr\.am)$/,
    base: 'https://www.instagram.com/',
    name: 'Instagram',
  },
  linkedInLink: {
    hosts: /(^|\.)(linkedin\.com|lnkd\.in)$/,
    base: 'https://www.linkedin.com/in/',
    name: 'LinkedIn',
  },
  twitterLink: {
    hosts: /(^|\.)(twitter\.com|x\.com)$/,
    base: 'https://x.com/',
    name: 'X / Twitter',
  },
};

const quote = (v: string) => `“${v.length > 60 ? `${v.slice(0, 57)}…` : v}”`;

/** Returns a full https link, or null if the text isn't a web address. */
export function toUrl(raw: string): string | null {
  let v = raw.trim().replace(/\\([_#&])/g, '$1');
  if (/\s/.test(v)) return null;
  if (!/^https?:\/\//i.test(v)) v = `https://${v.replace(/^\/+/, '')}`;
  try {
    const u = new URL(v);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const hostOf = (url: string | null | undefined) => {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};
const phoneKey = (p: string | null | undefined) =>
  (p ?? '').replace(/\D/g, '').slice(-10);
/** Business name for duplicate checks: "Condor Tours & Travel, Inc" = "Condor Tours and Travel". */
export const nameKey = (n: string) =>
  norm(n)
    .replace(
      /\b(the|inc|llc|ltd|limited|co|corp|corporation|company|pvt|plc)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

/* ----------------------------------- rows ---------------------------------- */

export interface ImportedLead {
  businessName: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  status: LeadStatus;
  priority: LeadPriority;
  source: LeadSource | null;
  niche: string | null;
  facebookLink: string | null;
  linkedInLink: string | null;
  instagramLink: string | null;
  twitterLink: string | null;
  website: string | null;
  contactPerson: string | null;
  notes: string | null;
  isPotential: boolean;
  recommendedOpportunity: string | null;
  strength: number | null;
  qualification: number | null;
  proposedService: string | null;
}

export interface RowReport {
  /** Row number as shown in Google Sheets. */
  row: number;
  name: string;
  outcome: 'ready' | 'ready_with_notes' | 'skipped';
  /** Plain-language explanations, one per problem. */
  messages: string[];
}

export interface ImportDefaults {
  status?: LeadStatus;
  priority?: LeadPriority;
  source?: LeadSource;
  niche?: string;
  location?: string;
  isPotential?: boolean;
  recommendedOpportunity?: string;
  strength?: number;
  qualification?: number;
  proposedService?: string;
}

export interface ExistingLead {
  businessName: string;
  website: string | null;
  phone: string | null;
  email: string | null;
}

export interface ImportPlan {
  headerRow: number;
  columns: ImportColumn[];
  /** Rows with a business name or any other value (blank rows are left out). */
  totalRows: number;
  leads: Array<{ row: number; data: ImportedLead }>;
  reports: RowReport[];
}

export class ImportFileError extends Error {}

const TEXT_LIMIT = 1000;

/**
 * Builds the import plan: which rows will be added, which will be added with
 * some values left out, and which are skipped, each with a plain reason.
 */
export function planLeadImport(
  text: string,
  defaults: ImportDefaults = {},
  existing: ExistingLead[] = [],
): ImportPlan {
  if (text.startsWith('PK\u0003\u0004')) {
    throw new ImportFileError(
      'This is an Excel file, not a CSV. In Google Sheets choose File → Download → Comma-separated values (.csv), then upload that file.',
    );
  }
  const grid = parseCsv(text);
  if (!grid.some((r) => r.some(Boolean)))
    throw new ImportFileError(
      'The file is empty. Check that you downloaded the right tab of your sheet.',
    );

  // The header row is the first row (within the first 10) that has a name
  // column and at least one other column we recognise. Title rows above it,
  // like "Atlanta Leads", are skipped.
  let headerIndex = -1;
  for (let i = 0; i < Math.min(10, grid.length); i++) {
    const fields = grid[i].map(fieldForHeader);
    if (fields.includes('businessName') && fields.filter(Boolean).length >= 2) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new ImportFileError(
      'We couldn’t find the column headings. The first row of your sheet (or the row under a title) should have headings such as “Agency Name”, “Phone”, “Email” and “Website”.',
    );
  }

  const headers = grid[headerIndex];
  const used = new Map<ImportField, string>();
  const columns: ImportColumn[] = headers.map((header, i) => {
    const letter = columnLetter(i);
    const field = fieldForHeader(header);
    if (!header)
      return {
        letter,
        header: '',
        field: null,
        label: null,
        ignoredReason: 'No heading',
      };
    if (!field)
      return {
        letter,
        header,
        field: null,
        label: null,
        ignoredReason: 'Not a lead detail we store',
      };
    if (used.has(field)) {
      return {
        letter,
        header,
        field: null,
        label: null,
        ignoredReason: `Column ${used.get(field)} is already used for ${FIELD_LABELS[field]}`,
      };
    }
    used.set(field, letter);
    return { letter, header, field, label: FIELD_LABELS[field] };
  });

  const body = grid.slice(headerIndex + 1);
  const nonBlank = body.filter((r) => r.some((c) => c && !isBlank(c))).length;
  if (nonBlank > MAX_IMPORT_ROWS) {
    throw new ImportFileError(
      `This file has ${nonBlank.toLocaleString()} leads. Upload at most ${MAX_IMPORT_ROWS.toLocaleString()} at a time: split the sheet into smaller files.`,
    );
  }

  // Existing leads, for "already in Leads" checks.
  const existingByName = new Map<string, ExistingLead[]>();
  for (const e of existing) {
    const k = nameKey(e.businessName);
    if (!k) continue;
    existingByName.set(k, [...(existingByName.get(k) ?? []), e]);
  }
  const sameLead = (
    a: { website: string | null; phone: string | null; email: string | null },
    b: { website: string | null; phone: string | null; email: string | null },
  ) => {
    const ah = hostOf(a.website),
      bh = hostOf(b.website);
    const ap = phoneKey(a.phone),
      bp = phoneKey(b.phone);
    const ae = (a.email ?? '').toLowerCase(),
      be = (b.email ?? '').toLowerCase();
    const aHas = ah || ap.length >= 7 || ae,
      bHas = bh || bp.length >= 7 || be;
    if (!aHas || !bHas) return true; // same name and nothing else to tell them apart
    return (
      (!!ah && ah === bh) ||
      (ap.length >= 7 && ap === bp) ||
      (!!ae && ae === be)
    );
  };

  const seen = new Map<
    string,
    Array<{
      row: number;
      website: string | null;
      phone: string | null;
      email: string | null;
    }>
  >();
  const leads: ImportPlan['leads'] = [];
  const reports: RowReport[] = [];
  let totalRows = 0;

  body.forEach((cells, idx) => {
    const row = headerIndex + idx + 2; // 1-based spreadsheet row
    if (!cells.some((c) => c && !isBlank(c))) return; // empty row
    totalRows++;

    const raw: Partial<Record<ImportField, string>> = {};
    columns.forEach((col, i) => {
      if (!col.field) return;
      const v = (cells[i] ?? '').replace(/^"+|"+$/g, '').trim();
      if (v && !isBlank(v)) raw[col.field] = v;
    });

    const name = (raw.businessName ?? '').replace(/\s+/g, ' ').trim();
    const notes: string[] = [];
    const extraNotes: string[] = [];

    if (!name) {
      const hint = raw.website ?? raw.email ?? raw.phone ?? raw.facebookLink;
      reports.push({
        row,
        name: hint ? `(no name) ${hint}` : '(no name)',
        outcome: 'skipped',
        messages: [
          `The business name is empty. Every lead needs a name: add it in column ${used.get('businessName')} and upload this row again.`,
        ],
      });
      return;
    }

    const text = (field: ImportField, limit = TEXT_LIMIT): string | null => {
      const v = raw[field];
      if (!v) return null;
      if (v.length > limit) {
        notes.push(
          `${FIELD_LABELS[field]} was longer than ${limit.toLocaleString()} characters, so the end is cut off.`,
        );
        return v.slice(0, limit);
      }
      return v;
    };

    // Email: keep the first real address.
    let email: string | null = null;
    if (raw.email) {
      const parts = raw.email.split(/[\s,;/|]+/).filter(Boolean);
      const valid = parts.filter((p) =>
        /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(p.replace(/^mailto:/i, '')),
      );
      if (valid.length) {
        email = valid[0].replace(/^mailto:/i, '').toLowerCase();
        if (valid.length > 1) {
          extraNotes.push(`Other emails: ${valid.slice(1).join(', ')}`);
          notes.push(
            `More than one email was given. We use ${email} as the email and keep the others in the notes.`,
          );
        }
      } else {
        notes.push(
          `The email ${quote(raw.email)} isn’t an email address, so the email is left empty.`,
        );
      }
    }

    // Phone: keep as typed, but it must contain a real number.
    let phone: string | null = null;
    if (raw.phone) {
      const digits = raw.phone.replace(/\D/g, '');
      if (/\d[.,]\d+e\+?\d+/i.test(raw.phone)) {
        notes.push(
          `The phone ${quote(raw.phone)} was changed into a number by the spreadsheet, so its digits are lost. It is left empty. Format the phone column as “Plain text” in Google Sheets to stop this.`,
        );
      } else if (digits.length < 6 || digits.length > 20) {
        notes.push(
          `The phone ${quote(raw.phone)} doesn’t look like a phone number, so the phone is left empty.`,
        );
      } else {
        phone = raw.phone.replace(/\s+/g, ' ').slice(0, 100);
      }
    }

    // Website and social links.
    let website: string | null = null;
    if (raw.website) {
      website = toUrl(raw.website);
      if (!website)
        notes.push(
          `The website ${quote(raw.website)} isn’t a web address, so the website is left empty.`,
        );
    }
    const social = (field: ImportField): string | null => {
      const v = raw[field];
      const rule = SOCIAL_HOSTS[field]!;
      if (!v) return null;
      const handle = /^@([\w.]{2,})$/.exec(v);
      if (handle) return rule.base + handle[1];
      const url = toUrl(v);
      if (!url || !rule.hosts.test(hostOf(url))) {
        notes.push(
          `${rule.name} has ${quote(v)}, which isn’t a ${rule.name} link, so it is left empty.`,
        );
        return null;
      }
      return url;
    };

    // Status, priority, source.
    let status = defaults.status ?? LeadStatus.NEW;
    if (raw.status) {
      const s =
        STATUS_WORDS[norm(raw.status)] ??
        (Object.values(LeadStatus) as string[]).find(
          (x) => x === raw.status!.toUpperCase().replace(/\s+/g, '_'),
        );
      if (s) status = s;
      else
        notes.push(
          `The status ${quote(raw.status)} isn’t one we use, so the lead is set to “${statusLabel(status)}”. Use New, Email Sent, DM Sent, Cold Call, Followed Up, Responded, Ignored or Converted.`,
        );
    }
    let priority = defaults.priority ?? LeadPriority.MEDIUM;
    if (raw.priority) {
      const p = PRIORITY_WORDS[norm(raw.priority)];
      if (p) priority = p;
      else
        notes.push(
          `The priority ${quote(raw.priority)} isn’t High, Medium or Low, so it’s set to ${cap(priority)}.`,
        );
    }
    let source: LeadSource | null = defaults.source ?? null;
    if (raw.source) {
      const s = SOURCE_WORDS[norm(raw.source)];
      if (s) source = s;
      else {
        notes.push(
          `The source ${quote(raw.source)} isn’t one we track, so it goes in the notes instead.`,
        );
        extraNotes.push(`Source: ${raw.source}`);
      }
    }

    // Ratings 1–5.
    const rating = (field: 'strength' | 'qualification'): number | null => {
      const v = raw[field];
      if (!v) return defaults[field] ?? null;
      const m = /^\s*([1-5])(\s*(\/|out of)\s*5)?(\s*stars?)?\s*$/i.exec(v);
      if (m) return Number(m[1]);
      const stars = (v.match(/[★⭐]/g) ?? []).length;
      if (stars >= 1 && stars <= 5) return stars;
      extraNotes.push(
        `${field === 'strength' ? 'Strengths' : 'Qualification'}: ${v}`,
      );
      notes.push(
        `${FIELD_LABELS[field]} should be a number from 1 to 5. We put ${quote(v)} in the notes instead.`,
      );
      return defaults[field] ?? null;
    };

    let isPotential = defaults.isPotential ?? false;
    if (raw.isPotential) {
      const v = norm(raw.isPotential);
      if (['yes', 'y', 'true', '1', 'potential'].includes(v))
        isPotential = true;
      else if (['no', 'n', 'false', '0'].includes(v)) isPotential = false;
      else
        notes.push(
          `“Potential lead” should be Yes or No, not ${quote(raw.isPotential)}, so it stays ${isPotential ? 'Yes' : 'No'}.`,
        );
    }

    const data: ImportedLead = {
      businessName: name.slice(0, 200),
      email,
      phone,
      location: text('location') ?? defaults.location ?? null,
      status,
      priority,
      source,
      niche: text('niche') ?? defaults.niche ?? null,
      facebookLink: social('facebookLink'),
      linkedInLink: social('linkedInLink'),
      instagramLink: social('instagramLink'),
      twitterLink: social('twitterLink'),
      website,
      contactPerson: text('contactPerson'),
      notes: null,
      isPotential,
      recommendedOpportunity:
        text('recommendedOpportunity') ??
        defaults.recommendedOpportunity ??
        null,
      strength: rating('strength'),
      qualification: rating('qualification'),
      proposedService:
        text('proposedService') ?? defaults.proposedService ?? null,
    };
    if (name.length > 200)
      notes.push(
        'The business name was longer than 200 characters, so the end is cut off.',
      );
    const noteText = [text('notes', 5000), ...extraNotes]
      .filter(Boolean)
      .join('\n');
    data.notes = noteText || null;

    // Duplicates in the same file.
    const key = nameKey(name);
    const earlier = (seen.get(key) ?? []).find((s) => sameLead(s, data));
    if (earlier) {
      reports.push({
        row,
        name,
        outcome: 'skipped',
        messages: [
          `This looks like the same business as row ${earlier.row} in your file, so it’s added only once. Delete one of the two rows if they’re the same.`,
        ],
      });
      return;
    }
    seen.set(key, [
      ...(seen.get(key) ?? []),
      { row, website: data.website, phone: data.phone, email: data.email },
    ]);

    // Already in Leads.
    if (
      existing.length &&
      (existingByName.get(key) ?? []).some((e) => sameLead(e, data))
    ) {
      reports.push({
        row,
        name,
        outcome: 'skipped',
        messages: [
          'This business is already in Leads (same name and the same website, phone or email), so it isn’t added again.',
        ],
      });
      return;
    }

    if (
      !data.email &&
      !data.phone &&
      !data.website &&
      !data.facebookLink &&
      !data.instagramLink &&
      !data.linkedInLink &&
      !data.twitterLink
    ) {
      notes.push(
        'There’s no way to contact this business yet (no phone, email, website or social link). It’s added, but add contact details soon.',
      );
    }

    leads.push({ row, data });
    reports.push({
      row,
      name,
      outcome: notes.length ? 'ready_with_notes' : 'ready',
      messages: notes,
    });
  });

  return { headerRow: headerIndex + 1, columns, totalRows, leads, reports };
}

const cap = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();
const statusLabel = (s: LeadStatus) =>
  s.split('_').map(cap).join(' ').replace('Dm', 'DM');
