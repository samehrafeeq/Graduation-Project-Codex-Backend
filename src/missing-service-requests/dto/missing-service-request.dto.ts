import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { MissingServiceRequestFoundStatus } from '../../common/enums/missing-service-request-found-status.enum';

export class CreateMissingServiceRequestDto {
  @IsString()
  @MaxLength(180)
  title: string;

  @IsString()
  @MaxLength(3000)
  description: string;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  averageBudget: number;
}

export class AddMissingServiceRequestCommentDto {
  @IsString()
  @MaxLength(1500)
  comment: string;
}

export class UpdateMissingServiceRequestFoundStatusDto {
  @IsEnum(MissingServiceRequestFoundStatus)
  foundStatus: MissingServiceRequestFoundStatus;
}

export class GetMissingServiceRequestsQueryDto {
  @IsOptional()
  @IsEnum(MissingServiceRequestFoundStatus)
  foundStatus?: MissingServiceRequestFoundStatus;
}
