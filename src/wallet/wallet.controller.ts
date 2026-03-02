import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseIntPipe,
  UseGuards,
  Request,
} from '@nestjs/common';
import { WalletService } from './wallet.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('wallet')
@UseGuards(JwtAuthGuard)
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get()
  @UseGuards(RolesGuard)
  @Roles(Role.SELLER, Role.BUYER)
  getWallet(@Request() req: any) {
    return this.walletService.getWallet(req.user.id);
  }

  @Get('transactions')
  @UseGuards(RolesGuard)
  @Roles(Role.SELLER, Role.BUYER)
  getTransactions(@Request() req: any) {
    return this.walletService.getTransactions(req.user.id);
  }

  @Post('withdraw')
  @UseGuards(RolesGuard)
  @Roles(Role.SELLER)
  withdraw(@Request() req: any, @Body() body: { amount: number }) {
    return this.walletService.requestWithdrawal(req.user.id, body.amount);
  }

  // ===== أدمن =====

  @Get('admin/stats')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getAdminStats() {
    return this.walletService.getAdminWalletStats();
  }

  @Get('admin/all')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getAllWallets() {
    return this.walletService.getAllWalletsAdmin();
  }

  @Get('admin/user/:userId')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getUserWallet(@Param('userId', ParseIntPipe) userId: number) {
    return this.walletService.getWalletByUserIdAdmin(userId);
  }

  @Get('admin/user/:userId/transactions')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getUserTransactions(@Param('userId', ParseIntPipe) userId: number) {
    return this.walletService.getTransactionsByUserIdAdmin(userId);
  }

  @Post('admin/deposit')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  adminDeposit(@Body() body: { userId: number; amount: number; description?: string }) {
    return this.walletService.adminDeposit(body.userId, body.amount, body.description);
  }

  @Post('admin/deduct')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  adminDeduct(@Body() body: { userId: number; amount: number; description?: string }) {
    return this.walletService.adminDeduct(body.userId, body.amount, body.description);
  }
}
