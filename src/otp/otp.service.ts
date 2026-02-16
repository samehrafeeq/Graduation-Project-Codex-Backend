import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Otp } from './entities/otp.entity';
import { WhatsappService } from '../whatsapp/whatsapp.service';

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @InjectRepository(Otp)
    private otpRepository: Repository<Otp>,
    private whatsappService: WhatsappService,
  ) {}

  async generate(userId: number, phone: string): Promise<string> {
    // Invalidate old OTPs
    await this.otpRepository.update(
      { userId, isUsed: false },
      { isUsed: true },
    );

    // Generate 6-digit code
    const code = Math.floor(100000 + Math.random() * 900000).toString();

    // Save OTP (expires in 10 minutes)
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);

    const otp = this.otpRepository.create({
      userId,
      code,
      expiresAt,
    });
    await this.otpRepository.save(otp);

    // Try to send via WhatsApp
    try {
      const message = `🔐 رمز التحقق الخاص بك في خدماتي: *${code}*\n\nصالح لمدة 10 دقائق. لا تشارك هذا الرمز مع أي شخص.`;
      await this.whatsappService.sendMessage(phone, message);
      this.logger.log(`تم إرسال OTP إلى ${phone}`);
    } catch (error) {
      this.logger.warn(`تعذر إرسال OTP عبر واتساب إلى ${phone}. الرمز: ${code}`);
    }

    return code;
  }

  async verify(userId: number, code: string): Promise<boolean> {
    const otp = await this.otpRepository.findOne({
      where: { userId, code, isUsed: false },
      order: { createdAt: 'DESC' },
    });

    if (!otp) return false;
    if (new Date() > otp.expiresAt) return false;

    // Mark as used
    await this.otpRepository.update(otp.id, { isUsed: true });
    return true;
  }
}
