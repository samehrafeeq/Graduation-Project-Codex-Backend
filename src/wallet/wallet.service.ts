import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { createHmac } from 'crypto';
import { Wallet } from './entities/wallet.entity';
import { Transaction } from './entities/transaction.entity';
import { TransactionType } from '../common/enums/transaction-type.enum';
import { PaymentMethod } from './entities/payment-method.entity';
import { WalletTopupRequest } from './entities/wallet-topup-request.entity';
import { WalletTopupRequestStatus } from '../common/enums/wallet-topup-request-status.enum';
import { WithdrawalRequestStatus } from '../common/enums/withdrawal-request-status.enum';
import { User } from '../users/entities/user.entity';

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(Wallet)
    private walletsRepository: Repository<Wallet>,
    @InjectRepository(Transaction)
    private transactionsRepository: Repository<Transaction>,
    @InjectRepository(PaymentMethod)
    private paymentMethodsRepository: Repository<PaymentMethod>,
    @InjectRepository(WalletTopupRequest)
    private topupRequestsRepository: Repository<WalletTopupRequest>,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  private toNumber(value: unknown): number {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }

  private roundMoney(value: number): number {
    return Number(value.toFixed(2));
  }

  private getPaymobConfig() {
    const apiKey = this.configService.get<string>('PAYMOB_API_KEY', '').trim();
    const integrationId = Number(this.configService.get<string>('PAYMOB_INTEGRATION_ID', '0'));
    const iframeId = this.configService.get<string>('PAYMOB_IFRAME_ID', '').trim();
    const baseUrl = this.configService
      .get<string>('PAYMOB_BASE_URL', 'https://accept.paymob.com')
      .replace(/\/$/, '');
    const iframeBaseUrl = this.configService
      .get<string>('PAYMOB_IFRAME_BASE_URL', `${baseUrl}/api/acceptance/iframes`)
      .replace(/\/$/, '');
    const hmacSecret = this.configService.get<string>('PAYMOB_HMAC_SECRET', '').trim();
    const currency = this.configService.get<string>('PAYMOB_CURRENCY', 'EGP').trim().toUpperCase();

    return {
      apiKey,
      integrationId,
      iframeId,
      baseUrl,
      iframeBaseUrl,
      hmacSecret,
      currency,
      isConfigured: !!apiKey && Number.isFinite(integrationId) && integrationId > 0 && !!iframeId,
    };
  }

  private splitName(fullName: string): { firstName: string; lastName: string } {
    const clean = fullName.trim().replace(/\s+/g, ' ');
    const parts = clean.split(' ').filter(Boolean);
    if (parts.length <= 1) {
      return { firstName: parts[0] || 'Buyer', lastName: 'User' };
    }

    return {
      firstName: parts[0],
      lastName: parts.slice(1).join(' '),
    };
  }

  private amountToCents(amount: number): number {
    return Math.round(this.roundMoney(amount) * 100);
  }

  private parseTopupRequestIdFromMerchantOrderId(merchantOrderId: string): number | null {
    const match = merchantOrderId.match(/^TOPUP-(\d+)-/);
    if (!match) {
      return null;
    }

    const parsed = Number(match[1]);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return null;
    }

    return parsed;
  }

  private buildPaymobHmacMessage(tx: Record<string, any>): string {
    const get = (value: unknown) => {
      if (value === null || value === undefined) return '';
      if (typeof value === 'boolean') return value ? 'true' : 'false';
      return String(value);
    };

    const sourceData = (tx.source_data || {}) as Record<string, any>;
    const order = (tx.order || {}) as Record<string, any>;

    return [
      get(tx.amount_cents),
      get(tx.created_at),
      get(tx.currency),
      get(tx.error_occured),
      get(tx.has_parent_transaction),
      get(tx.id),
      get(tx.integration_id),
      get(tx.is_3d_secure),
      get(tx.is_auth),
      get(tx.is_capture),
      get(tx.is_refunded),
      get(tx.is_standalone_payment),
      get(tx.is_voided),
      get(order.id),
      get(tx.owner),
      get(tx.pending),
      get(sourceData.pan),
      get(sourceData.sub_type),
      get(sourceData.type),
      get(tx.success),
    ].join('');
  }

  private isValidPaymobWebhookHmac(tx: Record<string, any>, hmac: string, hmacSecret: string): boolean {
    if (!hmacSecret) {
      return true;
    }

    const message = this.buildPaymobHmacMessage(tx);
    const calculated = createHmac('sha512', hmacSecret).update(message).digest('hex');
    return calculated.toLowerCase() === hmac.toLowerCase();
  }

  private async paymobPost<T>(path: string, body: Record<string, any>): Promise<T> {
    const { baseUrl } = this.getPaymobConfig();
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const raw = await response.text();
      this.logger.error(`Paymob request failed (${path}): ${raw}`);
      throw new InternalServerErrorException('تعذر بدء عملية الدفع الإلكتروني حالياً');
    }

    return (await response.json()) as T;
  }

  private async ensurePaymobPaymentMethod(): Promise<PaymentMethod> {
    const existing = await this.paymentMethodsRepository.findOne({
      where: { type: 'paymob_online' },
    });

    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        return this.paymentMethodsRepository.save(existing);
      }
      return existing;
    }

    const created = this.paymentMethodsRepository.create({
      name: 'Paymob (Online)',
      type: 'paymob_online',
      accountNumber: 'ONLINE',
      isActive: true,
    });
    return this.paymentMethodsRepository.save(created);
  }

  private async finalizeTopupRequest(
    request: WalletTopupRequest,
    status: WalletTopupRequestStatus,
    reviewedBy?: number | null,
    reviewNote?: string,
  ): Promise<WalletTopupRequest> {
    if (request.status !== WalletTopupRequestStatus.PENDING) {
      throw new BadRequestException('تمت مراجعة هذا الطلب مسبقاً');
    }

    request.status = status;
    request.reviewedBy = reviewedBy ?? null;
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
        description: `شحن رصيد عبر ${request.paymentMethod?.name || 'بوابة الدفع'} - طلب #${request.id}`,
        isReleased: true,
      });
      await this.transactionsRepository.save(tx);
    }

    return this.topupRequestsRepository.save(request);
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

  async createPaymobTopupSession(userId: number, amount: number): Promise<{
    topupRequestId: number;
    checkoutUrl: string;
    amount: number;
    currency: string;
  }> {
    const amountValue = this.roundMoney(this.toNumber(amount));
    if (amountValue <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون أكبر من صفر');
    }

    const config = this.getPaymobConfig();
    if (!config.isConfigured) {
      throw new InternalServerErrorException('إعدادات Paymob غير مكتملة في ملف البيئة');
    }

    const user = await this.usersRepository.findOne({ where: { id: userId } });
    const paymobMethod = await this.ensurePaymobPaymentMethod();

    const topupRequest = await this.topupRequestsRepository.save(
      this.topupRequestsRepository.create({
        userId,
        paymentMethodId: paymobMethod.id,
        amount: amountValue,
        screenshotPath: null,
        status: WalletTopupRequestStatus.PENDING,
      }),
    );

    try {
      const auth = await this.paymobPost<{ token: string }>('/api/auth/tokens', {
        api_key: config.apiKey,
      });

      const amountCents = this.amountToCents(amountValue);
      const merchantOrderId = `TOPUP-${topupRequest.id}-${Date.now()}`;

      const order = await this.paymobPost<{ id: number }>('/api/ecommerce/orders', {
        auth_token: auth.token,
        delivery_needed: false,
        amount_cents: amountCents,
        currency: config.currency,
        merchant_order_id: merchantOrderId,
        items: [],
      });

      const splitName = this.splitName(user?.name || `Buyer ${userId}`);
      const billingData = {
        apartment: 'NA',
        email: user?.email || `buyer${userId}@example.com`,
        floor: 'NA',
        first_name: splitName.firstName,
        street: 'NA',
        building: 'NA',
        phone_number: user?.phone || '01000000000',
        shipping_method: 'PKG',
        postal_code: '00000',
        city: user?.city || 'Cairo',
        country: user?.country || 'EG',
        last_name: splitName.lastName,
        state: user?.city || 'Cairo',
      };

      const paymentKey = await this.paymobPost<{ token: string }>('/api/acceptance/payment_keys', {
        auth_token: auth.token,
        amount_cents: amountCents,
        expiration: 3600,
        order_id: order.id,
        billing_data: billingData,
        currency: config.currency,
        integration_id: config.integrationId,
        lock_order_when_paid: true,
      });

      const checkoutUrl = `${config.iframeBaseUrl}/${config.iframeId}?payment_token=${paymentKey.token}`;
      return {
        topupRequestId: topupRequest.id,
        checkoutUrl,
        amount: amountValue,
        currency: config.currency,
      };
    } catch (error) {
      if (topupRequest.status === WalletTopupRequestStatus.PENDING) {
        topupRequest.status = WalletTopupRequestStatus.REJECTED;
        topupRequest.reviewedAt = new Date();
        topupRequest.reviewNote = 'فشل إنشاء جلسة الدفع الإلكترونية عبر Paymob';
        await this.topupRequestsRepository.save(topupRequest);
      }
      throw error;
    }
  }

  async handlePaymobWebhook(payload: any, signatureHeader?: string): Promise<{ received: true }> {
    const tx = (payload?.obj || payload) as Record<string, any>;
    if (!tx || typeof tx !== 'object') {
      throw new BadRequestException('Webhook payload غير صالح');
    }

    const config = this.getPaymobConfig();
    const receivedHmac = String(payload?.hmac || signatureHeader || '').trim();
    if (config.hmacSecret) {
      if (!receivedHmac) {
        throw new BadRequestException('HMAC مفقود');
      }
      if (!this.isValidPaymobWebhookHmac(tx, receivedHmac, config.hmacSecret)) {
        throw new BadRequestException('HMAC غير صالح');
      }
    }

    const merchantOrderId = String(tx?.order?.merchant_order_id || tx?.merchant_order_id || '').trim();
    const topupRequestId = this.parseTopupRequestIdFromMerchantOrderId(merchantOrderId);
    if (!topupRequestId) {
      this.logger.warn(`Paymob webhook ignored: unknown merchant_order_id (${merchantOrderId})`);
      return { received: true };
    }

    const request = await this.topupRequestsRepository.findOne({
      where: { id: topupRequestId },
      relations: { paymentMethod: true },
    });

    if (!request) {
      this.logger.warn(`Paymob webhook ignored: topup request #${topupRequestId} not found`);
      return { received: true };
    }

    if (request.status !== WalletTopupRequestStatus.PENDING) {
      return { received: true };
    }

    const isSuccess = !!tx.success && !tx.pending && !tx.error_occured;
    const note = `Paymob TX #${tx.id || 'N/A'} - ${isSuccess ? 'SUCCESS' : 'FAILED'}`;

    if (isSuccess) {
      await this.finalizeTopupRequest(request, WalletTopupRequestStatus.APPROVED, null, note);
    } else if (!tx.pending) {
      await this.finalizeTopupRequest(request, WalletTopupRequestStatus.REJECTED, null, note);
    }

    return { received: true };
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

    return this.finalizeTopupRequest(request, status, adminId, reviewNote);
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
