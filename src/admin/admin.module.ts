import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { UsersModule } from '../users/users.module';
import { KycModule } from '../kyc/kyc.module';

@Module({
  imports: [UsersModule, KycModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
