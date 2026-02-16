import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Role } from '../common/enums/role.enum';
import { User } from '../users/entities/user.entity';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('stats')
  async getDashboardStats() {
    return this.adminService.getDashboardStats();
  }

  @Get('sellers')
  async getAllSellers() {
    return this.adminService.getAllSellers();
  }

  @Get('sellers/pending')
  async getPendingSellers() {
    return this.adminService.getPendingSellers();
  }

  @Get('buyers')
  async getAllBuyers() {
    return this.adminService.getAllBuyers();
  }

  @Post('sellers/:id/approve')
  async approveSeller(
    @Param('id', ParseIntPipe) sellerId: number,
    @CurrentUser() admin: User,
  ) {
    return this.adminService.approveSeller(sellerId, admin.id);
  }

  @Post('sellers/:id/reject')
  async rejectSeller(
    @Param('id', ParseIntPipe) sellerId: number,
    @CurrentUser() admin: User,
    @Body('reason') reason: string,
  ) {
    return this.adminService.rejectSeller(sellerId, admin.id, reason || 'لم يتم تحديد سبب');
  }
}
