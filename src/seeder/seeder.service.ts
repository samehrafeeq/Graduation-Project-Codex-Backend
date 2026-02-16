import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../common/enums/role.enum';
import { AccountStatus } from '../common/enums/account-status.enum';
import * as bcrypt from 'bcrypt';

@Injectable()
export class SeederService implements OnModuleInit {
  private readonly logger = new Logger(SeederService.name);

  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    private configService: ConfigService,
  ) {}

  async onModuleInit() {
    await this.seedAdmin();
  }

  private async seedAdmin() {
    const email = this.configService.get<string>('ADMIN_EMAIL', 'admin@khadamati.com');
    const adminExists = await this.usersRepository.findOne({
      where: { email, role: Role.ADMIN },
    });

    if (!adminExists) {
      const password = this.configService.get<string>('ADMIN_PASSWORD', 'Admin@123456');
      const hashedPassword = await bcrypt.hash(password, 10);
      const admin = this.usersRepository.create({
        name: this.configService.get<string>('ADMIN_NAME', 'مدير النظام'),
        email,
        phone: this.configService.get<string>('ADMIN_PHONE', '0500000000'),
        password: hashedPassword,
        role: Role.ADMIN,
        status: AccountStatus.ACTIVE,
        isPhoneVerified: true,
      });
      await this.usersRepository.save(admin);
      this.logger.log(`✅ تم إنشاء حساب المدير: ${email}`);
    } else {
      this.logger.log(`ℹ️ حساب المدير موجود مسبقاً: ${email}`);
    }
  }
}
