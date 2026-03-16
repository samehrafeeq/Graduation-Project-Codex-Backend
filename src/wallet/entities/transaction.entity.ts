import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Wallet } from './wallet.entity';
import { TransactionType } from '../../common/enums/transaction-type.enum';
import { WithdrawalRequestStatus } from '../../common/enums/withdrawal-request-status.enum';

@Entity('transactions')
export class Transaction {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  walletId: number;

  @ManyToOne(() => Wallet)
  @JoinColumn({ name: 'walletId' })
  wallet: Wallet;

  @Column({ type: 'enum', enum: TransactionType })
  type: TransactionType;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: number;

  @Column({ nullable: true })
  orderId: number;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  withdrawalPhone: string | null;

  @Column({
    type: 'enum',
    enum: WithdrawalRequestStatus,
    nullable: true,
  })
  withdrawalStatus: WithdrawalRequestStatus | null;

  @Column({ type: 'int', nullable: true })
  reviewedBy: number | null;

  @Column({ type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  /** تاريخ إتاحة المبلغ (بعد فترة التعليق) */
  @Column({ type: 'timestamp', nullable: true })
  availableAt: Date;

  /** هل تم نقل المبلغ من المعلق إلى المتاح */
  @Column({ default: false })
  isReleased: boolean;

  @CreateDateColumn()
  createdAt: Date;
}
