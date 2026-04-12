import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Wallet } from './entities/wallet.entity';
import { Transaction } from './entities/transaction.entity';
import { PaymentMethod } from './entities/payment-method.entity';
import { WalletTopupRequest } from './entities/wallet-topup-request.entity';
import { User } from '../users/entities/user.entity';
import { WalletService } from './wallet.service';
import { WalletController } from './wallet.controller';
import { PaymobWebhookController } from './paymob-webhook.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Wallet, Transaction, PaymentMethod, WalletTopupRequest, User])],
  controllers: [WalletController, PaymobWebhookController],
  providers: [WalletService],
  exports: [WalletService],
})
export class WalletModule {}
