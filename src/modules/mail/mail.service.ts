import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as nodemailer from 'nodemailer';
import { RenderedEmail, adminUrl } from './templates/layout';
import { LOGO_CID, LOGO_PNG_BASE64, LOGO_SRC_TOKEN } from './templates/logo';
import {
  competitionWinnersEmail,
  MonthlyReportData,
  monthlyReportEmail,
  passwordChangedEmail,
  passwordResetEmail,
  taskAssignedEmail,
  WeeklyReportData,
  weeklyTaskReportEmail,
  welcomeEmail,
} from './templates/emails';

/**
 * Sends every TripUp email with the shared designed template.
 *
 * Configuration (environment):
 *  - MAIL_HOST / MAIL_PORT / MAIL_USER / MAIL_PASS / MAIL_FROM — SMTP.
 *    For Gmail use smtp.gmail.com, port 587 (or 465) and an App Password;
 *    Gmail refuses the normal account password over SMTP.
 *  - MAIL_PREVIEW_DIR — when set, emails are written there as .html files
 *    instead of being sent (for local development and design review).
 *  - MAIL_DISABLED=true — skip sending entirely.
 *
 * Sending never throws: a failed email must not break the action that
 * triggered it. Failures are logged.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter | null;
  private readonly previewDir = process.env.MAIL_PREVIEW_DIR || '';

  constructor() {
    const port = Number(process.env.MAIL_PORT) || 587;
    this.transporter =
      process.env.MAIL_HOST && process.env.MAIL_DISABLED !== 'true'
        ? nodemailer.createTransport({
            host: process.env.MAIL_HOST,
            port,
            secure: port === 465,
            auth: process.env.MAIL_USER
              ? { user: process.env.MAIL_USER, pass: process.env.MAIL_PASS }
              : undefined,
          })
        : null;
  }

  /** Sends one rendered email. Returns true when it was sent (or previewed). */
  async send(to: string, email: RenderedEmail, kind: string): Promise<boolean> {
    if (!to) return false;
    if (this.previewDir) return this.writePreview(to, email, kind);
    if (!this.transporter) {
      this.logger.warn(
        `Mail is not configured; skipped ${kind} email to ${to}`,
      );
      return false;
    }
    try {
      await this.transporter.sendMail({
        from: process.env.MAIL_FROM || process.env.MAIL_USER,
        to,
        subject: email.subject,
        html: email.html.split(LOGO_SRC_TOKEN).join(`cid:${LOGO_CID}`),
        text: email.text,
        // The logo travels with the email, so it shows without remote images.
        attachments: email.html.includes(LOGO_SRC_TOKEN)
          ? [
              {
                filename: 'tripup-logo.png',
                content: Buffer.from(LOGO_PNG_BASE64, 'base64'),
                cid: LOGO_CID,
                contentType: 'image/png',
              },
            ]
          : [],
      });
      this.logger.log(`Sent ${kind} email to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send ${kind} email to ${to}`,
        error as Error,
      );
      return false;
    }
  }

  private writePreview(to: string, email: RenderedEmail, kind: string) {
    try {
      fs.mkdirSync(this.previewDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeTo = to.replace(/[^a-z0-9@._-]/gi, '_');
      const base = path.join(this.previewDir, `${stamp}_${kind}_${safeTo}`);
      const banner = `<!-- To: ${to} | Subject: ${email.subject} -->\n`;
      const html = email.html
        .split(LOGO_SRC_TOKEN)
        .join(`data:image/png;base64,${LOGO_PNG_BASE64}`);
      fs.writeFileSync(`${base}.html`, banner + html, 'utf8');
      fs.writeFileSync(
        `${base}.txt`,
        `To: ${to}\nSubject: ${email.subject}\n\n${email.text}`,
        'utf8',
      );
      this.logger.log(`Previewed ${kind} email to ${to} → ${base}.html`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to write ${kind} email preview`,
        error as Error,
      );
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Account
  // ---------------------------------------------------------------------------

  sendWelcomeEmail(
    to: string,
    name: string,
    addedByName: string | null,
    roleName: string | null,
    temporaryPassword?: string,
  ) {
    return this.send(
      to,
      welcomeEmail({ to, name, addedByName, roleName, temporaryPassword }),
      'welcome',
    );
  }

  sendPasswordResetEmail(
    to: string,
    resetToken: string,
    name?: string | null,
    expiresInMinutes = 60,
  ) {
    const resetLink = adminUrl(
      `/reset-password?token=${encodeURIComponent(resetToken)}`,
    );
    return this.send(
      to,
      passwordResetEmail({ name, resetLink, expiresInMinutes }),
      'password-reset',
    );
  }

  sendPasswordChangedEmail(to: string, name?: string | null) {
    return this.send(
      to,
      passwordChangedEmail({ name, when: new Date() }),
      'password-changed',
    );
  }

  // ---------------------------------------------------------------------------
  // Tasks & reports
  // ---------------------------------------------------------------------------

  sendTaskAssignedEmail(
    to: string,
    data: Parameters<typeof taskAssignedEmail>[0],
  ) {
    return this.send(to, taskAssignedEmail(data), 'task-assigned');
  }

  sendWeeklyTaskReport(to: string, data: WeeklyReportData) {
    return this.send(to, weeklyTaskReportEmail(data), 'weekly-task-report');
  }

  sendMonthlyReport(to: string, data: MonthlyReportData) {
    return this.send(to, monthlyReportEmail(data), 'monthly-report');
  }

  sendCompetitionWinners(
    to: string,
    data: Parameters<typeof competitionWinnersEmail>[0],
  ) {
    return this.send(to, competitionWinnersEmail(data), 'competition-winners');
  }
}
