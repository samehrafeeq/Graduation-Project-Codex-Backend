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
import { PaymentMethod } from './payment-method.entity';
import { WalletTopupRequestStatus } from '../../common/enums/wallet-topup-request-status.enum';

@Entity('wallet_topup_requests')
export class WalletTopupRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column()
  paymentMethodId: number;

  @ManyToOne(() => PaymentMethod)
  @JoinColumn({ name: 'paymentMethodId' })
  paymentMethod: PaymentMethod;

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  screenshotPath: string | null;

  @Column({
    type: 'enum',
    enum: WalletTopupRequestStatus,
    default: WalletTopupRequestStatus.PENDING,
  })
  status: WalletTopupRequestStatus;

  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  @Column({ nullable: true })
  reviewedBy: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'reviewedBy' })
  reviewer: User | null;

  @Column({ type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
