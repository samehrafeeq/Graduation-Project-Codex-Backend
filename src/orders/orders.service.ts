import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Order } from './entities/order.entity';
import { CreateOrderDto, UpdateOrderStatusDto } from './dto/order.dto';
import { OrderStatus } from '../common/enums/order-status.enum';
import { ServicesService } from '../services/services.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';
import { ServiceStatus } from '../common/enums/service-status.enum';
import { ChatService } from '../chat/chat.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../common/enums/notification-type.enum';

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order)
    private ordersRepository: Repository<Order>,
    private servicesService: ServicesService,
    private settingsService: SettingsService,
    private walletService: WalletService,
    private chatService: ChatService,
    private notificationsService: NotificationsService,
  ) {}

  async createOrder(buyerId: number, dto: CreateOrderDto): Promise<Order> {
    const service = await this.servicesService.findOnePublic(dto.serviceId);
    if (!service) throw new NotFoundException('الخدمة غير موجودة');
    if (service.sellerId === buyerId) {
      throw new BadRequestException('لا يمكنك طلب خدمتك الخاصة');
    }

    // حساب السعر (خصم أو عادي)
    let basePrice = +service.price;
    if (service.discountPrice && service.discountEndsAt && new Date(service.discountEndsAt) > new Date()) {
      basePrice = +service.discountPrice;
    }

    // حساب الإضافات
    let extrasAmount = 0;
    let totalDeliveryDays = service.deliveryDays;
    const selectedExtras = dto.selectedExtras || [];
    for (const extra of selectedExtras) {
      extrasAmount += +extra.price;
      totalDeliveryDays += extra.extraDeliveryDays || 0;
    }

    const totalAmount = basePrice + extrasAmount;

    // التحقق من رصيد المشتري وتعليقه
    const buyerWallet = await this.walletService.getOrCreateWallet(buyerId);
    if (+buyerWallet.availableBalance < totalAmount) {
      throw new BadRequestException(
        `رصيدك غير كافٍ لإتمام الطلب. الرصيد المتاح: ${buyerWallet.availableBalance} ج.م، المبلغ المطلوب: ${totalAmount} ج.م`,
      );
    }

    // نسبة العمولة
    const settings = await this.settingsService.getSettings();
    const commissionRate = settings.commissionRate;
    const commissionAmount = +(totalAmount * commissionRate / 100).toFixed(2);
    const sellerEarning = +(totalAmount - commissionAmount).toFixed(2);

    const order = this.ordersRepository.create({
      buyerId,
      sellerId: service.sellerId,
      serviceId: service.id,
      amount: basePrice,
      extrasAmount,
      totalAmount,
      commissionRate,
      commissionAmount,
      sellerEarning,
      selectedExtras: selectedExtras.length > 0 ? selectedExtras : null,
      deliveryDays: totalDeliveryDays,
      status: OrderStatus.PENDING,
      buyerNotes: dto.buyerNotes || null,
    } as Partial<Order>);

    const saved = await this.ordersRepository.save(order) as Order;

    // تعليق رصيد المشتري
    await this.walletService.holdBalance(buyerId, totalAmount, saved.id);

    // تحديث عدد طلبات الخدمة
    await this.servicesService.incrementOrders(service.id);

    // إنشاء محادثة مرتبطة بالطلب
    try {
      await this.chatService.createOrderConversation(
        buyerId,
        service.sellerId,
        service.id,
        saved.id,
        service.title,
      );
    } catch {}

    // إرسال إشعار للبائع
    try {
      await this.notificationsService.create(
        service.sellerId,
        NotificationType.NEW_ORDER,
        'طلب جديد! 🎉',
        `لديك طلب جديد (#${saved.id}) على خدمة "${service.title}" بقيمة ${totalAmount} ج.م`,
        { orderId: saved.id, serviceId: service.id },
      );
    } catch {}

    return saved;
  }

  async findByBuyer(buyerId: number): Promise<Order[]> {
    return this.ordersRepository.find({
      where: { buyerId },
      relations: ['service', 'seller'],
      order: { createdAt: 'DESC' },
    });
  }

  async findBySeller(sellerId: number): Promise<Order[]> {
    return this.ordersRepository.find({
      where: { sellerId },
      relations: ['service', 'buyer'],
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: number, userId: number): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id },
      relations: ['service', 'buyer', 'seller'],
    });
    if (!order) throw new NotFoundException('الطلب غير موجود');
    if (order.buyerId !== userId && order.sellerId !== userId) {
      throw new ForbiddenException('غير مصرح لك');
    }
    // حذف كلمات المرور
    if (order.buyer) delete (order.buyer as any).password;
    if (order.seller) delete (order.seller as any).password;
    return order;
  }

  async updateStatus(id: number, userId: number, dto: UpdateOrderStatusDto): Promise<Order> {
    const order = await this.ordersRepository.findOne({ where: { id } });
    if (!order) throw new NotFoundException('الطلب غير موجود');

    const { status } = dto;

    // التحقق من الصلاحيات والتحولات المسموحة
    if (status === 'in_progress') {
      if (order.sellerId !== userId) throw new ForbiddenException('فقط البائع يمكنه بدء التنفيذ');
      if (order.status !== OrderStatus.PENDING) throw new BadRequestException('لا يمكن بدء التنفيذ');
      order.status = OrderStatus.IN_PROGRESS;
    } else if (status === 'delivered') {
      if (order.sellerId !== userId) throw new ForbiddenException('فقط البائع يمكنه تسليم الطلب');
      if (order.status !== OrderStatus.IN_PROGRESS) throw new BadRequestException('لا يمكن التسليم');
      order.status = OrderStatus.DELIVERED;
    } else if (status === 'completed') {
      if (order.buyerId !== userId) throw new ForbiddenException('فقط المشتري يمكنه إتمام الطلب');
      if (order.status !== OrderStatus.DELIVERED) throw new BadRequestException('لا يمكن الإتمام');
      order.status = OrderStatus.COMPLETED;
      order.completedAt = new Date();

      // تحرير الرصيد المعلق من محفظة المشتري (خصم نهائي)
      await this.walletService.releaseHold(
        order.buyerId,
        +order.totalAmount,
        order.id,
      );

      // إضافة الأرباح لمحفظة البائع (معلقة 14 يوم)
      const settings = await this.settingsService.getSettings();
      await this.walletService.addEarning(
        order.sellerId,
        order.sellerEarning,
        order.id,
        settings.withdrawalHoldDays,
      );
    } else if (status === 'cancelled') {
      if (order.buyerId !== userId && order.sellerId !== userId) {
        throw new ForbiddenException('غير مصرح لك');
      }
      if (order.status === OrderStatus.COMPLETED) {
        throw new BadRequestException('لا يمكن إلغاء طلب مكتمل');
      }
      order.status = OrderStatus.CANCELLED;
      order.cancelReason = dto.cancelReason || null;

      // استرداد الرصيد المعلق للمشتري
      try {
        await this.walletService.refundHold(
          order.buyerId,
          +order.totalAmount,
          order.id,
        );
      } catch {}
    }

    return this.ordersRepository.save(order).then(async (updatedOrder) => {
      // إرسال إشعار تغيير الحالة
      const statusLabels: Record<string, string> = {
        in_progress: 'بدء التنفيذ',
        delivered: 'تم التسليم',
        completed: 'مكتمل',
        cancelled: 'ملغي',
      };
      const targetUserId = status === 'cancelled'
        ? (userId === order.buyerId ? order.sellerId : order.buyerId)
        : (status === 'completed' ? order.sellerId : order.buyerId);

      try {
        await this.notificationsService.create(
          targetUserId,
          NotificationType.ORDER_STATUS,
          `تحديث الطلب #${order.id}`,
          `تم تغيير حالة الطلب إلى: ${statusLabels[status] || status}`,
          { orderId: order.id, status },
        );
      } catch {}

      return updatedOrder;
    });
  }

  // أدمن
  async findAllAdmin(): Promise<Order[]> {
    const orders = await this.ordersRepository.find({
      relations: ['service', 'buyer', 'seller'],
      order: { createdAt: 'DESC' },
    });
    orders.forEach((o) => {
      if (o.buyer) delete (o.buyer as any).password;
      if (o.seller) delete (o.seller as any).password;
    });
    return orders;
  }

  async getAdminOrderStats() {
    const total = await this.ordersRepository.count();
    const completed = await this.ordersRepository.count({ where: { status: OrderStatus.COMPLETED } });
    const pending = await this.ordersRepository.count({ where: { status: OrderStatus.PENDING } });
    const inProgress = await this.ordersRepository.count({ where: { status: OrderStatus.IN_PROGRESS } });
    const totalRevenue = await this.ordersRepository
      .createQueryBuilder('o')
      .select('SUM(o.commissionAmount)', 'total')
      .where('o.status = :status', { status: OrderStatus.COMPLETED })
      .getRawOne();

    return {
      total,
      completed,
      pending,
      inProgress,
      totalRevenue: +(totalRevenue?.total || 0),
    };
  }
}
