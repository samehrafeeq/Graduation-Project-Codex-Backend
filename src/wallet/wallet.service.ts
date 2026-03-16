import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Wallet } from './entities/wallet.entity';
import { Transaction } from './entities/transaction.entity';
import { TransactionType } from '../common/enums/transaction-type.enum';
import { PaymentMethod } from './entities/payment-method.entity';
import { WalletTopupRequest } from './entities/wallet-topup-request.entity';
import { WalletTopupRequestStatus } from '../common/enums/wallet-topup-request-status.enum';
import { WithdrawalRequestStatus } from '../common/enums/withdrawal-request-status.enum';

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    @InjectRepository(Wallet)
    private walletsRepository: Repository<Wallet>,
    @InjectRepository(Transaction)
    private transactionsRepository: Repository<Transaction>,
    @InjectRepository(PaymentMethod)
    private paymentMethodsRepository: Repository<PaymentMethod>,
    @InjectRepository(WalletTopupRequest)
    private topupRequestsRepository: Repository<WalletTopupRequest>,
  ) {}

  private toNumber(value: unknown): number {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  private roundMoney(value: number): number {
    return Number(value.toFixed(2));
  }

  /** الحصول على أو إنشاء محفظة للبائع */
  async getOrCreateWallet(userId: number): Promise<Wallet> {
    let wallet = await this.walletsRepository.findOne({ where: { userId } });
    if (!wallet) {
      wallet = this.walletsRepository.create({ userId });
      wallet = await this.walletsRepository.save(wallet);
    }
    return wallet;
  }

  /** الحصول على بيانات المحفظة */
  async getWallet(userId: number): Promise<Wallet> {
    return this.getOrCreateWallet(userId);
  }

  /** الحصول على سجل المعاملات */
  async getTransactions(userId: number): Promise<Transaction[]> {
    const wallet = await this.getOrCreateWallet(userId);
    return this.transactionsRepository.find({
      where: { walletId: wallet.id },
      order: { createdAt: 'DESC' },
    });
  }

  /** إضافة أرباح بعد إتمام الطلب (معلقة لعدد أيام) */
  async addEarning(
    userId: number,
    amount: number,
    orderId: number,
    holdDays: number,
  ): Promise<Transaction> {
    const wallet = await this.getOrCreateWallet(userId);
    const amountValue = this.toNumber(amount);

    const availableAt = new Date();
    availableAt.setDate(availableAt.getDate() + holdDays);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.EARNING,
      amount: amountValue,
      orderId,
      description: `أرباح من الطلب #${orderId}`,
      availableAt,
      isReleased: false,
    });

    // تحديث الرصيد المعلق
    wallet.pendingBalance = this.roundMoney(this.toNumber(wallet.pendingBalance) + amountValue);
    wallet.totalEarnings = this.roundMoney(this.toNumber(wallet.totalEarnings) + amountValue);

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  /**
   * مهمة دورية: نقل الأرباح من المعلق إلى المتاح
   * تعمل كل ساعة
   */
  @Cron(CronExpression.EVERY_HOUR)
  async releaseHeldFunds(): Promise<void> {
    const now = new Date();
    const pendingTransactions = await this.transactionsRepository.find({
      where: {
        type: TransactionType.EARNING,
        isReleased: false,
        availableAt: LessThanOrEqual(now),
      },
    });

    for (const tx of pendingTransactions) {
      const wallet = await this.walletsRepository.findOne({
        where: { id: tx.walletId },
      });
      if (!wallet) continue;

      wallet.pendingBalance = +(+wallet.pendingBalance - +tx.amount).toFixed(2);
      wallet.availableBalance = +(+wallet.availableBalance + +tx.amount).toFixed(2);

      // تأكد عدم وصول المعلق لقيمة سالبة
      if (+wallet.pendingBalance < 0) wallet.pendingBalance = 0;

      tx.isReleased = true;

      await this.walletsRepository.save(wallet);
      await this.transactionsRepository.save(tx);

      this.logger.log(
        `💰 تم تحرير ${tx.amount} ج.م لمحفظة المستخدم ${wallet.userId}`,
      );
    }
  }

  /** طلب سحب */
  async requestWithdrawal(userId: number, amount: number, phoneNumber?: string): Promise<Transaction> {
    const wallet = await this.getOrCreateWallet(userId);
    const amountValue = this.toNumber(amount);

    if (amountValue <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون أكبر من صفر');
    }

    if (this.toNumber(wallet.availableBalance) < amountValue) {
      throw new BadRequestException(
        `الرصيد المتاح (${wallet.availableBalance}) غير كافٍ. المبلغ المطلوب: ${amount}`,
      );
    }

    wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) - amountValue);
    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.WITHDRAWAL,
      amount: -amountValue,
      description: phoneNumber
        ? `طلب سحب ${amount} ج.م على رقم ${phoneNumber}`
        : `طلب سحب ${amount} ج.م`,
      isReleased: false,
      withdrawalPhone: phoneNumber?.trim() || null,
      withdrawalStatus: WithdrawalRequestStatus.PENDING,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  async getWithdrawalRequestsAdmin(status?: WithdrawalRequestStatus): Promise<Transaction[]> {
    const where = status
      ? { type: TransactionType.WITHDRAWAL, withdrawalStatus: status }
      : { type: TransactionType.WITHDRAWAL, withdrawalStatus: WithdrawalRequestStatus.PENDING };

    return this.transactionsRepository.find({
      where,
      relations: ['wallet', 'wallet.user'],
      order: { createdAt: 'DESC' },
    });
  }

  async reviewWithdrawalRequestAdmin(
    requestId: number,
    status: WithdrawalRequestStatus,
    adminId: number,
    reviewNote?: string,
  ): Promise<Transaction> {
    if (
      status !== WithdrawalRequestStatus.APPROVED &&
      status !== WithdrawalRequestStatus.REJECTED
    ) {
      throw new BadRequestException('حالة المراجعة غير صحيحة');
    }

    const withdrawalTx = await this.transactionsRepository.findOne({
      where: { id: requestId, type: TransactionType.WITHDRAWAL },
      relations: ['wallet'],
    });

    if (!withdrawalTx) {
      throw new NotFoundException('طلب السحب غير موجود');
    }

    if (withdrawalTx.withdrawalStatus !== WithdrawalRequestStatus.PENDING) {
      throw new BadRequestException('تمت مراجعة طلب السحب مسبقاً');
    }

    const wallet = withdrawalTx.wallet;
    const withdrawalAmount = Math.abs(this.toNumber(withdrawalTx.amount));

    if (status === WithdrawalRequestStatus.APPROVED) {
      wallet.totalWithdrawn = this.roundMoney(this.toNumber(wallet.totalWithdrawn) + withdrawalAmount);
      await this.walletsRepository.save(wallet);
    } else {
      wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) + withdrawalAmount);
      await this.walletsRepository.save(wallet);

      const refundTx = this.transactionsRepository.create({
        walletId: wallet.id,
        type: TransactionType.REFUND,
        amount: withdrawalAmount,
        description: `استرجاع طلب السحب #${withdrawalTx.id}${reviewNote ? ` - ${reviewNote}` : ''}`,
        isReleased: true,
      });
      await this.transactionsRepository.save(refundTx);
    }

    withdrawalTx.withdrawalStatus = status;
    withdrawalTx.reviewedBy = adminId;
    withdrawalTx.reviewedAt = new Date();
    withdrawalTx.reviewNote = reviewNote || null;
    withdrawalTx.isReleased = true;

    return this.transactionsRepository.save(withdrawalTx);
  }

  async getActivePaymentMethods(): Promise<PaymentMethod[]> {
    await this.ensureDefaultPaymentMethod();
    return this.paymentMethodsRepository.find({
      where: { isActive: true },
      order: { createdAt: 'ASC' },
    });
  }

  async getAllPaymentMethodsAdmin(): Promise<PaymentMethod[]> {
    await this.ensureDefaultPaymentMethod();
    return this.paymentMethodsRepository.find({ order: { createdAt: 'DESC' } });
  }

  async createPaymentMethod(data: {
    name: string;
    type: string;
    accountNumber: string;
    isActive?: boolean;
  }): Promise<PaymentMethod> {
    const method = this.paymentMethodsRepository.create({
      name: data.name.trim(),
      type: data.type.trim(),
      accountNumber: data.accountNumber.trim(),
      isActive: data.isActive ?? true,
    });
    return this.paymentMethodsRepository.save(method);
  }

  async updatePaymentMethod(
    id: number,
    data: { name?: string; type?: string; accountNumber?: string; isActive?: boolean },
  ): Promise<PaymentMethod> {
    const method = await this.paymentMethodsRepository.findOne({ where: { id } });
    if (!method) {
      throw new NotFoundException('طريقة الدفع غير موجودة');
    }

    if (data.name !== undefined) method.name = data.name.trim();
    if (data.type !== undefined) method.type = data.type.trim();
    if (data.accountNumber !== undefined) method.accountNumber = data.accountNumber.trim();
    if (data.isActive !== undefined) method.isActive = data.isActive;

    return this.paymentMethodsRepository.save(method);
  }

  async deletePaymentMethod(id: number): Promise<{ success: true }> {
    const method = await this.paymentMethodsRepository.findOne({ where: { id } });
    if (!method) {
      throw new NotFoundException('طريقة الدفع غير موجودة');
    }

    const linkedTopupRequests = await this.topupRequestsRepository.count({
      where: { paymentMethodId: id },
    });

    if (linkedTopupRequests > 0) {
      throw new BadRequestException('لا يمكن حذف طريقة دفع مستخدمة في طلبات شحن سابقة');
    }

    await this.paymentMethodsRepository.remove(method);
    return { success: true };
  }

  async createTopupRequest(
    userId: number,
    data: { paymentMethodId: number; amount: number },
    screenshotPath?: string,
  ): Promise<WalletTopupRequest> {
    const method = await this.paymentMethodsRepository.findOne({
      where: { id: data.paymentMethodId, isActive: true },
    });

    if (!method) {
      throw new NotFoundException('طريقة الدفع غير متاحة');
    }

    const request = this.topupRequestsRepository.create({
      userId,
      paymentMethodId: method.id,
      amount: data.amount,
      screenshotPath: screenshotPath || null,
      status: WalletTopupRequestStatus.PENDING,
    });

    return this.topupRequestsRepository.save(request);
  }

  async getMyTopupRequests(userId: number): Promise<WalletTopupRequest[]> {
    return this.topupRequestsRepository.find({
      where: { userId },
      relations: { paymentMethod: true },
      order: { createdAt: 'DESC' },
    });
  }

  async getTopupRequestsAdmin(status?: WalletTopupRequestStatus): Promise<WalletTopupRequest[]> {
    const where = status ? { status } : {};
    return this.topupRequestsRepository.find({
      where,
      relations: { user: true, paymentMethod: true, reviewer: true },
      order: { createdAt: 'DESC' },
    });
  }

  async reviewTopupRequest(
    requestId: number,
    status: WalletTopupRequestStatus,
    adminId: number,
    reviewNote?: string,
  ): Promise<WalletTopupRequest> {
    const request = await this.topupRequestsRepository.findOne({
      where: { id: requestId },
      relations: { user: true, paymentMethod: true },
    });

    if (!request) {
      throw new NotFoundException('طلب شحن الرصيد غير موجود');
    }

    if (request.status !== WalletTopupRequestStatus.PENDING) {
      throw new BadRequestException('تمت مراجعة هذا الطلب مسبقاً');
    }

    request.status = status;
    request.reviewedBy = adminId;
    request.reviewedAt = new Date();
    request.reviewNote = reviewNote || null;

    if (status === WalletTopupRequestStatus.APPROVED) {
      const wallet = await this.getOrCreateWallet(request.userId);
      const requestAmount = this.toNumber(request.amount);
      wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) + requestAmount);
      wallet.totalEarnings = this.roundMoney(this.toNumber(wallet.totalEarnings) + requestAmount);
      await this.walletsRepository.save(wallet);

      const tx = this.transactionsRepository.create({
        walletId: wallet.id,
        type: TransactionType.EARNING,
        amount: requestAmount,
        description: `شحن رصيد عبر ${request.paymentMethod?.name || 'طريقة دفع'} - طلب #${request.id}`,
        isReleased: true,
      });
      await this.transactionsRepository.save(tx);
    }

    return this.topupRequestsRepository.save(request);
  }

  /** إحصائيات المحفظة للأدمن */
  async getAdminWalletStats() {
    const result = await this.walletsRepository
      .createQueryBuilder('w')
      .select('SUM(w.availableBalance)', 'totalAvailable')
      .addSelect('SUM(w.pendingBalance)', 'totalPending')
      .addSelect('SUM(w.totalEarnings)', 'totalEarnings')
      .addSelect('SUM(w.totalWithdrawn)', 'totalWithdrawn')
      .getRawOne();

    return {
      totalAvailable: +(result?.totalAvailable || 0),
      totalPending: +(result?.totalPending || 0),
      totalEarnings: +(result?.totalEarnings || 0),
      totalWithdrawn: +(result?.totalWithdrawn || 0),
    };
  }

  /** جميع المحافظ مع بيانات المستخدم - للأدمن */
  async getAllWalletsAdmin(): Promise<Wallet[]> {
    return this.walletsRepository.find({
      relations: ['user'],
      order: { updatedAt: 'DESC' },
    });
  }

  /** الحصول على محفظة مستخدم معين - للأدمن */
  async getWalletByUserIdAdmin(userId: number): Promise<Wallet> {
    return this.getOrCreateWallet(userId);
  }

  /** معاملات مستخدم معين - للأدمن */
  async getTransactionsByUserIdAdmin(userId: number): Promise<Transaction[]> {
    const wallet = await this.getOrCreateWallet(userId);
    return this.transactionsRepository.find({
      where: { walletId: wallet.id },
      order: { createdAt: 'DESC' },
    });
  }

  /** إيداع مبلغ في محفظة مستخدم - للأدمن */
  async adminDeposit(userId: number, amount: number, description?: string): Promise<Transaction> {
    const amountValue = this.toNumber(amount);
    if (amountValue <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون أكبر من صفر');
    }

    const wallet = await this.getOrCreateWallet(userId);

    wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) + amountValue);
    wallet.totalEarnings = this.roundMoney(this.toNumber(wallet.totalEarnings) + amountValue);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.EARNING,
      amount: amountValue,
      description: description || `إيداع من الإدارة بمبلغ ${amount} ج.م`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  /** خصم مبلغ من محفظة مستخدم - للأدمن */
  async adminDeduct(userId: number, amount: number, description?: string): Promise<Transaction> {
    const amountValue = this.toNumber(amount);
    if (amountValue <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون أكبر من صفر');
    }

    const wallet = await this.getOrCreateWallet(userId);

    if (this.toNumber(wallet.availableBalance) < amountValue) {
      throw new BadRequestException(
        `الرصيد المتاح (${wallet.availableBalance}) غير كافٍ للخصم. المبلغ المطلوب: ${amount}`,
      );
    }

    wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) - amountValue);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.WITHDRAWAL,
      amount: -amountValue,
      description: description || `خصم من الإدارة بمبلغ ${amount} ج.م`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  /** ===== عمليات محفظة المشتري ===== */

  /** تعليق رصيد المشتري عند إنشاء طلب */
  async holdBalance(buyerId: number, amount: number, orderId: number): Promise<Transaction> {
    const wallet = await this.getOrCreateWallet(buyerId);
    const amountValue = this.toNumber(amount);

    if (this.toNumber(wallet.availableBalance) < amountValue) {
      throw new BadRequestException(
        `رصيدك غير كافٍ. الرصيد المتاح: ${wallet.availableBalance} ج.م، المبلغ المطلوب: ${amount} ج.م`,
      );
    }

    // خصم من المتاح وإضافة للمعلق
    wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) - amountValue);
    wallet.pendingBalance = this.roundMoney(this.toNumber(wallet.pendingBalance) + amountValue);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.HOLD,
      amount: -amountValue,
      orderId,
      description: `تعليق رصيد للطلب #${orderId}`,
      isReleased: false,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  /** تحرير الرصيد المعلق بعد إتمام الطلب (الخصم النهائي من المشتري) */
  async releaseHold(buyerId: number, amount: number, orderId: number): Promise<Transaction> {
    const wallet = await this.getOrCreateWallet(buyerId);
    const amountValue = this.toNumber(amount);

    // خصم من المعلق نهائياً
    wallet.pendingBalance = this.roundMoney(this.toNumber(wallet.pendingBalance) - amountValue);
    if (+wallet.pendingBalance < 0) wallet.pendingBalance = 0;
    wallet.totalWithdrawn = this.roundMoney(this.toNumber(wallet.totalWithdrawn) + amountValue);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.RELEASE,
      amount: -amountValue,
      orderId,
      description: `دفع نهائي للطلب #${orderId}`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  /** استرداد الرصيد المعلق عند إلغاء الطلب */
  async refundHold(buyerId: number, amount: number, orderId: number): Promise<Transaction> {
    const wallet = await this.getOrCreateWallet(buyerId);
    const amountValue = this.toNumber(amount);

    // إعادة من المعلق إلى المتاح
    wallet.pendingBalance = this.roundMoney(this.toNumber(wallet.pendingBalance) - amountValue);
    if (+wallet.pendingBalance < 0) wallet.pendingBalance = 0;
    wallet.availableBalance = this.roundMoney(this.toNumber(wallet.availableBalance) + amountValue);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.REFUND,
      amount: amountValue,
      orderId,
      description: `استرداد رصيد من الطلب #${orderId} (إلغاء)`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  private async ensureDefaultPaymentMethod() {
    const count = await this.paymentMethodsRepository.count();
    if (count > 0) return;

    const defaultMethod = this.paymentMethodsRepository.create({
      name: 'فودافون كاش',
      type: 'mobile_wallet',
      accountNumber: '01000000000',
      isActive: true,
    });
    await this.paymentMethodsRepository.save(defaultMethod);
  }
}
