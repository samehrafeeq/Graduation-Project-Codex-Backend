import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Request,
  ParseIntPipe,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { ServicesService } from './services.service';
import {
  CreateServiceDto,
  UpdateServiceDto,
  ReviewServiceDto,
  TrackServiceEventDto,
} from './dto/service.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

const serviceImageStorage = diskStorage({
  destination: './uploads/services',
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `service-${uniqueSuffix}${extname(file.originalname)}`);
  },
});

@Controller('services')
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

  // ===== عامة =====
  @Get()
  findPublic(@Query('categoryId') categoryId?: string) {
    return this.servicesService.findPublic(categoryId ? +categoryId : undefined);
  }

  @Get('details/:id')
  findOnePublic(@Param('id', ParseIntPipe) id: number) {
    return this.servicesService.findOnePublic(id);
  }

  @Post(':id/track')
  trackEvent(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: TrackServiceEventDto,
  ) {
    return this.servicesService.trackEvent(id, dto.event);
  }

  // ===== البائع =====
  @Get('seller/my')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  findMy(@Request() req: any) {
    return this.servicesService.findBySeller(req.user.id);
  }

  @Get('seller/stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  getStats(@Request() req: any) {
    return this.servicesService.getSellerStats(req.user.id);
  }

  // خدمات بائع معين (عامة)
  @Get('seller/:id/public')
  findSellerPublicServices(@Param('id', ParseIntPipe) sellerId: number) {
    return this.servicesService.findPublicBySeller(sellerId);
  }

  @Get('seller/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  findOneForSeller(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.servicesService.findOneForSeller(id, req.user.id);
  }

  @Post('seller')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  @UseInterceptors(FileInterceptor('image', { storage: serviceImageStorage }))
  create(
    @Request() req: any,
    @Body() dto: CreateServiceDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    const imagePath = image ? `/uploads/services/${image.filename}` : undefined;
    return this.servicesService.create(req.user.id, dto, imagePath);
  }

  @Patch('seller/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  @UseInterceptors(FileInterceptor('image', { storage: serviceImageStorage }))
  update(
    @Param('id', ParseIntPipe) id: number,
    @Request() req: any,
    @Body() dto: UpdateServiceDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    const imagePath = image ? `/uploads/services/${image.filename}` : undefined;
    return this.servicesService.update(id, req.user.id, dto, imagePath);
  }

  @Delete('seller/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SELLER)
  remove(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.servicesService.delete(id, req.user.id);
  }

  // ===== أدمن =====
  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  findAllAdmin(@Query('status') status?: string) {
    return this.servicesService.findAllAdmin(status);
  }

  @Get('admin/pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  findPendingAdmin() {
    return this.servicesService.findPendingAdmin();
  }

  @Post('admin/:id/review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  reviewService(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewServiceDto,
  ) {
    return this.servicesService.reviewService(id, dto);
  }
}
