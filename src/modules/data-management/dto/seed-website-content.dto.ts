import { ArrayUnique, IsArray, IsIn, IsOptional } from 'class-validator';
import { WEBSITE_DATASETS, WebsiteDataset } from '../website-content.types';

export class SeedWebsiteContentDto {
  /** Datasets to seed; all of them when omitted. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(WEBSITE_DATASETS, { each: true })
  datasets?: WebsiteDataset[];
}
