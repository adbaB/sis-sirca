import { IsIn, IsUrl } from 'class-validator';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  type AllowedUploadMimeType,
} from '../../../common/constants/upload.constants';

export class AnalyzeReceiptUrlDto {
  @IsUrl(
    { protocols: ['https'], require_protocol: true },
    { message: 'La URL del comprobante debe ser una URL HTTPS válida.' },
  )
  url!: string;

  @IsIn(ALLOWED_UPLOAD_MIME_TYPES, {
    message: 'Tipo de archivo no soportado. Formatos permitidos: JPG, PNG, WEBP, PDF.',
  })
  mimeType!: AllowedUploadMimeType;
}
