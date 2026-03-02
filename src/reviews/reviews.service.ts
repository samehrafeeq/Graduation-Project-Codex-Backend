import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Review } from './entities/review.entity';
import { Order } from '../orders/entities/order.entity';
import { CreateReviewDto } from './dto/review.dto';
import { OrderStatus } from '../common/enums/order-status.enum';
import { ServicesService } from '../services/services.service';

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(Review)
    private reviewsRepository: Repository<Review>,
    @InjectRepository(Order)
    private ordersRepository: Repository<Order>,
    private servicesService: ServicesService,
  ) {}

  async create(buyerId: number, dto: CreateReviewDto): Promise<Review> {
    const order = await this.ordersRepository.findOne({
      where: { id: dto.orderId },
    });
    if (!order) throw new NotFoundException('الطلب غير موجود');
    if (order.buyerId !== buyerId) throw new ForbiddenException('غير مصرح لك');
    if (order.status !== OrderStatus.COMPLETED) {
      throw new BadRequestException('لا يمكن تقييم طلب غير مكتمل');
    }
    if (order.isReviewed) {
      throw new BadRequestException('تم تقييم هذا الطلب مسبقاً');
    }

    const review = this.reviewsRepository.create({
      buyerId,
      serviceId: order.serviceId,
      orderId: order.id,
      rating: dto.rating,
      comment: dto.comment || null,
    } as Partial<Review>);

    const saved = await this.reviewsRepository.save(review) as Review;

    // تحديث حالة الطلب
    order.isReviewed = true;
    await this.ordersRepository.save(order);

    // تحديث تقييم الخدمة
    await this.servicesService.updateServiceStats(order.serviceId, dto.rating);

    return saved;
  }

  async findByService(serviceId: number): Promise<Review[]> {
    const reviews = await this.reviewsRepository.find({
      where: { serviceId },
      relations: ['buyer'],
      order: { createdAt: 'DESC' },
    });
    reviews.forEach((r) => {
      if (r.buyer) {
        delete (r.buyer as any).password;
        delete (r.buyer as any).email;
        delete (r.buyer as any).phone;
      }
    });
    return reviews;
  }

  async getServiceRatingSummary(serviceId: number) {
    const result = await this.reviewsRepository
      .createQueryBuilder('r')
      .select('AVG(r.rating)', 'average')
      .addSelect('COUNT(*)', 'total')
      .where('r.serviceId = :serviceId', { serviceId })
      .getRawOne();

    // توزيع التقييمات
    const distribution = await this.reviewsRepository
      .createQueryBuilder('r')
      .select('r.rating', 'rating')
      .addSelect('COUNT(*)', 'count')
      .where('r.serviceId = :serviceId', { serviceId })
      .groupBy('r.rating')
      .getRawMany();

    return {
      average: +(result?.average || 0).toFixed(1),
      total: +(result?.total || 0),
      distribution: distribution.reduce(
        (acc, d) => ({ ...acc, [d.rating]: +d.count }),
        { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      ),
    };
  }
}
