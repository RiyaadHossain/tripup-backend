import { IsObject } from 'class-validator';

/** The full settings object; fields are checked in sanitizeWebsiteSettings. */
export class UpdateWebsiteSettingsDto {
  @IsObject()
  seo: Record<string, unknown>;

  @IsObject()
  contact: Record<string, unknown>;

  @IsObject()
  social: Record<string, unknown>;

  @IsObject()
  contactPage: Record<string, unknown>;
}
