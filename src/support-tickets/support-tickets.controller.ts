import {
  Body,
  Controller,
  Get,
  UploadedFile,
  UseInterceptors,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { SupportTicketsService } from './support-tickets.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import {
  CreateSupportTicketDto,
  CreateSupportTicketReplyDto,
  UpdateSupportTicketStatusDto,
} from './dto/support-ticket.dto';
import { SupportTicketStatus } from '../common/enums/support-ticket-status.enum';

const supportReplyImageStorage = diskStorage({
  destination: './uploads/support',
  filename: (req, file, callback) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    callback(null, `support-reply-${uniqueSuffix}${extname(file.originalname)}`);
  },
});

@Controller('support-tickets')
@UseGuards(JwtAuthGuard)
export class SupportTicketsController {
  constructor(private readonly supportTicketsService: SupportTicketsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER, Role.SELLER)
  createTicket(@CurrentUser() user: User, @Body() dto: CreateSupportTicketDto) {
    return this.supportTicketsService.create(user.id, dto);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.BUYER, Role.SELLER)
  getMyTickets(@CurrentUser() user: User) {
    return this.supportTicketsService.getMyTickets(user.id);
  }

  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  getAdminTickets(@Query('status') status?: SupportTicketStatus) {
    return this.supportTicketsService.getAdminTickets(status);
  }

  @Get(':id')
  getTicketById(
    @Param('id', ParseIntPipe) ticketId: number,
    @CurrentUser() user: User,
  ) {
    return this.supportTicketsService.getTicketById(ticketId, user);
  }

  @Post(':id/replies')
  @UseInterceptors(FileInterceptor('image', { storage: supportReplyImageStorage }))
  addReply(
    @Param('id', ParseIntPipe) ticketId: number,
    @Body() dto: CreateSupportTicketReplyDto,
    @CurrentUser() user: User,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    const imagePath = image ? `/uploads/support/${image.filename}` : undefined;
    return this.supportTicketsService.addReply(ticketId, dto, user, imagePath);
  }

  @Patch('admin/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  updateStatus(
    @Param('id', ParseIntPipe) ticketId: number,
    @Body() dto: UpdateSupportTicketStatusDto,
    @CurrentUser() user: User,
  ) {
    return this.supportTicketsService.updateStatus(ticketId, dto, user.id);
  }
}
