import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiSupportController } from './ai-support.controller';
import { AiSupportService } from './ai-support.service';
import { Service } from '../services/entities/service.entity';
import { Order } from '../orders/entities/order.entity';
import { Wallet } from '../wallet/entities/wallet.entity';
import { Favorite } from '../favorites/entities/favorite.entity';
import { Category } from '../categories/entities/category.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Service, Order, Wallet, Favorite, Category]),
  ],
  controllers: [AiSupportController],
  providers: [AiSupportService],
})
export class AiSupportModule {}
