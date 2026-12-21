import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateDepartmentDto {
  @IsString()
  @MaxLength(255)
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  /** One emoji; null removes it. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(
    /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3])[\p{Extended_Pictographic}\p{Emoji_Component}]+$/u,
    { message: 'icon must be an emoji' },
  )
  icon?: string | null;
}
