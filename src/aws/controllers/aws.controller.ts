import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequirePermissions } from '../../auth/decorators';
import { AwsService, type PresignedUploadResult } from '../aws.service';
import { CreatePresignedUrlDto } from '../dto/create-presigned-url.dto';
import { MAX_UPLOAD_FILE_SIZE } from '../../common/constants/upload.constants';

@Controller('files')
export class FilesController {
  constructor(private readonly awsService: AwsService) {}

  @Post('presigned-url')
  @RequirePermissions(
    'create:contracts',
    'update:contracts',
    'create:advisor-payments',
    'create:payments',
  )
  async createPresignedUrl(@Body() dto: CreatePresignedUrlDto): Promise<PresignedUploadResult> {
    return this.awsService.getPresignedUploadUrl(dto);
  }

  @Post('upload-receipt')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE },
    }),
  )
  async uploadReceipt(@UploadedFile() file: Express.Multer.File): Promise<{ url: string }> {
    if (!file) {
      throw new BadRequestException('No se ha subido ningún archivo.');
    }
    const url = await this.awsService.uploadFile(file);
    return { url };
  }
}
