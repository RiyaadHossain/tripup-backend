/**
 * Shared, email-client-safe building blocks for every TripUp email.
 *
 * Email clients (Gmail, Outlook, Apple Mail) ignore <style> blocks and most
 * modern CSS, so everything here is table layout with inline styles, a
 * bulletproof button, and a plain-text twin for every message.
 */

import { LOGO_SRC_TOKEN } from './logo';

/** TripUp brand palette (website/design system). */
export const BRAND = {
  name: 'TripUp Studio',
  black: '#000000',
  night: '#121418', // page dark / header
  carbon: '#1A1D22', // raised dark surface
  slate: '#2A2D33', // body text on light
  gray: '#868B97', // muted labels
  lime: '#C5E81E', // primary accent (on dark, buttons)
  olive: '#8BA02A', // accent text on light backgrounds
  oliveDeep: '#1C2008', // text on lime
  limeSoft: '#F5FAE1',
  light: '#F2F2F2', // page background
  line: '#E4E5E7',
  ink: '#121418',
  body: '#2A2D33',
  muted: '#6B7080',
  danger: '#D93636',
  dangerSoft: '#FDF1F1',
  warning: '#B7791F',
  warningSoft: '#FEF8EC',
  success: '#5E7D12',
  successSoft: '#F5FAE1',
};

/** Inter for text, Outfit for headings (loaded where the client allows). */
const FONT =
  "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const HEAD =
  "'Outfit', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Consolas, 'Liberation Mono', monospace";

/** Escapes user-supplied text for HTML. Use on every dynamic value. */
export function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The admin panel (frontend). Every link in an email points here. */
export const ADMIN_APP_URL = 'https://admin-tripup-studio.vercel.app';

/**
 * A link into the admin panel. Fixed in code on purpose: an old FRONTEND_URL
 * environment value (e.g. the Lovable preview) must not redirect email links.
 */
export function adminUrl(path = ''): string {
  return `${ADMIN_APP_URL}${path}`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function paragraph(html: string): string {
  return `<p style="margin:0 0 16px;font:400 15px/1.6 ${FONT};color:${BRAND.body};">${html}</p>`;
}

export function button(label: string, href: string): string {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;">
  <tr><td style="border-radius:10px;background:${BRAND.lime};">
    <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:14px 26px;font:700 15px/1 ${HEAD};color:${BRAND.oliveDeep};text-decoration:none;border-radius:10px;letter-spacing:0.1px;">${esc(label)} &rarr;</a>
  </td></tr>
</table>`;
}

type Tone = 'info' | 'danger' | 'warning' | 'success';
const TONES: Record<Tone, { bg: string; bar: string }> = {
  info: { bg: BRAND.limeSoft, bar: BRAND.olive },
  danger: { bg: BRAND.dangerSoft, bar: BRAND.danger },
  warning: { bg: BRAND.warningSoft, bar: BRAND.warning },
  success: { bg: BRAND.successSoft, bar: BRAND.success },
};

/** A tinted callout box with a coloured left edge. */
export function callout(html: string, tone: Tone = 'info'): string {
  const t = TONES[tone];
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
  <tr><td style="background:${t.bg};border-left:4px solid ${t.bar};border-radius:8px;padding:14px 16px;font:400 14px/1.6 ${FONT};color:${BRAND.body};">${html}</td></tr>
</table>`;
}

/** Label/value rows, e.g. login details. Values are escaped here. */
export function details(
  rows: [label: string, value: string, mono?: boolean][],
): string {
  const tr = rows
    .map(
      ([label, value, mono]) => `
  <tr>
    <td style="padding:10px 14px;border-bottom:1px solid ${BRAND.line};font:500 13px/1.4 ${FONT};color:${BRAND.muted};width:38%;">${esc(label)}</td>
    <td style="padding:10px 14px;border-bottom:1px solid ${BRAND.line};font:600 14px/1.4 ${mono ? MONO : FONT};color:${BRAND.ink};word-break:break-all;">${esc(value)}</td>
  </tr>`,
    )
    .join('');
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border:1px solid ${BRAND.line};border-radius:10px;border-collapse:separate;overflow:hidden;">${tr}
</table>`;
}

/** A row of big numbers with labels (2–4 work best). */
export function stats(
  items: { label: string; value: string | number; tone?: Tone }[],
): string {
  const width = Math.floor(100 / Math.max(1, items.length));
  const cells = items
    .map((s) => {
      const color =
        s.tone === 'danger'
          ? BRAND.danger
          : s.tone === 'warning'
            ? BRAND.warning
            : s.tone === 'success'
              ? BRAND.success
              : BRAND.ink;
      return `
    <td width="${width}%" style="padding:0 4px 6px;" valign="top">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="background:#F7F8F5;border:1px solid ${BRAND.line};border-radius:10px;padding:16px 10px;text-align:center;">
          <div style="font:700 26px/1.1 ${HEAD};color:${color};">${esc(s.value)}</div>
          <div style="margin-top:6px;font:500 12px/1.3 ${FONT};color:${BRAND.muted};">${esc(s.label)}</div>
        </td></tr>
      </table>
    </td>`;
    })
    .join('');
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;">
  <tr>${cells}
  </tr>
</table>`;
}

export function sectionTitle(text: string): string {
  return `<h2 style="margin:26px 0 10px;font:600 16px/1.4 ${HEAD};color:${BRAND.ink};">${text}</h2>`;
}

export interface TaskLine {
  code?: string | null;
  title: string;
  /** e.g. "Due today", "3 days overdue" */
  note?: string;
  noteTone?: Tone;
  href?: string;
}

/** A compact list of tasks with their code and a due note. */
export function taskList(tasks: TaskLine[], more = 0): string {
  if (!tasks.length) return '';
  const rows = tasks
    .map((t) => {
      const noteColor =
        t.noteTone === 'danger'
          ? BRAND.danger
          : t.noteTone === 'warning'
            ? BRAND.warning
            : BRAND.muted;
      const title = t.href
        ? `<a href="${esc(t.href)}" style="color:${BRAND.ink};text-decoration:none;">${esc(t.title)}</a>`
        : esc(t.title);
      return `
  <tr>
    <td style="padding:10px 12px;border-bottom:1px solid ${BRAND.line};">
      ${t.code ? `<span style="display:inline-block;margin-right:8px;padding:1px 6px;border-radius:4px;background:${BRAND.night};font:600 11px/18px ${MONO};color:${BRAND.lime};">${esc(t.code)}</span>` : ''}<span style="font:500 14px/1.5 ${FONT};color:${BRAND.ink};">${title}</span>
    </td>
    <td style="padding:10px 12px;border-bottom:1px solid ${BRAND.line};text-align:right;white-space:nowrap;font:500 12px/1.5 ${FONT};color:${noteColor};">${esc(t.note ?? '')}</td>
  </tr>`;
    })
    .join('');
  const extra = more
    ? `<tr><td colspan="2" style="padding:10px 12px;font:400 13px/1.5 ${FONT};color:${BRAND.muted};">and ${more} more…</td></tr>`
    : '';
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border:1px solid ${BRAND.line};border-radius:10px;border-collapse:separate;">${rows}${extra}
</table>`;
}

export interface LayoutOptions {
  /** Shown in the inbox list next to the subject; keep under ~100 chars. */
  preheader: string;
  emoji: string;
  heading: string;
  /** Already-safe HTML built from the helpers above. */
  body: string;
  /** Small print under the card, e.g. why they got it. */
  footnote?: string;
}

export function layout({
  preheader,
  emoji,
  heading,
  body,
  footnote,
}: LayoutOptions): string {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>${esc(heading)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@500;600;700&display=swap" rel="stylesheet">
<style>
  @media (max-width: 520px) {
    .tu-pad { padding-left: 22px !important; padding-right: 22px !important; }
    .tu-h1 { font-size: 22px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${BRAND.light};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.light};">
  <tr><td align="center" style="padding:28px 12px 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
      <tr><td style="background:${BRAND.night};border-radius:18px 18px 0 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr><td class="tu-pad" style="padding:22px 32px 0;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:36px;"><img src="${LOGO_SRC_TOKEN}" width="36" height="36" alt="TripUp" style="display:block;width:36px;height:36px;border-radius:9px;border:0;"></td>
              <td style="padding-left:10px;font:700 17px/1 ${HEAD};color:#FFFFFF;letter-spacing:-0.2px;">TripUp <span style="color:${BRAND.lime};">Studio</span></td>
            </tr></table>
          </td></tr>
          <tr><td class="tu-pad" style="padding:30px 32px 30px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:48px;height:48px;border-radius:12px;background:${BRAND.carbon};border:1px solid ${BRAND.slate};text-align:center;font:400 24px/48px ${FONT};">${emoji}</td>
            </tr></table>
            <h1 class="tu-h1" style="margin:18px 0 0;font:700 26px/1.25 ${HEAD};color:#FFFFFF;letter-spacing:-0.4px;">${esc(heading)}</h1>
          </td></tr>
          <tr><td style="height:4px;background:${BRAND.lime};font-size:0;line-height:0;">&nbsp;</td></tr>
        </table>
      </td></tr>
      <tr><td class="tu-pad" style="background:#FFFFFF;border-radius:0 0 18px 18px;padding:30px 32px 14px;">${body}</td></tr>
      <tr><td style="padding:22px 12px 0;text-align:center;font:400 12px/1.7 ${FONT};color:${BRAND.muted};">
        ${footnote ? `${footnote}<br>` : ''}
        <a href="${esc(adminUrl())}" style="color:${BRAND.olive};text-decoration:none;font-weight:600;">Open TripUp Studio</a> &nbsp;·&nbsp; &copy; ${year} ${BRAND.name}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/** Plain-text version: the same content without markup. */
export function plainText(
  lines: (string | false | null | undefined)[],
): string {
  return [
    ...lines.filter((l): l is string => typeof l === 'string'),
    '',
    '—',
    `${BRAND.name} · ${adminUrl()}`,
  ].join('\n');
}
