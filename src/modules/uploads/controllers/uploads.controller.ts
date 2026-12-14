import {
  Body,
  Controller,
  HttpCode,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/modules/auth/guards/jwt-auth.guard';
import { CloudinaryService } from '../services/storage/couldinary.storage';
import { UploadSignatureDto } from '../dto/upload-signature.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { UploadsService } from '../services/uploads.service';
import { imageFileFilter } from '../utils/file-filter.util';

@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly uploadsService: UploadsService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  /** Signature for a direct browser upload into the folder for `kind`. */
  @Post('signature')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  sign(@Body() dto: UploadSignatureDto) {
    return {
      success: true,
      message: 'Upload signature created',
      data: this.cloudinaryService.signUpload(dto.kind, dto.image),
    };
  }

  @Post('image')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads',
        filename: (_req: any, file: any, cb: any) => {
          cb(null, file.originalname);
        },
      }),
      limits: {
        fileSize: 5 * 1024 * 1024,
      },

      fileFilter: imageFileFilter,
    }),
  )
  async uploadImage(
    @UploadedFile()
    file: Express.Multer.File,
  ) {
    return this.uploadsService.uploadImage(file);
  }

  @Post('file')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads',
        filename: (_req: any, file: any, cb: any) => {
          cb(null, file.originalname);
        },
      }),
      limits: {
        fileSize: 20 * 1024 * 1024,
      },
    }),
  )
  async uploadFile(
    @UploadedFile()
    file: Express.Multer.File,
  ) {
    return this.uploadsService.uploadFile(file);
  }
}
