import {
  Controller,
  Get,
  UseGuards,
} from '@nestjs/common';
import { KycService } from './kyc.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';
import { User } from '../users/entities/user.entity';

@Controller('kyc')
export class KycController {
  constructor(private readonly kycService: KycService) {}

  @Get('status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  async getKycStatus(@CurrentUser() user: User) {
    const kyc = await this.kycService.findByUserId(user.id);
    if (!kyc) {
      return { status: 'not_submitted' };
    }
    return {
      status: kyc.status,
      rejectionReason: kyc.rejectionReason,
      reviewedAt: kyc.reviewedAt,
      createdAt: kyc.createdAt,
    };
  }
}
