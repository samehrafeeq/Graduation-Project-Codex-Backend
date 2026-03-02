import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Conversation } from './entities/conversation.entity';
import { Message } from './entities/message.entity';
import { MessageType } from '../common/enums/message-type.enum';

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(Conversation)
    private conversationsRepo: Repository<Conversation>,
    @InjectRepository(Message)
    private messagesRepo: Repository<Message>,
  ) {}

  /**
   * بدء محادثة جديدة أو إرجاع المحادثة الموجودة
   */
  async startConversation(
    buyerId: number,
    sellerId: number,
    serviceId?: number,
  ): Promise<Conversation> {
    if (buyerId === sellerId) {
      throw new BadRequestException('لا يمكنك محادثة نفسك');
    }

    // البحث عن محادثة موجودة بين نفس المشتري والبائع لنفس الخدمة
    const existing = await this.conversationsRepo.findOne({
      where: serviceId
        ? { buyerId, sellerId, serviceId }
        : { buyerId, sellerId },
    });

    if (existing) return existing;

    const conv = this.conversationsRepo.create({
      buyerId,
      sellerId,
      serviceId: serviceId || null,
    } as Partial<Conversation>);

    return this.conversationsRepo.save(conv) as Promise<Conversation>;
  }

  /**
   * إنشاء محادثة مرتبطة بطلب جديد
   */
  async createOrderConversation(
    buyerId: number,
    sellerId: number,
    serviceId: number,
    orderId: number,
    serviceTitle: string,
  ): Promise<Conversation> {
    // بحث عن محادثة موجودة لنفس الأطراف والخدمة
    let conv = await this.conversationsRepo.findOne({
      where: { buyerId, sellerId, serviceId },
    });

    if (!conv) {
      conv = this.conversationsRepo.create({
        buyerId,
        sellerId,
        serviceId,
        orderId,
      } as Partial<Conversation>);
      conv = await this.conversationsRepo.save(conv) as Conversation;
    } else if (!conv.orderId) {
      conv.orderId = orderId;
      conv = await this.conversationsRepo.save(conv) as Conversation;
    }

    // رسالة نظام
    await this.addSystemMessage(
      conv.id,
      `🛒 تم إنشاء طلب جديد (#${orderId}) للخدمة: ${serviceTitle}`,
      MessageType.ORDER_CREATED,
    );

    return conv;
  }

  /**
   * إرسال رسالة
   */
  async sendMessage(
    conversationId: number,
    senderId: number,
    content: string,
    type: MessageType = MessageType.TEXT,
  ): Promise<Message | null> {
    const conv = await this.conversationsRepo.findOne({
      where: { id: conversationId },
    });
    if (!conv) throw new NotFoundException('المحادثة غير موجودة');

    // التحقق من المشاركة
    if (conv.buyerId !== senderId && conv.sellerId !== senderId) {
      throw new ForbiddenException('غير مصرح لك');
    }

    const msg = this.messagesRepo.create({
      conversationId,
      senderId,
      content,
      type,
    });
    const saved = await this.messagesRepo.save(msg) as Message;

    // تحديث آخر رسالة وعدد غير المقروء
    conv.lastMessage = content.substring(0, 100);
    conv.lastMessageAt = new Date();

    if (senderId === conv.buyerId) {
      conv.sellerUnread += 1;
    } else {
      conv.buyerUnread += 1;
    }

    await this.conversationsRepo.save(conv);

    // إعادة تحميل الرسالة مع المرسل
    return this.messagesRepo.findOne({
      where: { id: saved.id },
      relations: ['sender'],
    });
  }

  /**
   * رسالة نظام
   */
  async addSystemMessage(
    conversationId: number,
    content: string,
    type: MessageType = MessageType.SYSTEM,
  ): Promise<Message | null> {
    const conv = await this.conversationsRepo.findOne({
      where: { id: conversationId },
    });
    if (!conv) return null;

    const msg = this.messagesRepo.create({
      conversationId,
      senderId: conv.buyerId, // النظام يستخدم المشتري كمرسل وهمي
      content,
      type,
    });
    const saved = await this.messagesRepo.save(msg) as Message;

    conv.lastMessage = content.substring(0, 100);
    conv.lastMessageAt = new Date();
    conv.buyerUnread += 1;
    conv.sellerUnread += 1;
    await this.conversationsRepo.save(conv);

    return saved;
  }

  /**
   * جلب محادثات المستخدم
   */
  async getConversations(userId: number): Promise<Conversation[]> {
    const convs = await this.conversationsRepo.find({
      where: [{ buyerId: userId }, { sellerId: userId }],
      order: { lastMessageAt: 'DESC' },
    });

    // حذف كلمات المرور
    convs.forEach((c) => {
      if (c.buyer) delete (c.buyer as any).password;
      if (c.seller) delete (c.seller as any).password;
    });

    return convs;
  }

  /**
   * جلب رسائل محادثة
   */
  async getMessages(
    conversationId: number,
    userId: number,
  ): Promise<Message[]> {
    const conv = await this.conversationsRepo.findOne({
      where: { id: conversationId },
    });
    if (!conv) throw new NotFoundException('المحادثة غير موجودة');

    if (conv.buyerId !== userId && conv.sellerId !== userId) {
      throw new ForbiddenException('غير مصرح لك');
    }

    const messages = await this.messagesRepo.find({
      where: { conversationId },
      relations: ['sender'],
      order: { createdAt: 'ASC' },
    });

    // حذف كلمات المرور
    messages.forEach((m) => {
      if (m.sender) delete (m.sender as any).password;
    });

    return messages;
  }

  /**
   * تصفير عدد الرسائل غير المقروءة
   */
  async markAsRead(conversationId: number, userId: number): Promise<void> {
    const conv = await this.conversationsRepo.findOne({
      where: { id: conversationId },
    });
    if (!conv) return;

    if (userId === conv.buyerId) {
      conv.buyerUnread = 0;
    } else if (userId === conv.sellerId) {
      conv.sellerUnread = 0;
    }

    // تحديث حالة القراءة للرسائل
    await this.messagesRepo.update(
      { conversationId, isRead: false, senderId: userId === conv.buyerId ? conv.sellerId : conv.buyerId },
      { isRead: true },
    );

    await this.conversationsRepo.save(conv);
  }

  /**
   * إجمالي الرسائل غير المقروءة للمستخدم
   */
  async getUnreadCount(userId: number): Promise<number> {
    const convs = await this.conversationsRepo.find({
      where: [{ buyerId: userId }, { sellerId: userId }],
    });

    return convs.reduce((total, conv) => {
      if (conv.buyerId === userId) return total + conv.buyerUnread;
      if (conv.sellerId === userId) return total + conv.sellerUnread;
      return total;
    }, 0);
  }

  /**
   * أدمن: جلب كل المحادثات
   */
  async getAllConversationsAdmin(): Promise<Conversation[]> {
    const convs = await this.conversationsRepo.find({
      relations: ['messages'],
      order: { lastMessageAt: 'DESC' },
    });
    convs.forEach((c) => {
      if (c.buyer) delete (c.buyer as any).password;
      if (c.seller) delete (c.seller as any).password;
    });
    return convs;
  }

  /**
   * أدمن: جلب رسائل محادثة
   */
  async getMessagesAdmin(conversationId: number): Promise<Message[]> {
    const messages = await this.messagesRepo.find({
      where: { conversationId },
      relations: ['sender'],
      order: { createdAt: 'ASC' },
    });
    messages.forEach((m) => {
      if (m.sender) delete (m.sender as any).password;
    });
    return messages;
  }
}
