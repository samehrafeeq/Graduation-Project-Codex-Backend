import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SupportTicket } from './entities/support-ticket.entity';
import { SupportTicketReply } from './entities/support-ticket-reply.entity';
import {
  CreateSupportTicketDto,
  CreateSupportTicketReplyDto,
  UpdateSupportTicketStatusDto,
} from './dto/support-ticket.dto';
import { Role } from '../common/enums/role.enum';
import { SupportTicketStatus } from '../common/enums/support-ticket-status.enum';
import { SupportIssueType } from '../common/enums/support-issue-type.enum';
import { User } from '../users/entities/user.entity';

@Injectable()
export class SupportTicketsService {
  constructor(
    @InjectRepository(SupportTicket)
    private readonly supportTicketsRepository: Repository<SupportTicket>,
    @InjectRepository(SupportTicketReply)
    private readonly supportTicketRepliesRepository: Repository<SupportTicketReply>,
  ) {}

  async create(userId: number, dto: CreateSupportTicketDto) {
    const ticket = this.supportTicketsRepository.create({
      userId,
      title: dto.title,
      isIssue: dto.isIssue ?? true,
      issueType: dto.issueType ?? SupportIssueType.OTHER,
      description: dto.description || null,
      status: SupportTicketStatus.IN_REVIEW,
    });

    return this.supportTicketsRepository.save(ticket);
  }

  async getMyTickets(userId: number) {
    const tickets = await this.supportTicketsRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });

    const ticketsWithReplies = await Promise.all(
      tickets.map(async (ticket) => {
        const replies = await this.supportTicketRepliesRepository.find({
          where: { ticketId: ticket.id },
          relations: { user: true },
          order: { createdAt: 'ASC' },
        });

        return {
          ...ticket,
          replies: replies.map((reply) => ({
            ...reply,
            user: reply.user ? this.sanitizeUser(reply.user) : null,
          })),
        };
      }),
    );

    return ticketsWithReplies;
  }

  async getAdminTickets(status?: SupportTicketStatus) {
    const where = status ? { status } : {};
    const tickets = await this.supportTicketsRepository.find({
      where,
      relations: { user: true, resolver: true },
      order: { createdAt: 'DESC' },
    });

    const ticketsWithReplies = await Promise.all(
      tickets.map(async (ticket) => {
        const replies = await this.supportTicketRepliesRepository.find({
          where: { ticketId: ticket.id },
          relations: { user: true },
          order: { createdAt: 'ASC' },
        });

        return {
          ...ticket,
          user: ticket.user ? this.sanitizeUser(ticket.user) : null,
          resolver: ticket.resolver ? this.sanitizeUser(ticket.resolver) : null,
          replies: replies.map((reply) => ({
            ...reply,
            user: reply.user ? this.sanitizeUser(reply.user) : null,
          })),
        };
      }),
    );

    return ticketsWithReplies;
  }

  async getTicketById(ticketId: number, currentUser: User) {
    const ticket = await this.supportTicketsRepository.findOne({
      where: { id: ticketId },
      relations: { user: true, resolver: true },
    });

    if (!ticket) {
      throw new NotFoundException('تذكرة الدعم غير موجودة');
    }

    const isOwner = ticket.userId === currentUser.id;
    const isAdmin = currentUser.role === Role.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException('غير مصرح لك بعرض هذه التذكرة');
    }

    const replies = await this.supportTicketRepliesRepository.find({
      where: { ticketId: ticket.id },
      relations: { user: true },
      order: { createdAt: 'ASC' },
    });

    return {
      ...ticket,
      user: ticket.user ? this.sanitizeUser(ticket.user) : null,
      resolver: ticket.resolver ? this.sanitizeUser(ticket.resolver) : null,
      replies: replies.map((reply) => ({
        ...reply,
        user: reply.user ? this.sanitizeUser(reply.user) : null,
      })),
    };
  }

  async addReply(
    ticketId: number,
    dto: CreateSupportTicketReplyDto,
    currentUser: User,
    imagePath?: string,
  ) {
    const ticket = await this.supportTicketsRepository.findOne({ where: { id: ticketId } });

    if (!ticket) {
      throw new NotFoundException('تذكرة الدعم غير موجودة');
    }

    const isOwner = ticket.userId === currentUser.id;
    const isAdmin = currentUser.role === Role.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException('غير مصرح لك بالرد على هذه التذكرة');
    }

    const reply = this.supportTicketRepliesRepository.create({
      ticketId,
      userId: currentUser.id,
      message: dto.message,
      imagePath: imagePath || null,
    });

    await this.supportTicketRepliesRepository.save(reply);

    if (isAdmin && ticket.status === SupportTicketStatus.RESOLVED) {
      ticket.status = SupportTicketStatus.IN_REVIEW;
      ticket.resolvedBy = null;
      ticket.resolvedAt = null;
      await this.supportTicketsRepository.save(ticket);
    }

    return this.getTicketById(ticketId, currentUser);
  }

  async updateStatus(ticketId: number, dto: UpdateSupportTicketStatusDto, adminId: number) {
    const ticket = await this.supportTicketsRepository.findOne({ where: { id: ticketId } });

    if (!ticket) {
      throw new NotFoundException('تذكرة الدعم غير موجودة');
    }

    ticket.status = dto.status;
    if (dto.adminResponse !== undefined) {
      ticket.adminResponse = dto.adminResponse;
    }

    if (dto.status === SupportTicketStatus.RESOLVED) {
      ticket.resolvedBy = adminId;
      ticket.resolvedAt = new Date();
    } else {
      ticket.resolvedBy = null;
      ticket.resolvedAt = null;
    }

    return this.supportTicketsRepository.save(ticket);
  }

  private sanitizeUser(user: User) {
    const { password, ...safeUser } = user;
    return safeUser;
  }
}
