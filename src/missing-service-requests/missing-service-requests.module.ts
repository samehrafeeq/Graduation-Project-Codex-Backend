import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MissingServiceRequest } from './entities/missing-service-request.entity';
import { MissingServiceRequestComment } from './entities/missing-service-request-comment.entity';
import { MissingServiceRequestsController } from './missing-service-requests.controller';
import { MissingServiceRequestsService } from './missing-service-requests.service';

@Module({
  imports: [TypeOrmModule.forFeature([MissingServiceRequest, MissingServiceRequestComment])],
  controllers: [MissingServiceRequestsController],
  providers: [MissingServiceRequestsService],
  exports: [MissingServiceRequestsService],
})
export class MissingServiceRequestsModule {}
