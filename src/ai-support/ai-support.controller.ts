import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { AiSupportService } from './ai-support.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { AiSupportChatDto } from './dto/ai-support-chat.dto';

@Controller('ai-support')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.BUYER, Role.SELLER)
export class AiSupportController {
  constructor(private readonly aiSupportService: AiSupportService) {}

  @Post('chat')
  async chat(@CurrentUser() user: User, @Body() dto: AiSupportChatDto): Promise<any> {
    return this.aiSupportService.chat(user, dto.message, dto.history || []);
  }
}
