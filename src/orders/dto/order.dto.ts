import { IsNumber, IsOptional, IsString, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class OrderExtraDto {
  @IsString()
  name: string;

  @IsNumber()
  price: number;

  @IsNumber()
  extraDeliveryDays: number;
}

export class CreateOrderDto {
  @IsNumber()
  serviceId: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderExtraDto)
  @IsOptional()
  selectedExtras?: OrderExtraDto[];

  @IsString()
  @IsOptional()
  buyerNotes?: string;
}

export class UpdateOrderStatusDto {
  @IsString()
  status: 'in_progress' | 'delivered' | 'completed' | 'cancelled';

  @IsString()
  @IsOptional()
  cancelReason?: string;
}
