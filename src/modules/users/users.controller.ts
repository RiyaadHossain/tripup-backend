import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { SuperAdminGuard } from 'src/common/guards/super-admin.guard';
import { Permission } from 'src/common/decorators/permission.decorator';
import { perm } from 'src/common/constants/permissions.constant';
import { UsersService } from './users.service';
import { MemberPerformanceService } from './member-performance.service';
import { MemberPerformanceQueryDto } from './dto/member-performance-query.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserRoleDto } from './dto/update-user-role.dto';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly performanceService: MemberPerformanceService,
  ) {}

  /**
   * POST /users
   * Admin creates a new user. Password is auto-generated and emailed.
   */
  @Post()
  @Permission(perm('team_management', 'CREATE'))
  create(@Body() dto: CreateUserDto, @Request() req: { user: JwtPayload }) {
    return this.usersService.create(dto, req.user.sub);
  }

  /**
   * GET /users
   * Returns all users with their roles and who created them.
   */
  @Get()
  @Permission(perm('team_management', 'READ'))
  findAll() {
    return this.usersService.findAll();
  }

  /**
   * GET /users/summary or GET /users/listing
   * Accessible by ANY authenticated user (no role restriction).
   * Returns a lightweight summary of all users (name, avatar, email, role, etc.).
   */
  @Get('summary')
  findSummary(@Request() req: { user?: JwtPayload }) {
    return this.usersService.findSummary(req?.user?.sub);
  }

  @Get('listing')
  findListing(@Request() req: { user?: JwtPayload }) {
    return this.usersService.findSummary(req?.user?.sub);
  }

  /**
   * GET /users/activity-trend?days=30&tzOffset=360
   * Daily activity counts per member, for the graphs on Members & Roles.
   */
  @Get('activity-trend')
  @Permission(perm('team_management', 'READ'))
  getActivityTrend(@Query() query: MemberPerformanceQueryDto) {
    return this.performanceService.getActivityTrend(query);
  }

  /**
   * GET /users/team-activity?days=30&tzOffset=360
   * Open to ANY signed-in user: who is active and the kind of work they last
   * did. No emails or record names, and nothing from sensitive areas.
   */
  @Get('team-activity')
  getTeamActivity(@Query() query: MemberPerformanceQueryDto) {
    return this.performanceService.getTeamActivity(query);
  }

  /**
   * GET /users/:id/performance?days=30&tzOffset=360
   * Member profile + performance analytics (leads, tasks, check-ins).
   * Members can always view their own; viewing others requires
   * team_management.read or user_activity.read (or Super Admin).
   */
  @Get(':id/performance')
  getPerformance(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: MemberPerformanceQueryDto,
    @Request() req: { user: JwtPayload },
  ) {
    this.performanceService.assertCanView(req.user, id);
    return this.performanceService.getPerformance(id, query);
  }

  /**
   * PATCH /users/:id/role
   * Update a user's role. Super Admin only.
   */
  @Patch(':id/role')
  @UseGuards(SuperAdminGuard)
  updateRole(
    @Param('id') id: string,
    @Body() dto: UpdateUserRoleDto,
    @Request() req: { user: JwtPayload },
  ) {
    return this.usersService.updateUserRole(id, dto.roleId, req.user.sub);
  }
}


