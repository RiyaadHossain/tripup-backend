import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import {
  imageTransformationFor,
  type UploadKind,
  uploadFolderFor,
} from '../../constants/upload-folders.constant';
import { buildUploadFilename } from '../../utils/file-name.util';
import {
  createUploadFormData,
  UploadedLocalFile,
} from '../../utils/file-form.util';

type CloudinaryUploadResult = {
  secure_url?: string;
  public_id?: string;
  resource_type?: string;
  type?: string;
  format?: string;
  original_filename?: string;
};

@Injectable()
export class CloudinaryService {
  constructor() {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
  }

  /**
   * Signs a direct browser-to-Cloudinary upload into the folder for `kind`.
   * The secret stays on the server; the browser only gets a one-off
   * signature that is valid for this folder and timestamp.
   */
  signUpload(kind: UploadKind, image = false) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret)
      throw new InternalServerErrorException(
        'Cloudinary is not configured properly',
      );

    const folder = uploadFolderFor(kind);
    const timestamp = Math.floor(Date.now() / 1000);
    // Images get an incoming transformation so the stored file is already
    // resized and compressed; other files (PDFs, documents) are kept as-is.
    const transformation = image ? imageTransformationFor(kind) : undefined;
    const signature = cloudinary.utils.api_sign_request(
      { folder, timestamp, ...(transformation && { transformation }) },
      apiSecret,
    );

    return { cloudName, apiKey, folder, timestamp, signature, transformation };
  }

  async uploadFile(file: UploadedLocalFile, folder: string) {
    console.log({ folder });
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret)
      throw new InternalServerErrorException(
        'Cloudinary is not configured properly',
      );

    const { uploadFilename } = buildUploadFilename(file.filename);
    const { filePath } = await createUploadFormData(
      file,
      uploadFilename,
      apiKey,
      apiSecret,
    );

    const response = await cloudinary.uploader.upload(filePath, {
      folder,
      public_id: uploadFilename,
      resource_type: 'auto',
    });

    console.log(response);
    const result = response as CloudinaryUploadResult;

    if (!result.secure_url) {
      throw new InternalServerErrorException(
        'Cloudinary did not return a public URL',
      );
    }

    return {
      originalFilename: file.filename,
      filename: uploadFilename,
      url: result.secure_url,
      publicId: result.public_id,
      resourceType: result.resource_type,
      deliveryType: result.type,
      format: result.format,
    };
  }
}
