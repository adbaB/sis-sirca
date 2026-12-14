import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class StructureClinicalDictationDto {
  @IsString()
  @IsNotEmpty({ message: 'La transcripción de voz es obligatoria.' })
  @MaxLength(8000, { message: 'La transcripción excede el límite permitido (8000 caracteres).' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  readonly transcript: string;

  @IsOptional()
  @IsIn(['FULL', 'FIELD'])
  readonly mode?: 'FULL' | 'FIELD' = 'FULL';
}
