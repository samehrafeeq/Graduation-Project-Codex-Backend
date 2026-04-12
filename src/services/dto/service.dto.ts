import {
  IsString,
  IsNumber,
  IsOptional,
  IsArray,
  ValidateNested,
  IsDateString,
  IsBoolean,
  Min,
  IsIn,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';

export class CreateServiceExtraDto {
  @IsString()
  name: string;

  @IsNumber()
  @Min(0)
  price: number;

  @IsNumber()
  @Min(1)
  @IsOptional()
  extraDeliveryDays?: number;
}

export class CreateServiceDto {
  @Transform(({ value }) => Number(value))
  @IsNumber()
  categoryId: number;

  @IsString()
  title: string;

  @IsString()
  description: string;

  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(1)
  price: number;

  @Transform(({ value }) => value != null ? Number(value) : undefined)
  @IsNumber()
  @Min(1)
  @IsOptional()
  deliveryDays?: number;

  @Transform(({ value }) => value != null && value !== '' ? Number(value) : undefined)
  @IsNumber()
  @Min(0)
  @IsOptional()
  discountPrice?: number;

  @IsDateString()
  @IsOptional()
  discountEndsAt?: string;

  @Transform(({ value }) => (typeof value === 'string' ? JSON.parse(value) : value))
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateServiceExtraDto)
  @IsOptional()
  extras?: CreateServiceExtraDto[];
}

export class UpdateServiceDto {
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @IsOptional()
  categoryId?: number;

  @IsString()
  @IsOptional()
  title?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(1)
  @IsOptional()
  price?: number;

  @Transform(({ value }) => value != null ? Number(value) : undefined)
  @IsNumber()
  @Min(1)
  @IsOptional()
  deliveryDays?: number;

  @Transform(({ value }) => value != null && value !== '' ? Number(value) : undefined)
  @IsNumber()
  @Min(0)
  @IsOptional()
  discountPrice?: number;

  @IsDateString()
  @IsOptional()
  discountEndsAt?: string;

  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @Transform(({ value }) => (typeof value === 'string' ? JSON.parse(value) : value))
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateServiceExtraDto)
  @IsOptional()
  extras?: CreateServiceExtraDto[];
}

export class ReviewServiceDto {
  @IsString()
  action: 'approve' | 'reject';

  @IsString()
  @IsOptional()
  rejectionReason?: string;
}

export class TrackServiceEventDto {
  @IsString()
  @IsIn(['impression', 'detail_view', 'chat_start', 'order_start'])
  event: 'impression' | 'detail_view' | 'chat_start' | 'order_start';
}
