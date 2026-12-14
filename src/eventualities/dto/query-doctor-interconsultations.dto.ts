import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';

export type DoctorInterconsultationFilter =
  'OPEN' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'ALL';

export class QueryDoctorInterconsultationsDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @IsIn(['OPEN', 'PENDING', 'IN_PROGRESS', 'COMPLETED', 'ALL'], {
    message: 'El filtro de estado debe ser OPEN, PENDING, IN_PROGRESS, COMPLETED o ALL.',
  })
  readonly status?: DoctorInterconsultationFilter = 'OPEN';
}
