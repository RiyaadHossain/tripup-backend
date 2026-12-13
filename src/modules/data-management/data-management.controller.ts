import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { Permission } from 'src/common/decorators/permission.decorator';
import { perm } from 'src/common/constants/permissions.constant';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { DataManagementService } from './data-management.service';
import { DeleteAllDataDto } from './dto/delete-all-data.dto';
import { SeedWebsiteContentDto } from './dto/seed-website-content.dto';

/**
 * Whole-database administration.
 *
 *   GET  /admin/data-management/summary     data_management.read
 *   GET  /admin/data-management/export      data_management.read
 *   POST /admin/data-management/seed        data_management.create
 *   POST /admin/data-management/seed-content data_management.create
 *   POST /admin/data-management/delete-all  data_management.delete
 *
 * Super Admin passes every check, as elsewhere.
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/data-management')
export class DataManagementController {
  constructor(private readonly service: DataManagementService) {}

  @Get('summary')
  @Permission(perm('data_management', 'READ'))
  summary(@Request() req: { user: JwtPayload }) {
    return this.service.summary(req.user.sub);
  }

  @Get('export')
  @Permission(perm('data_management', 'READ'))
  export(@Request() req: { user: JwtPayload }) {
    return this.service.export(req.user.sub);
  }

  @Post('seed')
  @HttpCode(200)
  @Permission(perm('data_management', 'CREATE'))
  seed(@Request() req: { user: JwtPayload }) {
    return this.service.seed(req.user.sub);
  }

  /** Creates the website's built-in case studies, playbooks, insights and team. */
  @Post('seed-content')
  @HttpCode(200)
  @Permission(perm('data_management', 'CREATE'))
  seedContent(
    @Body() dto: SeedWebsiteContentDto,
    @Request() req: { user: JwtPayload },
  ) {
    return this.service.seedWebsiteContent(req.user.sub, dto.datasets);
  }

  @Post('delete-all')
  @HttpCode(200)
  @Permission(perm('data_management', 'DELETE'))
  deleteAll(
    @Body() dto: DeleteAllDataDto,
    @Request() req: { user: JwtPayload },
  ) {
    return this.service.deleteAll(req.user.sub, dto.confirmation);
  }
}
