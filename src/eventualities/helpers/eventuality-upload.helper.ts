import { BadRequestException } from '@nestjs/common';

export const ALLOWED_DOCUMENT_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export const documentFileFilter = (
  _req: unknown,
  file: Express.Multer.File,
  callback: (error: Error | null, acceptFile: boolean) => void,
) => {
  if ((ALLOWED_DOCUMENT_MIMES as readonly string[]).includes(file.mimetype.toLowerCase())) {
    callback(null, true);
  } else {
    callback(
      new BadRequestException(
        'Formato de archivo no soportado. Se permiten únicamente archivos PDF o imágenes (JPG, PNG, WebP).',
      ),
      false,
    );
  }
};
