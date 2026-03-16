import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { SupportIssueType } from '../../common/enums/support-issue-type.enum';
import { SupportTicketStatus } from '../../common/enums/support-ticket-status.enum';

export class CreateSupportTicketDto {
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  title: string;

  @IsBoolean()
  @IsOptional()
  isIssue?: boolean;

  @IsEnum(SupportIssueType)
  @IsOptional()
  issueType?: SupportIssueType;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;
}

export class UpdateSupportTicketStatusDto {
  @IsEnum(SupportTicketStatus)
  status: SupportTicketStatus;

  @IsString()
  @IsOptional()
  @MaxLength(2000)
  adminResponse?: string;
}

export class CreateSupportTicketReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  message: string;
}
