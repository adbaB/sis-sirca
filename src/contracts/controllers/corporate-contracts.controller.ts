import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { RequirePermissions } from '../../auth/decorators';
import { BulkBeneficiaryParseResponse } from '../interfaces/corporate-bulk-import.interface';
import { CorporateBeneficiaryImportService } from '../services/corporate-beneficiary-import.service';

const MAX_BULK_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_BULK_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
]);

@Controller('contracts')
export class CorporateContractsController {
  constructor(private readonly corporateImportService: CorporateBeneficiaryImportService) {}

  /**
   * Descarga la plantilla Excel (.xlsx) para carga masiva de beneficiarios corporativos.
   */
  @Get('corporate/beneficiaries/template')
  @RequirePermissions('create:contracts', 'update:contracts')
  async downloadBulkTemplate(@Res() res: Response): Promise<void> {
    const buffer = await this.corporateImportService.generateBulkTemplateBuffer();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="plantilla-beneficiarios-corporativos.xlsx"',
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  /**
   * Parsea y valida un archivo .xlsx o .csv con nómina de beneficiarios corporativos.
   */
  @Post('corporate/beneficiaries/parse-bulk')
  @RequirePermissions('create:contracts', 'update:contracts')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_BULK_FILE_SIZE },
      fileFilter: (_req, file, cb) => {
        const lowerName = file.originalname.toLowerCase();
        const isAllowedExt = lowerName.endsWith('.xlsx') || lowerName.endsWith('.csv');
        const isAllowedMime = ALLOWED_BULK_MIME_TYPES.has(file.mimetype);
        if (!isAllowedExt && !isAllowedMime) {
          return cb(
            new BadRequestException(
              `Formato no soportado (${file.mimetype}). Solo se permiten archivos .xlsx y .csv.`,
            ),
            false,
          );
        }
        cb(null, true);
      },
    }),
  )
  async parseBulkBeneficiaries(
    @UploadedFile() file: Express.Multer.File,
  ): Promise<BulkBeneficiaryParseResponse> {
    if (!file) {
      throw new BadRequestException('Debe adjuntar un archivo .xlsx o .csv válido.');
    }
    return this.corporateImportService.parseAndValidateBulkFile(file);
  }
}
