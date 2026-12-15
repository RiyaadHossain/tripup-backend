import { Injectable } from '@nestjs/common';
import { Prisma } from 'generated/src/prisma/client';
import { PrismaService } from 'src/database/prisma/prisma.service';
import { UserActivityService } from 'src/modules/user-activity/user-activity.service';
import { sanitizeWebsiteSettings } from './site-settings.sanitize';
import type { WebsiteSettings } from './site-settings.defaults';

const KEY = 'website';

@Injectable()
export class SiteSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: UserActivityService,
  ) {}

  /** The current settings, filled out with defaults for anything never saved. */
  async getWebsite(): Promise<WebsiteSettings & { updatedAt: string | null }> {
    // Until the site_settings table exists (P2021), serve the defaults.
    const row = await this.prisma.siteSetting
      .findUnique({ where: { key: KEY } })
      .catch((e: { code?: string }) => {
        if (e?.code === 'P2021') return null;
        throw e;
      });
    return {
      ...sanitizeWebsiteSettings(row?.value ?? {}),
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  }

  async updateWebsite(input: unknown, userId: string) {
    const value = sanitizeWebsiteSettings(input);
    const json = value as unknown as Prisma.InputJsonValue;
    const row = await this.prisma.siteSetting.upsert({
      where: { key: KEY },
      create: { key: KEY, value: json, updatedById: userId },
      update: { value: json, updatedById: userId },
    });
    void this.activity.log('UPDATE', 'settings', userId, {
      id: KEY,
      name: 'Website settings',
    });
    return { ...value, updatedAt: row.updatedAt.toISOString() };
  }
}
