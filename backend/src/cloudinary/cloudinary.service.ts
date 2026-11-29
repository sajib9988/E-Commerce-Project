
import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import {
  v2 as cloudinary,
  type UploadApiResponse,
} from 'cloudinary';

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(private readonly configService: ConfigService) {
    cloudinary.config({
      cloud_name: this.configService.getOrThrow<string>(
        'CLOUDINARY_CLOUD_NAME',
      ),
      api_key: this.configService.getOrThrow<string>(
        'CLOUDINARY_API_KEY',
      ),
      api_secret: this.configService.getOrThrow<string>(
        'CLOUDINARY_API_SECRET',
      ),
      secure: true,
    });
  }

  // Upload any media file
  async upload(
    file: Express.Multer.File,
    folder = 'ecommerce/media',
  ): Promise<UploadApiResponse> {
    if (!file?.buffer) {
      throw new InternalServerErrorException(
        'Media file is missing',
      );
    }

    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'auto',
        },
        (error, result) => {
          if (error || !result) {
            this.logger.error(
              `Cloudinary upload failed: ${
                error?.message ?? 'Unknown Cloudinary error'
              }`,
            );

            return reject(
              new InternalServerErrorException(
                'Media upload to Cloudinary failed',
              ),
            );
          }

          resolve(result);
        },
      );

      stream.end(file.buffer);
    });
  }

  // Delete media file
  async destroy(
    publicId: string,
    type: 'IMAGE' | 'VIDEO',
  ): Promise<void> {
    if (!publicId) return;

    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: type === 'VIDEO' ? 'video' : 'image',
      invalidate: true,
    });

    if (
      result.result !== 'ok' &&
      result.result !== 'not found'
    ) {
      throw new InternalServerErrorException(
        'Could not delete media from Cloudinary',
      );
    }
  }

  // Upload image only
  async uploadImage(
    file: Express.Multer.File,
    folder = 'ecommerce/products',
  ): Promise<{
    secure_url: string;
    public_id: string;
  }> {
    if (!file?.buffer) {
      throw new InternalServerErrorException(
        'Image file is missing',
      );
    }

    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
        },
        (error, result) => {
          if (error || !result) {
            this.logger.error(
              `Cloudinary image upload failed: ${
                error?.message ?? 'Unknown Cloudinary error'
              }`,
            );

            return reject(
              new InternalServerErrorException(
                'Image upload to Cloudinary failed',
              ),
            );
          }

          resolve({
            secure_url: result.secure_url,
            public_id: result.public_id,
          });
        },
      );

      stream.end(file.buffer);
    });
  }

  // Delete image
  async deleteImage(publicId: string) {
    if (!publicId) return;

    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
    });

    if (!['ok', 'not found'].includes(result.result)) {
      throw new InternalServerErrorException(
        'Could not delete image from Cloudinary',
      );
    }

    return result;
  }
}
