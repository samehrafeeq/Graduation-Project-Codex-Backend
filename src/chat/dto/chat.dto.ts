import { IsNumber, IsOptional, IsString, MinLength } from 'class-validator';

export class StartConversationDto {
  @IsNumber()
  sellerId: number;

  @IsNumber()
  @IsOptional()
  serviceId?: number;

  @IsString()
  @MinLength(1)
  message: string;
}

export class SendMessageDto {
  @IsNumber()
  conversationId: number;

  @IsString()
  @MinLength(1)
  content: string;
}
