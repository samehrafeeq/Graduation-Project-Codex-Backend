import { Injectable, NotFoundException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThanOrEqual } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Wallet } from './entities/wallet.entity';
import { Transaction } from './entities/transaction.entity';
import { TransactionType } from '../common/enums/transaction-type.enum';

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    @InjectRepository(Wallet)
    private walletsRepository: Repository<Wallet>,
    @InjectRepository(Transaction)
    private transactionsRepository: Repository<Transaction>,
  ) {}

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

    const availableAt = new Date();
    availableAt.setDate(availableAt.getDate() + holdDays);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.EARNING,
      amount,
      orderId,
      description: `أرباح من الطلب #${orderId}`,
      availableAt,
      isReleased: false,
    });

    // تحديث الرصيد المعلق
    wallet.pendingBalance = +(+wallet.pendingBalance + amount).toFixed(2);
    wallet.totalEarnings = +(+wallet.totalEarnings + amount).toFixed(2);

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
  async requestWithdrawal(userId: number, amount: number): Promise<Transaction> {
    const wallet = await this.getOrCreateWallet(userId);

    if (+wallet.availableBalance < amount) {
      throw new BadRequestException(
        `الرصيد المتاح (${wallet.availableBalance}) غير كافٍ. المبلغ المطلوب: ${amount}`,
      );
    }

    wallet.availableBalance = +(+wallet.availableBalance - amount).toFixed(2);
    wallet.totalWithdrawn = +(+wallet.totalWithdrawn + amount).toFixed(2);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.WITHDRAWAL,
      amount: -amount,
      description: `طلب سحب ${amount} ج.م`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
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
    if (amount <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون أكبر من صفر');
    }

    const wallet = await this.getOrCreateWallet(userId);

    wallet.availableBalance = +(+wallet.availableBalance + amount).toFixed(2);
    wallet.totalEarnings = +(+wallet.totalEarnings + amount).toFixed(2);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.EARNING,
      amount,
      description: description || `إيداع من الإدارة بمبلغ ${amount} ج.م`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }

  /** خصم مبلغ من محفظة مستخدم - للأدمن */
  async adminDeduct(userId: number, amount: number, description?: string): Promise<Transaction> {
    if (amount <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون أكبر من صفر');
    }

    const wallet = await this.getOrCreateWallet(userId);

    if (+wallet.availableBalance < amount) {
      throw new BadRequestException(
        `الرصيد المتاح (${wallet.availableBalance}) غير كافٍ للخصم. المبلغ المطلوب: ${amount}`,
      );
    }

    wallet.availableBalance = +(+wallet.availableBalance - amount).toFixed(2);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.WITHDRAWAL,
      amount: -amount,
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

    if (+wallet.availableBalance < amount) {
      throw new BadRequestException(
        `رصيدك غير كافٍ. الرصيد المتاح: ${wallet.availableBalance} ج.م، المبلغ المطلوب: ${amount} ج.م`,
      );
    }

    // خصم من المتاح وإضافة للمعلق
    wallet.availableBalance = +(+wallet.availableBalance - amount).toFixed(2);
    wallet.pendingBalance = +(+wallet.pendingBalance + amount).toFixed(2);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.HOLD,
      amount: -amount,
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

    // خصم من المعلق نهائياً
    wallet.pendingBalance = +(+wallet.pendingBalance - amount).toFixed(2);
    if (+wallet.pendingBalance < 0) wallet.pendingBalance = 0;
    wallet.totalWithdrawn = +(+wallet.totalWithdrawn + amount).toFixed(2);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.RELEASE,
      amount: -amount,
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

    // إعادة من المعلق إلى المتاح
    wallet.pendingBalance = +(+wallet.pendingBalance - amount).toFixed(2);
    if (+wallet.pendingBalance < 0) wallet.pendingBalance = 0;
    wallet.availableBalance = +(+wallet.availableBalance + amount).toFixed(2);

    const transaction = this.transactionsRepository.create({
      walletId: wallet.id,
      type: TransactionType.REFUND,
      amount: +amount,
      orderId,
      description: `استرداد رصيد من الطلب #${orderId} (إلغاء)`,
      isReleased: true,
    });

    await this.walletsRepository.save(wallet);
    return this.transactionsRepository.save(transaction);
  }
}
