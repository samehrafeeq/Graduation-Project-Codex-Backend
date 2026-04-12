import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Service } from './entities/service.entity';
import { ServiceExtra } from './entities/service-extra.entity';
import { CreateServiceDto, UpdateServiceDto, ReviewServiceDto } from './dto/service.dto';
import { ServiceStatus } from '../common/enums/service-status.enum';

@Injectable()
export class ServicesService {
  constructor(
    @InjectRepository(Service)
    private servicesRepository: Repository<Service>,
    @InjectRepository(ServiceExtra)
    private extrasRepository: Repository<ServiceExtra>,
  ) {}

  // ===== عام =====
  async findPublic(categoryId?: number): Promise<Service[]> {
    const qb = this.servicesRepository
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.category', 'category')
      .leftJoinAndSelect('s.seller', 'seller')
      .where('s.status = :status', { status: ServiceStatus.ACTIVE })
      .andWhere('s.isActive = :isActive', { isActive: true });

    if (categoryId) {
      qb.andWhere('s.categoryId = :categoryId', { categoryId });
    }

    qb.orderBy('s.createdAt', 'DESC');
    const services = await qb.getMany();

    // حذف كلمة المرور من بيانات البائع
    services.forEach((s) => {
      if (s.seller) {
        delete (s.seller as any).password;
      }
    });

    return services;
  }

  async findOnePublic(id: number): Promise<any> {
    const service = await this.servicesRepository.findOne({
      where: { id, status: ServiceStatus.ACTIVE, isActive: true },
      relations: ['category', 'seller'],
    });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');

    const extras = await this.extrasRepository.find({ where: { serviceId: id } });
    if (service.seller) delete (service.seller as any).password;

    return { ...service, extras };
  }

  async trackEvent(
    serviceId: number,
    event: 'impression' | 'detail_view' | 'chat_start' | 'order_start',
  ): Promise<{ success: true }> {
    const columnMap = {
      impression: 'funnelImpressions',
      detail_view: 'funnelDetailViews',
      chat_start: 'funnelChatStarts',
      order_start: 'funnelOrderStarts',
    } as const;

    const column = columnMap[event];
    await this.servicesRepository.increment({ id: serviceId }, column, 1);
    return { success: true };
  }

  // خدمات بائع معين (عامة - فقط الخدمات النشطة)
  async findPublicBySeller(sellerId: number): Promise<Service[]> {
    const services = await this.servicesRepository.find({
      where: { sellerId, status: ServiceStatus.ACTIVE, isActive: true },
      relations: ['category'],
      order: { createdAt: 'DESC' },
    });
    return services;
  }

  // ===== البائع =====
  async findBySeller(sellerId: number): Promise<Service[]> {
    return this.servicesRepository.find({
      where: { sellerId },
      relations: ['category'],
      order: { createdAt: 'DESC' },
    });
  }

  async findOneForSeller(id: number, sellerId: number): Promise<any> {
    const service = await this.servicesRepository.findOne({
      where: { id, sellerId },
      relations: ['category'],
    });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');

    const extras = await this.extrasRepository.find({ where: { serviceId: id } });
    return { ...service, extras };
  }

  async create(sellerId: number, dto: CreateServiceDto, imagePath?: string): Promise<Service> {
    const service = this.servicesRepository.create({
      sellerId,
      categoryId: dto.categoryId,
      title: dto.title,
      description: dto.description,
      image: imagePath || null,
      price: dto.price,
      deliveryDays: dto.deliveryDays || 3,
      discountPrice: dto.discountPrice || null,
      discountEndsAt: dto.discountEndsAt ? new Date(dto.discountEndsAt) : null,
      status: ServiceStatus.PENDING_REVIEW,
    } as Partial<Service>);

    const savedService = await this.servicesRepository.save(service) as Service;

    // إضافة الإضافات
    if (dto.extras && dto.extras.length > 0) {
      const extras = dto.extras.map((e) =>
        this.extrasRepository.create({
          serviceId: savedService.id,
          name: e.name,
          price: e.price,
          extraDeliveryDays: e.extraDeliveryDays || 1,
        }),
      );
      await this.extrasRepository.save(extras);
    }

    return savedService;
  }

  async update(
    id: number,
    sellerId: number,
    dto: UpdateServiceDto,
    imagePath?: string,
  ): Promise<Service> {
    const service = await this.servicesRepository.findOne({
      where: { id, sellerId },
    });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');

    // التعديل يعيد الخدمة لمراجعة الإدارة
    Object.assign(service, {
      ...(dto.categoryId && { categoryId: dto.categoryId }),
      ...(dto.title && { title: dto.title }),
      ...(dto.description && { description: dto.description }),
      ...(imagePath && { image: imagePath }),
      ...(dto.price && { price: dto.price }),
      ...(dto.deliveryDays && { deliveryDays: dto.deliveryDays }),
      ...(dto.discountPrice !== undefined && { discountPrice: dto.discountPrice || null }),
      ...(dto.discountEndsAt !== undefined && {
        discountEndsAt: dto.discountEndsAt ? new Date(dto.discountEndsAt) : null,
      }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      status: ServiceStatus.PENDING_REVIEW,
      rejectionReason: null,
    });

    const saved = await this.servicesRepository.save(service);

    // تحديث الإضافات
    if (dto.extras !== undefined) {
      await this.extrasRepository.delete({ serviceId: id });
      if (dto.extras.length > 0) {
        const extras = dto.extras.map((e) =>
          this.extrasRepository.create({
            serviceId: id,
            name: e.name,
            price: e.price,
            extraDeliveryDays: e.extraDeliveryDays || 1,
          }),
        );
        await this.extrasRepository.save(extras);
      }
    }

    return saved;
  }

  async delete(id: number, sellerId: number): Promise<void> {
    const service = await this.servicesRepository.findOne({
      where: { id, sellerId },
    });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');
    if (service.totalOrders > 0) {
      throw new BadRequestException('لا يمكن حذف خدمة لديها طلبات. يمكنك إيقافها بدلاً من حذفها.');
    }
    await this.extrasRepository.delete({ serviceId: id });
    await this.servicesRepository.remove(service);
  }

  // ===== البائع — إحصائيات =====
  async getSellerStats(sellerId: number) {
    const services = await this.servicesRepository.find({ where: { sellerId } });
    const total = services.length;
    const active = services.filter((s) => s.status === ServiceStatus.ACTIVE && s.isActive).length;
    const pending = services.filter((s) => s.status === ServiceStatus.PENDING_REVIEW).length;
    const rejected = services.filter((s) => s.status === ServiceStatus.REJECTED).length;
    const totalOrders = services.reduce((sum, s) => sum + s.totalOrders, 0);
    const totalReviews = services.reduce((sum, s) => sum + s.totalReviews, 0);
    const avgRating =
      totalReviews > 0
        ? services.reduce((sum, s) => sum + s.averageRating * s.totalReviews, 0) / totalReviews
        : 0;

    return { total, active, pending, rejected, totalOrders, totalReviews, avgRating: +avgRating.toFixed(1) };
  }

  // ===== أدمن =====
  async findAllAdmin(status?: string): Promise<Service[]> {
    const where: any = {};
    if (status) where.status = status;
    const services = await this.servicesRepository.find({
      where,
      relations: ['category', 'seller'],
      order: { createdAt: 'DESC' },
    });
    services.forEach((s) => {
      if (s.seller) delete (s.seller as any).password;
    });
    return services;
  }

  async findPendingAdmin(): Promise<Service[]> {
    const services = await this.servicesRepository.find({
      where: { status: ServiceStatus.PENDING_REVIEW },
      relations: ['category', 'seller'],
      order: { createdAt: 'ASC' },
    });
    services.forEach((s) => {
      if (s.seller) delete (s.seller as any).password;
    });
    return services;
  }

  async reviewService(id: number, dto: ReviewServiceDto): Promise<Service> {
    const service = await this.servicesRepository.findOne({ where: { id } });
    if (!service) throw new NotFoundException('الخدمة غير موجودة');

    if (dto.action === 'approve') {
      service.status = ServiceStatus.ACTIVE;
      service.rejectionReason = null;
    } else if (dto.action === 'reject') {
      if (!dto.rejectionReason) {
        throw new BadRequestException('يجب تحديد سبب الرفض');
      }
      service.status = ServiceStatus.REJECTED;
      service.rejectionReason = dto.rejectionReason;
    }

    return this.servicesRepository.save(service);
  }

  // تحديث إحصائيات الخدمة (تستدعى من OrdersService و ReviewsService)
  async updateServiceStats(serviceId: number, rating?: number) {
    const service = await this.servicesRepository.findOne({ where: { id: serviceId } });
    if (!service) return;

    if (rating !== undefined) {
      const newTotal = service.totalReviews + 1;
      const newAvg = ((service.averageRating * service.totalReviews) + rating) / newTotal;
      service.totalReviews = newTotal;
      service.averageRating = +newAvg.toFixed(1);
    }

    await this.servicesRepository.save(service);
  }

  async incrementOrders(serviceId: number) {
    await this.servicesRepository.increment({ id: serviceId }, 'totalOrders', 1);
  }
}
