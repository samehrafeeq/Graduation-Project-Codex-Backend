import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { WalletTopupRequestStatus } from '../../common/enums/wallet-topup-request-status.enum';
import { WithdrawalRequestStatus } from '../../common/enums/withdrawal-request-status.enum';

export class RequestWithdrawalDto {
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount: number;

  @IsString()
  @MaxLength(30)
  @IsOptional()
  phoneNumber: string;
}

export class CreatePaymentMethodDto {
  @IsString()
  @MaxLength(120)
  name: string;

  @IsString()
  @MaxLength(80)
  type: string;

  @IsString()
  @MaxLength(80)
  accountNumber: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class UpdatePaymentMethodDto {
  @IsString()
  @MaxLength(120)
  @IsOptional()
  name?: string;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  type?: string;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  accountNumber?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}

export class CreateWalletTopupRequestDto {
  @Type(() => Number)
  @IsNumber()
  paymentMethodId: number;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount: number;
}

export class CreatePaymobTopupSessionDto {
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount: number;
}

export class ReviewWalletTopupRequestDto {
  @IsEnum(WalletTopupRequestStatus)
  status: WalletTopupRequestStatus;

  @IsString()
  @IsOptional()
  reviewNote?: string;
}

export class TopupRequestsQueryDto {
  @IsEnum(WalletTopupRequestStatus)
  @IsOptional()
  status?: WalletTopupRequestStatus;
}

export class WithdrawalRequestsQueryDto {
  @IsEnum(WithdrawalRequestStatus)
  @IsOptional()
  status?: WithdrawalRequestStatus;
}

export class ReviewWithdrawalRequestDto {
  @IsEnum(WithdrawalRequestStatus)
  status: WithdrawalRequestStatus;

  @IsString()
  @IsOptional()
  reviewNote?: string;
}
