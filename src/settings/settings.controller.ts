import {
  Controller,
  Get,
  Patch,
  Body,
  UseGuards,
} from '@nestjs/common';
import { SettingsService } from './settings.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // عامة — الإعدادات العامة (نسبة العمولة لعرضها)
  @Get('public')
  async getPublicSettings() {
    const settings = await this.settingsService.getSettings();
    return {
      commissionRate: settings.commissionRate,
    };
  }

  // أدمن — كل الإعدادات
  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  getAll() {
    return this.settingsService.getAll();
  }

  @Patch('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  updateMany(@Body() body: Record<string, any>) {
    // Accept either { updates: [{key,value}] } or { settings: { key: value } }
    if (Array.isArray(body.updates)) {
      return this.settingsService.updateMany(body.updates);
    }
    // Flat object like { settings: { commission_rate: "10", ... } }
    const settings = body.settings || body;
    const updates = Object.entries(settings).map(([key, value]) => ({
      key,
      value: String(value),
    }));
    return this.settingsService.updateMany(updates);
  }
}
