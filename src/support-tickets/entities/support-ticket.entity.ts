import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { SupportTicketStatus } from '../../common/enums/support-ticket-status.enum';
import { SupportIssueType } from '../../common/enums/support-issue-type.enum';

@Entity('support_tickets')
export class SupportTicket {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ length: 150 })
  title: string;

  @Column({ default: true })
  isIssue: boolean;

  @Column({ type: 'enum', enum: SupportIssueType, default: SupportIssueType.OTHER })
  issueType: SupportIssueType;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: SupportTicketStatus, default: SupportTicketStatus.IN_REVIEW })
  status: SupportTicketStatus;

  @Column({ type: 'text', nullable: true })
  adminResponse: string | null;

  @Column({ nullable: true })
  resolvedBy: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'resolvedBy' })
  resolver: User;

  @Column({ type: 'timestamp', nullable: true })
  resolvedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
