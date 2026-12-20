import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class QueryActivitiesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit: number = 20;

  /** Filter by module name (e.g. "leads", "case_studies") */
  @IsOptional()
  @IsString()
  module?: string;

  /** Only this kind of action, e.g. "CHECK_IN". */
  @IsOptional()
  @IsIn([
    'LOGIN',
    'CHECK_IN',
    'ACCOUNT_CREATED',
    'CREATE',
    'UPDATE',
    'DELETE',
    'ASSIGN',
  ])
  action?: string;

  /** Activities at or after this moment (ISO date-time). */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** Activities before this moment (ISO date-time). */
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class CheckInDto {
  /** Minutes the user's clock is ahead of UTC (Dhaka = 360), so "today" is their day. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-840)
  @Max(840)
  tzOffset: number = 0;
}
