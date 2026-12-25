import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Icon keys the admin knows how to draw. */
export const PLATFORM_ICONS = [
  'website',
  'facebook',
  'linkedin',
  'instagram',
  'x',
  'reddit',
  'quora',
  'youtube',
  'tiktok',
  'pinterest',
  'medium',
  'threads',
  'substack',
  'bluesky',
  'google-business',
  'blog',
  'newsletter',
  'other',
] as const;

export class OverviewQueryDto {
  /** Minutes to add to UTC for the viewer's local time (e.g. 360 for Dhaka). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-840)
  @Max(840)
  tzOffset?: number;
}

export class CreatePlatformDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name!: string;

  @IsOptional()
  @IsIn(PLATFORM_ICONS)
  icon?: string;

  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'color must be like #1877f2' })
  color?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  dailyTarget?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

export class UpdatePlatformDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsIn(PLATFORM_ICONS)
  icon?: string;

  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'color must be like #1877f2' })
  color?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  dailyTarget?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

export class CreateEntryDto {
  /** The day the content went live, YYYY-MM-DD. */
  @IsDateString({ strict: true })
  date!: string;

  @IsUUID()
  platformId!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  links?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsUUID()
  milestoneId?: string | null;

  /** Log on someone else's behalf (Content Manager only). */
  @IsOptional()
  @IsUUID()
  userId?: string;
}

/** One platform's share of a log. */
export class EntryItemDto {
  @IsUUID()
  platformId!: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  links?: string[];
}

/** A log covering several platforms, each with its own count and links. */
export class CreateEntriesDto {
  /** The day the content went live, YYYY-MM-DD. */
  @IsDateString({ strict: true })
  date!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique((item: EntryItemDto) => item?.platformId, {
    message: 'Each platform can only be listed once',
  })
  @ValidateNested({ each: true })
  @Type(() => EntryItemDto)
  items!: EntryItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @IsOptional()
  @IsUUID()
  milestoneId?: string | null;

  /** Log on someone else's behalf (Content Manager only). */
  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class UpdateEntryDto {
  @IsOptional()
  @IsDateString({ strict: true })
  date?: string;

  @IsOptional()
  @IsUUID()
  platformId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  quantity?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  links?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @IsOptional()
  @IsUUID()
  milestoneId?: string | null;
}

export class MilestoneTargetDto {
  @IsUUID()
  platformId!: string;

  @IsInt()
  @Min(0)
  @Max(100000)
  target!: number;
}

export class SetMilestoneTargetsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MilestoneTargetDto)
  targets!: MilestoneTargetDto[];
}
