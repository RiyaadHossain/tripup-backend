import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { Permission } from 'src/common/decorators/permission.decorator';
import { perm } from 'src/common/constants/permissions.constant';
import type { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

import { TasksService } from '../services/tasks.service';
import { CreateSeparateTasksDto, CreateTaskDto } from '../dto/create-task.dto';
import { UpdateTaskDto } from '../dto/update-task.dto';
import { QueryTasksDto } from '../dto/query-tasks.dto';
import { UpdateTaskStatusDto } from '../dto/update-task-status.dto';
import { CreateTaskCommentDto } from '../dto/create-task-comment.dto';
import { QueryTaskCommentsDto } from '../dto/query-task-comments.dto';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/tasks')
export class AdminTasksController {
  constructor(private readonly service: TasksService) {}

  @Post()
  @Permission(perm('tasks', 'CREATE'))
  async create(@Body() dto: CreateTaskDto, @CurrentUser() user: JwtPayload) {
    return this.service.create(dto, user.sub, user);
  }

  /** One identical task per assignee. All are created, or none. */
  @Post('separate')
  @Permission(perm('tasks', 'CREATE'))
  async createSeparate(
    @Body() dto: CreateSeparateTasksDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.createSeparate(dto, user.sub, user);
  }

  @Get()
  @Permission(perm('tasks', 'READ'))
  async findAll(
    @Query() query: QueryTasksDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.findAll(query, user);
  }

  /**
   * Returns tasks formatted as select options: [{ label, value }]
   * Ready-to-use for frontend dropdowns — no transformation needed.
   */
  @Get('listing')
  @Permission(perm('tasks', 'READ'))
  async findListing() {
    return this.service.findListing();
  }

  @Get(':id')
  @Permission(perm('tasks', 'READ'))
  async findOne(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return this.service.findOne(id, user);
  }

  /**
   * POST /admin/tasks/:taskId/comments
   * Any authenticated user authorized to view the task can post a comment.
   */
  @Post(':taskId/comments')
  @HttpCode(HttpStatus.CREATED)
  async createComment(
    @Param('taskId') taskId: string,
    @Body() dto: CreateTaskCommentDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.createComment(taskId, dto, userId);
  }

  /**
   * GET /admin/tasks/:taskId/comments
   * Any authenticated user authorized to view the task can list comments.
   */
  @Get(':taskId/comments')
  async findComments(
    @Param('taskId') taskId: string,
    @Query() query: QueryTaskCommentsDto,
  ) {
    return this.service.findComments(taskId, query);
  }

  /**
   * The creator, or anyone with tasks.update (manage all tasks), can edit.
   * Assignees may send a status-only change. Checked per task in the service.
   */
  @Patch(':id')
  @Permission(perm('tasks', 'READ'))
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.update(id, dto, user.sub, user);
  }

  /**
   * Dedicated status-change endpoint.
   * Produces a targeted activity log entry including statusFrom and statusTo.
   */
  /** The creator, its assignees, or anyone with tasks.update. */
  @Patch(':id/status')
  @Permission(perm('tasks', 'READ'))
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateTaskStatusDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.updateStatus(id, dto, user.sub, user);
  }

  /** The creator, or anyone with tasks.delete. */
  @Delete(':id')
  @Permission(perm('tasks', 'READ'))
  async remove(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    return this.service.remove(id, user.sub, user);
  }
}
