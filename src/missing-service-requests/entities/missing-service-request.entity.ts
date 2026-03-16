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
import { MissingServiceRequestFoundStatus } from '../../common/enums/missing-service-request-found-status.enum';

@Entity('missing_service_requests')
export class MissingServiceRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  requesterId: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'requesterId' })
  requester: User;

  @Column({ type: 'varchar', length: 180 })
  title: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  averageBudget: string | null;

  @Column({
    type: 'enum',
    enum: MissingServiceRequestFoundStatus,
    default: MissingServiceRequestFoundStatus.PENDING,
  })
  foundStatus: MissingServiceRequestFoundStatus;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
