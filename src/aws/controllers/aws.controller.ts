import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AwsService } from '../aws.service';
import { RequirePermissions } from '../../auth/decorators';
import { MAX_UPLOAD_FILE_SIZE } from '../../common/constants/upload.constants';

const ALLOWED_RECEIPT_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export function receiptFileFilter(
  _req: unknown,
  file: Express.Multer.File,
  cb: (error: Error | null, acceptFile: boolean) => void,
): void {
  if (
    !ALLOWED_RECEIPT_MIME_TYPES.includes(
      file.mimetype as (typeof ALLOWED_RECEIPT_MIME_TYPES)[number],
    )
  ) {
    cb(
      new BadRequestException(
        `Tipo de archivo no soportado: ${file.mimetype}. Formatos permitidos: PDF, JPG, PNG, WEBP.`,
      ),
      false,
    );
    return;
  }
  cb(null, true);
}

@Controller('files')
export class FilesController {
  constructor(private readonly awsService: AwsService) {}

  @Post('upload-receipt')
  @RequirePermissions(
    'create:advisor-payments',
    'create:payments',
    'create:contracts',
    'update:contracts',
    'update:eventualities',
  )
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE },
      fileFilter: receiptFileFilter,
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
