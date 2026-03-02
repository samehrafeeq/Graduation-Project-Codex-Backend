import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { Role } from '../common/enums/role.enum';
import { AccountStatus } from '../common/enums/account-status.enum';
import { UpdateProfileDto } from './dto/update-profile.dto';
import * as bcrypt from 'bcrypt';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  async findById(id: number): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email } });
  }

  async findByPhone(phone: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { phone } });
  }

  async create(userData: Partial<User>): Promise<User> {
    const user = this.usersRepository.create(userData);
    return this.usersRepository.save(user);
  }

  async updateProfile(userId: number, dto: UpdateProfileDto): Promise<User> {
    await this.usersRepository.update(userId, dto);
    return this.findById(userId) as Promise<User>;
  }

  async updateAvatar(userId: number, avatarPath: string): Promise<User> {
    await this.usersRepository.update(userId, { avatar: avatarPath });
    return this.findById(userId) as Promise<User>;
  }

  async updateStatus(userId: number, status: AccountStatus): Promise<User> {
    await this.usersRepository.update(userId, { status });
    return this.findById(userId) as Promise<User>;
  }

  async updatePhoneVerified(userId: number): Promise<void> {
    await this.usersRepository.update(userId, { isPhoneVerified: true });
  }

  async findAllByRole(role: Role): Promise<User[]> {
    return this.usersRepository.find({
      where: { role },
      order: { createdAt: 'DESC' },
    });
  }

  async findByRoleAndStatus(role: Role, status: AccountStatus): Promise<User[]> {
    return this.usersRepository.find({
      where: { role, status },
      order: { createdAt: 'DESC' },
    });
  }

  async countByRole(role: Role): Promise<number> {
    return this.usersRepository.count({ where: { role } });
  }

  async countByRoleAndStatus(role: Role, status: AccountStatus): Promise<number> {
    return this.usersRepository.count({ where: { role, status } });
  }

  async updateOnlineStatus(userId: number, isOnline: boolean): Promise<void> {
    const update: any = { isOnline };
    if (!isOnline) {
      update.lastSeen = new Date();
    }
    await this.usersRepository.update(userId, update);
  }

  async updateLastSeen(userId: number): Promise<void> {
    await this.usersRepository.update(userId, { lastSeen: new Date() });
  }

  async getPublicProfile(userId: number): Promise<Partial<User> | null> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
      select: ['id', 'name', 'avatar', 'country', 'city', 'bio', 'role', 'isOnline', 'lastSeen', 'createdAt'],
    });
    return user;
  }

  async findOnlineUsers(): Promise<User[]> {
    return this.usersRepository.find({
      where: { isOnline: true },
      select: ['id'],
    });
  }
}
