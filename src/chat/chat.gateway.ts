import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ChatService } from './chat.service';
import { MessageType } from '../common/enums/message-type.enum';
import { UsersService } from '../users/users.service';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
  namespace: '/',
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private logger = new Logger('ChatGateway');
  // userId -> socketId[]
  private userSockets = new Map<number, string[]>();

  constructor(
    private jwtService: JwtService,
    private chatService: ChatService,
    private usersService: UsersService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.replace('Bearer ', '');

      if (!token) {
        client.disconnect();
        return;
      }

      const payload = this.jwtService.verify(token);
      const userId = payload.sub;
      (client as any).userId = userId;

      // إضافة السوكت للمستخدم
      const existing = this.userSockets.get(userId) || [];
      existing.push(client.id);
      this.userSockets.set(userId, existing);

      // الانضمام لغرفة المستخدم
      client.join(`user_${userId}`);

      // تحديث حالة الاتصال في قاعدة البيانات
      await this.usersService.updateOnlineStatus(userId, true);

      // بث حالة الاتصال لكل المستخدمين
      this.server.emit('user_online', { userId, isOnline: true });

      this.logger.log(`✅ User ${userId} connected (socket: ${client.id})`);
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    const userId = (client as any).userId;
    if (userId) {
      const sockets = this.userSockets.get(userId) || [];
      const filtered = sockets.filter((s) => s !== client.id);
      if (filtered.length) {
        this.userSockets.set(userId, filtered);
      } else {
        this.userSockets.delete(userId);
        // المستخدم غير متصل تماماً - تحديث حالة الاتصال
        this.usersService.updateOnlineStatus(userId, false);
        // بث حالة عدم الاتصال لكل المستخدمين
        this.server.emit('user_online', { userId, isOnline: false, lastSeen: new Date() });
      }
      this.logger.log(`❌ User ${userId} disconnected`);
    }
  }

  /**
   * إرسال رسالة
   */
  @SubscribeMessage('send_message')
  async handleSendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: number; content: string },
  ) {
    const userId = (client as any).userId;
    if (!userId) return;

    try {
      const message = await this.chatService.sendMessage(
        data.conversationId,
        userId,
        data.content,
        MessageType.TEXT,
      );

      if (message) {
        // إرسال لكل المشاركين في المحادثة
        this.server.to(`conversation_${data.conversationId}`).emit('new_message', {
          ...message,
          sender: message.sender
            ? { id: message.sender.id, name: message.sender.name, avatar: message.sender.avatar }
            : null,
        });
      }

      return { success: true, message };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * الانضمام لغرفة محادثة
   */
  @SubscribeMessage('join_conversation')
  async handleJoinConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: number },
  ) {
    const userId = (client as any).userId;
    if (!userId) return;

    client.join(`conversation_${data.conversationId}`);

    // تحديد كمقروء
    await this.chatService.markAsRead(data.conversationId, userId);

    return { success: true };
  }

  /**
   * مغادرة غرفة محادثة
   */
  @SubscribeMessage('leave_conversation')
  handleLeaveConversation(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: number },
  ) {
    client.leave(`conversation_${data.conversationId}`);
    return { success: true };
  }

  /**
   * الكتابة...
   */
  @SubscribeMessage('typing')
  handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { conversationId: number },
  ) {
    const userId = (client as any).userId;
    client.to(`conversation_${data.conversationId}`).emit('user_typing', {
      conversationId: data.conversationId,
      userId,
    });
  }

  /**
   * إرسال إشعار لمستخدم معين
   */
  sendNotificationToUser(userId: number, notification: any) {
    this.server.to(`user_${userId}`).emit('notification', notification);
  }

  /**
   * إرسال رسالة لمستخدم معين (e.g. رسالة نظام في محادثة)
   */
  sendToUser(userId: number, event: string, data: any) {
    this.server.to(`user_${userId}`).emit(event, data);
  }

  /**
   * هل المستخدم متصل؟
   */
  isUserOnline(userId: number): boolean {
    return this.userSockets.has(userId);
  }
}
