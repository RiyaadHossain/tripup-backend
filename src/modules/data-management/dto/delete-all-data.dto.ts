import { IsString } from 'class-validator';

export class DeleteAllDataDto {
  /** Must equal DELETE_ALL_CONFIRMATION ("DELETE ALL DATA"). */
  @IsString()
  confirmation!: string;
}
