import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import {
  UPLOAD_KINDS,
  type UploadKind,
} from '../constants/upload-folders.constant';

export class UploadSignatureDto {
  @IsIn(UPLOAD_KINDS, {
    message: `kind must be one of: ${UPLOAD_KINDS.join(', ')}`,
  })
  kind: UploadKind;

  /** True when the file is an image, so it is resized and compressed on arrival. */
  @IsOptional()
  @IsBoolean()
  image?: boolean;
}
