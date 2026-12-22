import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { v4 as uuidv4 } from 'uuid';
import config from '../config/configurations';
import {
  type AllowedUploadFolder,
  type AllowedUploadMimeType,
  MIME_TO_EXTENSION,
} from '../common/constants/upload.constants';
import { ExternalServiceException, ErrorCode } from '../common/exceptions';
import { withRetry } from '../common/utils/retry.util';

export interface PresignedUploadParams {
  fileName: string;
  contentType: AllowedUploadMimeType;
  fileSize: number;
  folder: AllowedUploadFolder;
}

export interface PresignedUploadResult {
  uploadUrl: string;
  publicUrl: string;
  key: string;
  expiresIn: number;
}

const PRESIGNED_URL_EXPIRES_IN_SECONDS = 300;

@Injectable()
export class AwsService {
  private s3Client: S3Client;

  constructor(
    @Inject(config.KEY)
    private readonly configService: ConfigType<typeof config>,
  ) {
    this.s3Client = new S3Client({
      region: this.configService.aws.region,
      credentials: {
        accessKeyId: this.configService.aws.accessKeyId || '',
        secretAccessKey: this.configService.aws.secretAccessKey || '',
      },
      // Avoid forcing automatic CRC32 checksum headers into browser presigned PUT URLs
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async getPresignedUploadUrl(params: PresignedUploadParams): Promise<PresignedUploadResult> {
    try {
      const bucket = this.configService.aws.s3Bucket;
      if (!bucket) {
        throw new Error('AWS_S3_BUCKET is not configured.');
      }

      const region = this.configService.aws.region;
      if (!region) {
        throw new Error('AWS_REGION is not configured.');
      }

      const extension = MIME_TO_EXTENSION[params.contentType];
      const lastDotIndex = params.fileName.lastIndexOf('.');
      const baseName =
        lastDotIndex !== -1 ? params.fileName.substring(0, lastDotIndex) : params.fileName;
      const cleanName = baseName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100) || 'file';

      const nameWithoutExt =
        params.folder === 'contracts' ? `${Date.now()}-${cleanName}` : uuidv4();

      const isProduction = process.env.NODE_ENV === 'production';
      const actualFolder = isProduction ? params.folder : `test/${params.folder}`;
      const key = `${actualFolder}/${nameWithoutExt}.${extension}`;

      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: params.contentType,
        ContentLength: params.fileSize,
      });

      const uploadUrl = await getSignedUrl(
        this.s3Client as unknown as Parameters<typeof getSignedUrl>[0],
        command as unknown as Parameters<typeof getSignedUrl>[1],
        {
          expiresIn: PRESIGNED_URL_EXPIRES_IN_SECONDS,
        },
      );

      return {
        uploadUrl,
        publicUrl: `https://${bucket}.s3.${region}.amazonaws.com/${key}`,
        key,
        expiresIn: PRESIGNED_URL_EXPIRES_IN_SECONDS,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ExternalServiceException(
        'AWS S3',
        `Failed to generate presigned S3 upload URL: ${message}`,
        ErrorCode.AWS_S3_ERROR,
        error instanceof Error ? error : undefined,
      );
    }
  }

  isBucketUrl(url: string): boolean {
    const bucket = this.configService.aws.s3Bucket;
    const region = this.configService.aws.region;
    if (!bucket || !region) {
      return false;
    }

    try {
      const parsed = new URL(url);
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname === `${bucket}.s3.${region}.amazonaws.com` &&
        parsed.pathname.length > 1
      );
    } catch {
      return false;
    }
  }

  async uploadFile(
    file: Express.Multer.File | { buffer: Buffer; originalname: string; mimetype: string },
    folder: string = 'receipts',
    customFilename?: string,
  ): Promise<string> {
    try {
      const bucket = this.configService.aws.s3Bucket;
      if (!bucket) {
        throw new Error('AWS_S3_BUCKET is not configured.');
      }

      const fileExtension = file.originalname.split('.').pop();
      const nameWithoutExt = customFilename || uuidv4();

      const isProduction = process.env.NODE_ENV === 'production';
      const actualFolder = isProduction ? folder : `test/${folder}`;
      const fileName = `${actualFolder}/${nameWithoutExt}.${fileExtension}`;

      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: fileName,
        Body: file.buffer,
        ContentType: file.mimetype,
      });

      await withRetry(() => this.s3Client.send(command), {
        taskName: 'AWS S3 Upload',
        maxAttempts: 3,
        backoffMs: 200,
        jitter: false,
      });

      // Return the public URL of the uploaded file
      const region = this.configService.aws.region;
      return `https://${bucket}.s3.${region}.amazonaws.com/${fileName}`;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ExternalServiceException(
        'AWS S3',
        `Failed to upload file to S3: ${message}`,
        ErrorCode.AWS_S3_ERROR,
        error instanceof Error ? error : undefined,
      );
    }
  }
}
