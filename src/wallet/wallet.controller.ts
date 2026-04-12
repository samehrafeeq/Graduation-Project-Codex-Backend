import {
  Controller,
  Delete,
  Get,
  Post,
  Body,
  Patch,
  Query,
  Param,
  ParseIntPipe,
  UseGuards,
  UploadedFile,
  UseInterceptors,
  Request,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { WalletService } from './wallet.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import {
  CreatePaymobTopupSessionDto,
  CreatePaymentMethodDto,
  CreateWalletTopupRequestDto,
  RequestWithdrawalDto,
  ReviewWithdrawalRequestDto,
  ReviewWalletTopupRequestDto,
  TopupRequestsQueryDto,
  UpdatePaymentMethodDto,
  WithdrawalRequestsQueryDto,
} from './dto/wallet.dto';
import { WalletTopupRequestStatus } from '../common/enums/wallet-topup-request-status.enum';
import { WithdrawalRequestStatus } from '../common/enums/withdrawal-request-status.enum';

const walletTopupScreenshotStorage = diskStorage({
  destination: './uploads/wallet',
  filename: (req, file, callback) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    callback(null, `wallet-topup-${uniqueSuffix}${extname(file.originalname)}`);
  },
});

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
  @Roles(Role.SELLER, Role.BUYER)
  withdraw(@Request() req: any, @Body() body: RequestWithdrawalDto) {
    return this.walletService.requestWithdrawal(req.user.id, body.amount, body.phoneNumber);
  }

  @Get('payment-methods')
  @UseGuards(RolesGuard)
  @Roles(Role.SELLER, Role.BUYER)
  getPaymentMethods() {
    return this.walletService.getActivePaymentMethods();
  }

  @Post('topup-requests')
  @UseGuards(RolesGuard)
  @Roles(Role.BUYER)
  @UseInterceptors(FileInterceptor('screenshot', { storage: walletTopupScreenshotStorage }))
  createTopupRequest(
    @Request() req: any,
    @Body() body: CreateWalletTopupRequestDto,
    @UploadedFile() screenshot?: Express.Multer.File,
  ) {
    const screenshotPath = screenshot ? `/uploads/wallet/${screenshot.filename}` : undefined;
    return this.walletService.createTopupRequest(req.user.id, body, screenshotPath);
  }

  @Post('topup/paymob/session')
  @UseGuards(RolesGuard)
  @Roles(Role.BUYER)
  createPaymobTopupSession(@Request() req: any, @Body() body: CreatePaymobTopupSessionDto) {
    return this.walletService.createPaymobTopupSession(req.user.id, body.amount);
  }

  @Get('topup-requests/my')
  @UseGuards(RolesGuard)
  @Roles(Role.BUYER)
  getMyTopupRequests(@Request() req: any) {
    return this.walletService.getMyTopupRequests(req.user.id);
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

  @Get('admin/payment-methods')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getPaymentMethodsAdmin() {
    return this.walletService.getAllPaymentMethodsAdmin();
  }

  @Post('admin/payment-methods')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  createPaymentMethod(@Body() body: CreatePaymentMethodDto) {
    return this.walletService.createPaymentMethod(body);
  }

  @Patch('admin/payment-methods/:id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  updatePaymentMethod(@Param('id', ParseIntPipe) id: number, @Body() body: UpdatePaymentMethodDto) {
    return this.walletService.updatePaymentMethod(id, body);
  }

  @Delete('admin/payment-methods/:id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  deletePaymentMethod(@Param('id', ParseIntPipe) id: number) {
    return this.walletService.deletePaymentMethod(id);
  }

  @Get('admin/topup-requests')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getTopupRequestsAdmin(@Query() query: TopupRequestsQueryDto) {
    return this.walletService.getTopupRequestsAdmin(query.status);
  }

  @Patch('admin/topup-requests/:id/review')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  reviewTopupRequest(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ReviewWalletTopupRequestDto,
    @Request() req: any,
  ) {
    return this.walletService.reviewTopupRequest(
      id,
      body.status as WalletTopupRequestStatus,
      req.user.id,
      body.reviewNote,
    );
  }

  @Get('admin/withdrawal-requests')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  getWithdrawalRequestsAdmin(@Query() query: WithdrawalRequestsQueryDto) {
    return this.walletService.getWithdrawalRequestsAdmin(query.status);
  }

  @Patch('admin/withdrawal-requests/:id/review')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  reviewWithdrawalRequestAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ReviewWithdrawalRequestDto,
    @Request() req: any,
  ) {
    return this.walletService.reviewWithdrawalRequestAdmin(
      id,
      body.status as WithdrawalRequestStatus,
      req.user.id,
      body.reviewNote,
    );
  }
}
