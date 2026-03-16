import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from 'typeorm';
import { MissingServiceRequest } from './missing-service-request.entity';
import { User } from '../../users/entities/user.entity';

@Entity('missing_service_request_comments')
export class MissingServiceRequestComment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  requestId: number;

  @ManyToOne(() => MissingServiceRequest, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'requestId' })
  request: MissingServiceRequest;

  @Column()
  userId: number;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'text' })
  comment: string;

  @CreateDateColumn()
  createdAt: Date;
}
