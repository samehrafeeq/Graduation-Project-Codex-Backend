import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { KycService } from '../kyc/kyc.service';
import { Role } from '../common/enums/role.enum';
import { AccountStatus } from '../common/enums/account-status.enum';
import { KycStatus } from '../common/enums/kyc-status.enum';

@Injectable()
export class AdminService {
  constructor(
    private usersService: UsersService,
    private kycService: KycService,
  ) {}

  async getDashboardStats() {
    const totalBuyers = await this.usersService.countByRole(Role.BUYER);
    const totalSellers = await this.usersService.countByRole(Role.SELLER);
    const pendingSellers = await this.usersService.countByRoleAndStatus(
      Role.SELLER,
      AccountStatus.PENDING,
    );
    const activeSellers = await this.usersService.countByRoleAndStatus(
      Role.SELLER,
      AccountStatus.ACTIVE,
    );

    return {
      totalBuyers,
      totalSellers,
      pendingSellers,
      activeSellers,
    };
  }

  async getAllSellers() {
    const sellers = await this.usersService.findAllByRole(Role.SELLER);
    const sellersWithKyc = await Promise.all(
      sellers.map(async (seller) => {
        const kyc = await this.kycService.findByUserId(seller.id);
        const { password, ...sellerData } = seller;
        return {
          ...sellerData,
          kyc: kyc
            ? {
                id: kyc.id,
                status: kyc.status,
                idDocumentFront: kyc.idDocumentFront,
                selfieImage: kyc.selfieImage,
                rejectionReason: kyc.rejectionReason,
                reviewedAt: kyc.reviewedAt,
                createdAt: kyc.createdAt,
              }
            : null,
        };
      }),
    );
    return sellersWithKyc;
  }

  async getPendingSellers() {
    const sellers = await this.usersService.findByRoleAndStatus(
      Role.SELLER,
      AccountStatus.PENDING,
    );
    const sellersWithKyc = await Promise.all(
      sellers.map(async (seller) => {
        const kyc = await this.kycService.findByUserId(seller.id);
        const { password, ...sellerData } = seller;
        return {
          ...sellerData,
          kyc: kyc
            ? {
                id: kyc.id,
                status: kyc.status,
                idDocumentFront: kyc.idDocumentFront,
                selfieImage: kyc.selfieImage,
                createdAt: kyc.createdAt,
              }
            : null,
        };
      }),
    );
    return sellersWithKyc;
  }

  async getAllBuyers() {
    const buyers = await this.usersService.findAllByRole(Role.BUYER);
    return buyers.map((buyer) => {
      const { password, ...buyerData } = buyer;
      return buyerData;
    });
  }

  async approveSeller(sellerId: number, adminId: number) {
    // Activate seller account
    await this.usersService.updateStatus(sellerId, AccountStatus.ACTIVE);

    // Update KYC status to verified
    const kyc = await this.kycService.findByUserId(sellerId);
    if (kyc) {
      await this.kycService.updateStatus(kyc.id, KycStatus.VERIFIED, adminId);
    }

    return { message: 'تم الموافقة على حساب البائع بنجاح' };
  }

  async rejectSeller(sellerId: number, adminId: number, reason: string) {
    // Reject seller account
    await this.usersService.updateStatus(sellerId, AccountStatus.REJECTED);

    // Update KYC status to rejected
    const kyc = await this.kycService.findByUserId(sellerId);
    if (kyc) {
      await this.kycService.updateStatus(
        kyc.id,
        KycStatus.REJECTED,
        adminId,
        reason,
      );
    }

    return { message: 'تم رفض حساب البائع' };
  }
}
