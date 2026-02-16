import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import { OtpService } from '../otp/otp.service';
import { KycService } from '../kyc/kyc.service';
import { RegisterBuyerDto } from './dto/register-buyer.dto';
import { RegisterSellerDto } from './dto/register-seller.dto';
import { LoginDto } from './dto/login.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { Role } from '../common/enums/role.enum';
import { AccountStatus } from '../common/enums/account-status.enum';
import { normalizePhone } from '../common/utils/normalize-phone';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private otpService: OtpService,
    private kycService: KycService,
  ) {}

  async registerBuyer(dto: RegisterBuyerDto) {
    // توحيد صيغة رقم الهاتف
    dto.phone = normalizePhone(dto.phone);

    // Check if email or phone already exists
    const emailExists = await this.usersService.findByEmail(dto.email);
    if (emailExists) {
      throw new ConflictException('البريد الإلكتروني مسجل بالفعل');
    }

    const phoneExists = await this.usersService.findByPhone(dto.phone);
    if (phoneExists) {
      throw new ConflictException('رقم الهاتف مسجل بالفعل');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(dto.password, 10);

    // Create buyer (active immediately)
    const user = await this.usersService.create({
      name: dto.name,
      email: dto.email,
      phone: dto.phone,
      password: hashedPassword,
      role: Role.BUYER,
      status: AccountStatus.ACTIVE,
      country: dto.country,
      city: dto.city,
      bio: dto.bio,
    });

    // Generate OTP
    await this.otpService.generate(user.id, user.phone);

    return {
      message: 'تم إنشاء الحساب بنجاح. يرجى تأكيد رقم الهاتف.',
      userId: user.id,
    };
  }

  async registerSeller(dto: RegisterSellerDto) {
    // توحيد صيغة رقم الهاتف
    dto.phone = normalizePhone(dto.phone);

    // Check if email or phone already exists
    const emailExists = await this.usersService.findByEmail(dto.email);
    if (emailExists) {
      throw new ConflictException('البريد الإلكتروني مسجل بالفعل');
    }

    const phoneExists = await this.usersService.findByPhone(dto.phone);
    if (phoneExists) {
      throw new ConflictException('رقم الهاتف مسجل بالفعل');
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(dto.password, 10);

    // Create seller (pending admin approval)
    const user = await this.usersService.create({
      name: dto.name,
      email: dto.email,
      phone: dto.phone,
      password: hashedPassword,
      role: Role.SELLER,
      status: AccountStatus.PENDING,
    });

    // Create KYC record
    await this.kycService.createForUser(user.id);

    // Generate OTP
    await this.otpService.generate(user.id, user.phone);

    return {
      message: 'تم إنشاء الحساب. يرجى إكمال خطوات التحقق.',
      userId: user.id,
    };
  }

  async submitSellerKyc(
    userId: number,
    idDocumentFront: string,
    selfieImage: string,
  ) {
    const user = await this.usersService.findById(userId);
    if (!user || user.role !== Role.SELLER) {
      throw new BadRequestException('مستخدم غير صالح');
    }

    await this.kycService.submitDocuments(userId, idDocumentFront, selfieImage);

    return {
      message: 'تم إرسال وثائق التحقق بنجاح. سيتم مراجعتها من قبل الإدارة.',
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const user = await this.usersService.findById(dto.userId);
    if (!user) {
      throw new BadRequestException('مستخدم غير موجود');
    }

    const isValid = await this.otpService.verify(dto.userId, dto.code);
    if (!isValid) {
      throw new BadRequestException('رمز التحقق غير صحيح أو منتهي الصلاحية');
    }

    // Mark phone as verified
    await this.usersService.updatePhoneVerified(dto.userId);

    return {
      message: 'تم التحقق من رقم الهاتف بنجاح',
    };
  }

  async resendOtp(userId: number) {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new BadRequestException('مستخدم غير موجود');
    }

    await this.otpService.generate(userId, user.phone);

    return {
      message: 'تم إعادة إرسال رمز التحقق',
    };
  }

  async login(dto: LoginDto) {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('بيانات الدخول غير صحيحة');
    }

    // Don't allow admin to login from user login
    if (user.role === Role.ADMIN) {
      throw new UnauthorizedException('بيانات الدخول غير صحيحة');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('بيانات الدخول غير صحيحة');
    }

    // Check account status for sellers
    if (user.role === Role.SELLER) {
      if (user.status === AccountStatus.PENDING) {
        throw new ForbiddenException('حسابك قيد المراجعة من قبل الإدارة');
      }
      if (user.status === AccountStatus.REJECTED) {
        throw new ForbiddenException('تم رفض حسابك. يرجى التواصل مع الدعم.');
      }
      if (user.status === AccountStatus.SUSPENDED) {
        throw new ForbiddenException('تم تعليق حسابك. يرجى التواصل مع الدعم.');
      }
    }

    const token = this.generateToken(user);
    const { password, ...userWithoutPassword } = user;

    return {
      token,
      user: userWithoutPassword,
    };
  }

  async adminLogin(dto: LoginDto) {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('بيانات الدخول غير صحيحة');
    }

    if (user.role !== Role.ADMIN) {
      throw new UnauthorizedException('بيانات الدخول غير صحيحة');
    }

    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('بيانات الدخول غير صحيحة');
    }

    const token = this.generateToken(user);
    const { password, ...userWithoutPassword } = user;

    return {
      token,
      user: userWithoutPassword,
    };
  }

  async getProfile(userId: number) {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new BadRequestException('مستخدم غير موجود');
    }

    const { password, ...userWithoutPassword } = user;

    // If seller, include KYC status
    if (user.role === Role.SELLER) {
      const kyc = await this.kycService.findByUserId(userId);
      return {
        ...userWithoutPassword,
        kyc: kyc
          ? {
              status: kyc.status,
              rejectionReason: kyc.rejectionReason,
              reviewedAt: kyc.reviewedAt,
            }
          : null,
      };
    }

    return userWithoutPassword;
  }

  private generateToken(user: any): string {
    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    return this.jwtService.sign(payload);
  }
}
