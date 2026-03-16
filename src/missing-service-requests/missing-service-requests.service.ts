import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../common/enums/role.enum';
import { MissingServiceRequest } from './entities/missing-service-request.entity';
import { MissingServiceRequestComment } from './entities/missing-service-request-comment.entity';
import {
  AddMissingServiceRequestCommentDto,
  CreateMissingServiceRequestDto,
  GetMissingServiceRequestsQueryDto,
  UpdateMissingServiceRequestFoundStatusDto,
} from './dto/missing-service-request.dto';
import { MissingServiceRequestFoundStatus } from '../common/enums/missing-service-request-found-status.enum';

@Injectable()
export class MissingServiceRequestsService {
  constructor(
    @InjectRepository(MissingServiceRequest)
    private readonly missingServiceRequestsRepo: Repository<MissingServiceRequest>,
    @InjectRepository(MissingServiceRequestComment)
    private readonly missingServiceRequestCommentsRepo: Repository<MissingServiceRequestComment>,
  ) {}

  async create(userId: number, dto: CreateMissingServiceRequestDto) {
    const request = this.missingServiceRequestsRepo.create({
      requesterId: userId,
      title: dto.title.trim(),
      description: dto.description.trim(),
      averageBudget: String(dto.averageBudget),
    });

    return this.missingServiceRequestsRepo.save(request);
  }

  async getAllForUsers(query: GetMissingServiceRequestsQueryDto = {}) {
    const where = query.foundStatus ? { foundStatus: query.foundStatus } : {};

    const requests = await this.missingServiceRequestsRepo.find({
      where,
      relations: { requester: true },
      order: { createdAt: 'DESC' },
    });

    return Promise.all(requests.map((request) => this.attachComments(request)));
  }

  async getMyRequests(requesterId: number) {
    const requests = await this.missingServiceRequestsRepo.find({
      where: { requesterId },
      relations: { requester: true },
      order: { createdAt: 'DESC' },
    });

    return Promise.all(requests.map((request) => this.attachComments(request)));
  }

  async getById(requestId: number) {
    const request = await this.missingServiceRequestsRepo.findOne({
      where: { id: requestId },
      relations: { requester: true },
    });

    if (!request) {
      throw new NotFoundException('طلب الخدمة غير الموجودة غير موجود');
    }

    return this.attachComments(request);
  }

  async getAdminAll(query: GetMissingServiceRequestsQueryDto = {}) {
    return this.getAllForUsers(query);
  }

  async updateFoundStatus(
    requestId: number,
    dto: UpdateMissingServiceRequestFoundStatusDto,
    currentUser: User,
  ) {
    const request = await this.missingServiceRequestsRepo.findOne({
      where: { id: requestId },
      relations: { requester: true },
    });

    if (!request) {
      throw new NotFoundException('طلب الخدمة غير الموجودة غير موجود');
    }

    if (request.requesterId !== currentUser.id) {
      throw new ForbiddenException('يمكن فقط لصاحب الطلب تحديث حالة العثور على الخدمة');
    }

    request.foundStatus = dto.foundStatus;
    await this.missingServiceRequestsRepo.save(request);

    return this.attachComments(request);
  }

  async addSellerComment(
    requestId: number,
    dto: AddMissingServiceRequestCommentDto,
    currentUser: User,
  ) {
    if (currentUser.role !== Role.SELLER) {
      throw new ForbiddenException('التعليق متاح للبائعين فقط');
    }

    const request = await this.missingServiceRequestsRepo.findOne({ where: { id: requestId } });
    if (!request) {
      throw new NotFoundException('طلب الخدمة غير الموجودة غير موجود');
    }

    if (request.foundStatus === MissingServiceRequestFoundStatus.FOUND) {
      throw new ForbiddenException('تم إغلاق التعليقات لأن العميل حدّد أنه وجد الخدمة');
    }

    const comment = this.missingServiceRequestCommentsRepo.create({
      requestId,
      userId: currentUser.id,
      comment: dto.comment.trim(),
    });

    await this.missingServiceRequestCommentsRepo.save(comment);

    const refreshed = await this.missingServiceRequestsRepo.findOne({
      where: { id: requestId },
      relations: { requester: true },
    });

    if (!refreshed) {
      throw new NotFoundException('طلب الخدمة غير الموجودة غير موجود');
    }

    return this.attachComments(refreshed);
  }

  private async attachComments(request: MissingServiceRequest) {
    const comments = await this.missingServiceRequestCommentsRepo.find({
      where: { requestId: request.id },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });

    return {
      ...request,
      requester: request.requester ? this.sanitizeUser(request.requester) : null,
      comments: comments.map((comment) => ({
        ...comment,
        user: comment.user ? this.sanitizeUser(comment.user) : null,
      })),
    };
  }

  private sanitizeUser(user: User) {
    const { password, ...safeUser } = user;
    return safeUser;
  }
}
