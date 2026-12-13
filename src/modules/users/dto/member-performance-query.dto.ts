import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const PERFORMANCE_RANGES = [7, 30, 90, 180, 365] as const;

export class MemberPerformanceQueryDto {
  /** Look-back window in days (default 30). */
  @IsOptional()
  @Type(() => Number)
  @IsIn(PERFORMANCE_RANGES as unknown as number[])
  days: number = 30;

  /**
   * Viewer's UTC offset in minutes (e.g. +360 for Asia/Dhaka) so daily
   * buckets and check-in days line up with the viewer's calendar.
   */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(-840)
  @Max(840)
  tzOffset: number = 0;
}
