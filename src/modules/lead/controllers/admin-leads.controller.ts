import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { PermissionGuard } from 'src/common/guards/permission.guard';
import { Permission } from 'src/common/decorators/permission.decorator';
import { perm } from 'src/common/constants/permissions.constant';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';

import { LeadsService } from '../services/leads.service';
import { CreateLeadDto } from '../dto/create-lead.dto';
import { UpdateLeadDto } from '../dto/update-lead.dto';
import { QueryLeadsDto } from '../dto/query-leads.dto';
import { BulkDeleteLeadsDto } from '../dto/bulk-delete-leads.dto';
import { UploadLeadsDto } from '../dto/upload-leads.dto';
import { CreateLeadActivityDto } from '../dto/create-lead-activity.dto';
import { AssignLeadDto } from '../dto/assign-lead.dto';
import type { JwtPayload } from 'src/modules/auth/interfaces/jwt-payload.interface';

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('admin/leads')
export class AdminLeadsController {
  constructor(private readonly service: LeadsService) {}

  @Post()
  @Permission(perm('leads', 'CREATE'))
  async create(
    @Body() dto: CreateLeadDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.create(dto, userId);
  }

  @Post('upload-csv')
  @Permission(perm('leads', 'CREATE'))
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async uploadCSV(
    @UploadedFile() file: Express.Multer.File,
    @Body() commonFields: UploadLeadsDto,
    @CurrentUser('sub') userId: string,
  ) {
    return this.service.uploadCSV(file, commonFields, userId);
  }

  @Get()
  @Permission(perm('leads', 'READ'))
  async findAll(@Query() query: QueryLeadsDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  @Permission(perm('leads', 'READ'))
  async findOne(@Param('id') id: string) {
    return this.service.findOne(id);
  }

  /** leads.update edits any lead; a lead's creator (with leads.create) edits their own. */
  @Patch(':id')
  @Permission(perm('leads', 'READ'))
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.update(id, dto, user.sub, user);
  }

  @Patch(':id/assign')
  @Permission(perm('leads', 'READ'))
  async assign(
    @Param('id') id: string,
    @Body() dto: AssignLeadDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.assign(id, dto, user.sub, user);
  }

  @Post(':id/activities')
  @Permission(perm('leads', 'READ'))
  async addActivity(
    @Param('id') id: string,
    @Body() dto: CreateLeadActivityDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.addActivity(id, dto, user.sub, user);
  }

  @Get(':id/activities')
  @Permission(perm('leads', 'READ'))
  async getActivities(
    @Param('id') id: string,
    @Query('order') order?: 'asc' | 'desc',
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.service.getActivities(id, { order, page, limit });
  }

  /** leads.delete deletes any lead; a lead's creator (with leads.create) deletes their own. */
  @Delete(':id')
  @Permission(perm('leads', 'READ'))
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.remove(id, user.sub, user);
  }

  @Delete()
  @Permission(perm('leads', 'READ'))
  async removeMany(
    @Body() dto: BulkDeleteLeadsDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.service.removeMany(dto.ids, user.sub, user);
  }
}
