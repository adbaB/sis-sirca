import { IsIn, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';
import {
  ALLOWED_UPLOAD_FOLDERS,
  ALLOWED_UPLOAD_MIME_TYPES,
  type AllowedUploadFolder,
  type AllowedUploadMimeType,
  MAX_UPLOAD_FILE_SIZE,
} from '../../common/constants/upload.constants';

export class CreatePresignedUrlDto {
  @IsString({ message: 'El nombre del archivo debe ser una cadena de texto.' })
  @IsNotEmpty({ message: 'El nombre del archivo es obligatorio.' })
  @MaxLength(255, { message: 'El nombre del archivo no puede superar los 255 caracteres.' })
  fileName!: string;

  @IsIn(ALLOWED_UPLOAD_MIME_TYPES, {
    message: 'Tipo de archivo no soportado. Formatos permitidos: JPG, PNG, WEBP, PDF.',
  })
  contentType!: AllowedUploadMimeType;

  @IsInt({ message: 'El tamaño del archivo debe ser un número entero en bytes.' })
  @Min(1, { message: 'El archivo no puede estar vacío.' })
  @Max(MAX_UPLOAD_FILE_SIZE, {
    message: 'El tamaño del archivo no puede superar los 15 MB.',
  })
  fileSize!: number;

  @IsIn(ALLOWED_UPLOAD_FOLDERS, {
    message: 'La carpeta de destino no es válida.',
  })
  folder!: AllowedUploadFolder;
}
