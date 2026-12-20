import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { Permission } from 'src/common/decorators/permission.decorator';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { perm } from 'src/common/constants/permissions.constant';
import { UserActivityService } from './user-activity.service';
import { CheckInDto, QueryActivitiesDto } from './dto/query-activities.dto';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller(['admin/activities', 'user-activities'])
export class UserActivityController {
  constructor(private readonly service: UserActivityService) {}

  /**
   * POST /admin/activities/check-in  { tzOffset }  (one call per visit)
   * Records a visit (Check In) for the signed-in user and returns
   * their streak. Any signed-in user may check in.
   */
  @Post('check-in')
  @HttpCode(200)
  checkIn(@CurrentUser('sub') userId: string, @Body() dto: CheckInDto) {
    return this.service.checkIn(userId, dto.tzOffset ?? 0);
  }

  /**
   * GET /admin/activities/me or GET /user-activities/me
   * Returns the authenticated user's own activity feed.
   * Accessible by any authenticated user without permission restrictions.
   */
  @Get('me')
  findMine(
    @CurrentUser('sub') userId: string,
    @Query() query: QueryActivitiesDto,
  ) {
    return this.service.findMine(userId, query);
  }

  /**
   * GET /admin/activities/user/:userId or GET /user-activities/user/:userId
   * Returns activity feed for any user (admin/supervisor use case).
   * Requires `user_activity.READ` permission.
   */
  @Get('user/:userId')
  @Permission(perm('user_activity', 'READ'))
  findByUser(
    @Param('userId') userId: string,
    @Query() query: QueryActivitiesDto,
  ) {
    return this.service.findByUser(userId, query);
  }
}
