import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Permission } from 'src/common/decorators/permission.decorator';
import { perm } from 'src/common/constants/permissions.constant';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { UpdateWebsiteSettingsDto } from './dto/update-website-settings.dto';
import { SiteSettingsService } from './site-settings.service';

/** Read by the public website; no sign-in needed. */
@Controller('site-settings')
export class PublicSiteSettingsController {
  constructor(private readonly service: SiteSettingsService) {}

  @Get()
  @Header(
    'Cache-Control',
    'public, max-age=60, s-maxage=60, stale-while-revalidate=300',
  )
  getWebsite() {
    return this.service.getWebsite();
  }
}

/** Edited in the admin's Settings page. */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/site-settings')
export class AdminSiteSettingsController {
  constructor(private readonly service: SiteSettingsService) {}

  @Get()
  @Permission(perm('settings', 'READ'))
  getWebsite() {
    return this.service.getWebsite();
  }

  @Put()
  @Permission(perm('settings', 'UPDATE'))
  updateWebsite(
    @Body() dto: UpdateWebsiteSettingsDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.updateWebsite(dto, userId);
  }
}
