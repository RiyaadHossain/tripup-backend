import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { TaskPriority, TaskStatus } from 'generated/src/prisma/client';

export class QueryTasksDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit = 10;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsUUID()
  milestoneId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  /**
   * Tasks assigned to any of these users (comma-separated or repeated).
   * Used for team views: "Assigned to my team" and the Team filter.
   */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    (Array.isArray(value) ? value : String(value).split(','))
      .map((v) => String(v).trim())
      .filter(Boolean),
  )
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  assigneeIds?: string[];

  /** Tasks created by this user. */
  @IsOptional()
  @IsUUID()
  addedById?: string;

  /** A parent task id, or "none" for top-level tasks only. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'none' ? null : value,
  )
  @IsUUID()
  parentId?: string | null;
}
