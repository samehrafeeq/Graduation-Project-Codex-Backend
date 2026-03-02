import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  Request,
  ParseIntPipe,
} from '@nestjs/common';
import { ChatService } from './chat.service';
import { StartConversationDto } from './dto/chat.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('chat')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  /**
   * بدء محادثة جديدة (المشتري يبدأ مع البائع)
   */
  @Post('start')
  @UseGuards(RolesGuard)
  @Roles(Role.BUYER)
  async startConversation(@Request() req: any, @Body() dto: StartConversationDto) {
    const conv = await this.chatService.startConversation(
      req.user.id,
      dto.sellerId,
      dto.serviceId,
    );

    // إرسال الرسالة الأولى
    await this.chatService.sendMessage(conv.id, req.user.id, dto.message);

    return conv;
  }

  /**
   * جلب محادثاتي
   */
  @Get('conversations')
  getConversations(@Request() req: any) {
    return this.chatService.getConversations(req.user.id);
  }

  /**
   * جلب رسائل محادثة
   */
  @Get('conversations/:id/messages')
  getMessages(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: any,
  ) {
    return this.chatService.getMessages(id, req.user.id);
  }

  /**
   * تحديد المحادثة كمقروءة
   */
  @Post('conversations/:id/read')
  markAsRead(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: any,
  ) {
    return this.chatService.markAsRead(id, req.user.id);
  }

  /**
   * عدد غير المقروء
   */
  @Get('unread-count')
  getUnreadCount(@Request() req: any) {
    return this.chatService.getUnreadCount(req.user.id);
  }

  /**
   * أدمن: كل المحادثات
   */
  @Get('admin/all')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getAllAdmin() {
    return this.chatService.getAllConversationsAdmin();
  }

  /**
   * أدمن: رسائل محادثة
   */
  @Get('admin/:id/messages')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getMessagesAdmin(@Param('id', ParseIntPipe) id: number) {
    return this.chatService.getMessagesAdmin(id);
  }
}
