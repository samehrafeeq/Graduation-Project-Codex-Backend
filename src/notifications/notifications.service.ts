import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification } from './entities/notification.entity';
import { NotificationType } from '../common/enums/notification-type.enum';
import { ChatGateway } from '../chat/chat.gateway';

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private notificationsRepo: Repository<Notification>,
    private chatGateway: ChatGateway,
  ) {}

  /**
   * إنشاء إشعار وإرساله فوراً عبر WebSocket
   */
  async create(
    userId: number,
    type: NotificationType,
    title: string,
    body?: string,
    data?: any,
  ): Promise<Notification> {
    const notif = this.notificationsRepo.create({
      userId,
      type,
      title,
      body,
      data,
    });
    const saved = await this.notificationsRepo.save(notif) as Notification;

    // إرسال فوري عبر WebSocket
    this.chatGateway.sendNotificationToUser(userId, {
      id: saved.id,
      type: saved.type,
      title: saved.title,
      body: saved.body,
      data: saved.data,
      isRead: false,
      createdAt: saved.createdAt,
    });

    return saved;
  }

  /**
   * جلب إشعارات المستخدم
   */
  async getByUser(userId: number): Promise<Notification[]> {
    return this.notificationsRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  /**
   * عدد غير المقروء
   */
  async getUnreadCount(userId: number): Promise<number> {
    return this.notificationsRepo.count({
      where: { userId, isRead: false },
    });
  }

  /**
   * تحديد كمقروء
   */
  async markAsRead(id: number, userId: number): Promise<void> {
    await this.notificationsRepo.update(
      { id, userId },
      { isRead: true },
    );
  }

  /**
   * تحديد الكل كمقروء
   */
  async markAllAsRead(userId: number): Promise<void> {
    await this.notificationsRepo.update(
      { userId, isRead: false },
      { isRead: true },
    );
  }
}
