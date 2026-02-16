import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Kyc } from './entities/kyc.entity';
import { KycStatus } from '../common/enums/kyc-status.enum';

@Injectable()
export class KycService {
  constructor(
    @InjectRepository(Kyc)
    private kycRepository: Repository<Kyc>,
  ) {}

  async findByUserId(userId: number): Promise<Kyc | null> {
    return this.kycRepository.findOne({ where: { userId } });
  }

  async createForUser(userId: number): Promise<Kyc> {
    const kyc = this.kycRepository.create({ userId });
    return this.kycRepository.save(kyc);
  }

  async submitDocuments(
    userId: number,
    idDocumentFront: string,
    selfieImage: string,
  ): Promise<Kyc> {
    let kyc = await this.findByUserId(userId);
    if (!kyc) {
      kyc = await this.createForUser(userId);
    }

    kyc.idDocumentFront = idDocumentFront;
    kyc.selfieImage = selfieImage;
    kyc.status = KycStatus.PENDING;

    return this.kycRepository.save(kyc);
  }

  async updateStatus(
    kycId: number,
    status: KycStatus,
    adminId: number,
    rejectionReason?: string,
  ): Promise<Kyc> {
    const kyc = await this.kycRepository.findOne({ where: { id: kycId } });
    if (!kyc) {
      throw new NotFoundException('سجل التحقق غير موجود');
    }

    kyc.status = status;
    kyc.reviewedBy = adminId;
    kyc.reviewedAt = new Date();
    if (rejectionReason) {
      kyc.rejectionReason = rejectionReason;
    }

    return this.kycRepository.save(kyc);
  }

  async findByStatus(status: KycStatus): Promise<Kyc[]> {
    return this.kycRepository.find({
      where: { status },
      relations: ['user'],
      order: { createdAt: 'DESC' },
    });
  }
}
