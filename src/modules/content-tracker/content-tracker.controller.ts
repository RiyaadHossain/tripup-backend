import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { perm } from 'src/common/constants/permissions.constant';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { Permission } from 'src/common/decorators/permission.decorator';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import type { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';
import { ContentTrackerService } from './content-tracker.service';
import {
  CreateEntriesDto,
  CreateEntryDto,
  CreatePlatformDto,
  OverviewQueryDto,
  SetMilestoneTargetsDto,
  UpdateEntryDto,
  UpdatePlatformDto,
} from './dto/content-tracker.dto';

const P = (action: 'READ' | 'CREATE' | 'UPDATE' | 'DELETE') =>
  perm('content_tracker', action);

/**
 * The content team's daily upload tracker. Everyone can view it; content
 * roles log their own uploads; the Content Manager manages platforms,
 * milestone targets and everyone's uploads (checked in the service).
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/content-tracker')
export class ContentTrackerController {
  constructor(private readonly service: ContentTrackerService) {}

  /** GET /admin/content-tracker?tzOffset=360 */
  @Get()
  @Permission(P('READ'))
  overview(@CurrentUser() user: JwtPayload, @Query() q: OverviewQueryDto) {
    return this.service.overview(user, q.tzOffset);
  }

  @Get('platforms')
  @Permission(P('READ'))
  platforms() {
    return this.service.listPlatforms();
  }

  @Post('platforms')
  @Permission(P('UPDATE'))
  createPlatform(
    @Body() dto: CreatePlatformDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.createPlatform(dto, userId);
  }

  @Patch('platforms/:id')
  @Permission(P('UPDATE'))
  updatePlatform(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlatformDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.updatePlatform(id, dto, userId);
  }

  @Delete('platforms/:id')
  @Permission(P('DELETE'))
  removePlatform(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.removePlatform(id, userId);
  }

  @Post('entries')
  @Permission(P('CREATE'))
  createEntry(
    @Body() dto: CreateEntryDto,
    @CurrentUser() user: JwtPayload,
    @Query() q: OverviewQueryDto,
  ) {
    return this.service.createEntry(dto, user, q.tzOffset);
  }

  /** One log for several platforms, saved together or not at all. */
  @Post('entries/batch')
  @Permission(P('CREATE'))
  createEntries(
    @Body() dto: CreateEntriesDto,
    @CurrentUser() user: JwtPayload,
    @Query() q: OverviewQueryDto,
  ) {
    return this.service.createEntries(dto, user, q.tzOffset);
  }

  /** Own uploads need CREATE; anyone's need UPDATE (checked in the service). */
  @Patch('entries/:id')
  @Permission(P('CREATE'))
  updateEntry(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEntryDto,
    @CurrentUser() user: JwtPayload,
    @Query() q: OverviewQueryDto,
  ) {
    return this.service.updateEntry(id, dto, user, q.tzOffset);
  }

  /** Own uploads need CREATE; anyone's need DELETE (checked in the service). */
  @Delete('entries/:id')
  @Permission(P('CREATE'))
  removeEntry(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.removeEntry(id, user);
  }

  @Get('milestones')
  @Permission(P('READ'))
  milestones() {
    return this.service.milestoneProgress();
  }

  @Put('milestones/:id/targets')
  @Permission(P('UPDATE'))
  setTargets(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetMilestoneTargetsDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.setMilestoneTargets(id, dto, userId);
  }
}
