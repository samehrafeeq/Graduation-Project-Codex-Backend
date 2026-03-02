import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  UseGuards,
  Request,
  ParseIntPipe,
} from '@nestjs/common';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto/review.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  // عامة — تقييمات الخدمة
  @Get('service/:serviceId')
  findByService(@Param('serviceId', ParseIntPipe) serviceId: number) {
    return this.reviewsService.findByService(serviceId);
  }

  @Get('service/:serviceId/summary')
  getRatingSummary(@Param('serviceId', ParseIntPipe) serviceId: number) {
    return this.reviewsService.getServiceRatingSummary(serviceId);
  }

  // المشتري فقط
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER)
  create(@Request() req: any, @Body() dto: CreateReviewDto) {
    return this.reviewsService.create(req.user.id, dto);
  }
}
