import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
} from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';

@Controller('admin/whatsapp')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Get('status')
  getStatus() {
    return this.whatsappService.getStatus();
  }

  @Get('qr')
  getQrCode() {
    const qr = this.whatsappService.getQrCode();
    return { qrCode: qr };
  }

  @Post('connect')
  async connect() {
    return this.whatsappService.connect();
  }

  @Post('disconnect')
  async disconnect() {
    return this.whatsappService.disconnect();
  }

  @Post('send')
  async sendMessage(@Body() body: { phone: string; message: string }) {
    await this.whatsappService.sendMessage(body.phone, body.message);
    return { message: 'تم إرسال الرسالة بنجاح' };
  }
}
