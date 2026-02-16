import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as path from 'path';
import * as fs from 'fs';
import * as QRCode from 'qrcode';

@Injectable()
export class WhatsappService implements OnModuleInit {
  private readonly logger = new Logger(WhatsappService.name);
  private sock: any = null;
  private qrCodeDataUrl: string | null = null;
  private connectionStatus: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  private phoneNumber: string | null = null;

  async onModuleInit() {
    const authDir = path.join(process.cwd(), 'whatsapp-auth');
    if (fs.existsSync(authDir)) {
      const files = fs.readdirSync(authDir);
      if (files.length > 0) {
        this.logger.log('تم اكتشاف جلسة واتساب سابقة، جاري إعادة الاتصال تلقائياً...');
        try {
          await this.connect();
        } catch (error) {
          this.logger.error('فشل الاتصال التلقائي بواتساب', error);
        }
      }
    }
  }

  getStatus() {
    return {
      status: this.connectionStatus,
      phoneNumber: this.phoneNumber,
      hasQrCode: !!this.qrCodeDataUrl,
    };
  }

  getQrCode(): string | null {
    return this.qrCodeDataUrl;
  }

  async connect(): Promise<{ message: string }> {
    if (this.connectionStatus === 'connected') {
      return { message: 'واتساب متصل بالفعل' };
    }

    this.connectionStatus = 'connecting';

    try {
      // Dynamic import for ESM baileys module
      const baileys = await (new Function(
        'return import("@whiskeysockets/baileys")',
      )() as Promise<typeof import('@whiskeysockets/baileys')>);

      const makeWASocket = baileys.default;
      const { useMultiFileAuthState, DisconnectReason } = baileys;

      const authDir = path.join(process.cwd(), 'whatsapp-auth');
      if (!fs.existsSync(authDir)) {
        fs.mkdirSync(authDir, { recursive: true });
      }

      const { state, saveCreds } = await useMultiFileAuthState(authDir);

      this.sock = makeWASocket({
        auth: state,
        printQRInTerminal: true,
      });

      this.sock.ev.on('connection.update', async (update: any) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.logger.log('تم إنشاء QR Code جديد');
          try {
            this.qrCodeDataUrl = await QRCode.toDataURL(qr);
          } catch (err) {
            this.logger.error('خطأ في إنشاء QR Code', err);
          }
        }

        if (connection === 'close') {
          this.connectionStatus = 'disconnected';
          this.qrCodeDataUrl = null;
          const statusCode =
            (lastDisconnect?.error as any)?.output?.statusCode;
          const shouldReconnect =
            statusCode !== DisconnectReason.loggedOut;

          this.logger.warn(
            `اتصال واتساب مغلق. السبب: ${statusCode}. إعادة اتصال: ${shouldReconnect}`,
          );

          if (shouldReconnect) {
            setTimeout(() => this.connect(), 3000);
          } else {
            this.sock = null;
            this.phoneNumber = null;
          }
        } else if (connection === 'open') {
          this.connectionStatus = 'connected';
          this.qrCodeDataUrl = null;
          this.phoneNumber = this.sock?.user?.id?.split(':')[0] || null;
          this.logger.log(`واتساب متصل بنجاح: ${this.phoneNumber}`);
        }
      });

      this.sock.ev.on('creds.update', saveCreds);

      return { message: 'جاري الاتصال بواتساب...' };
    } catch (error) {
      this.connectionStatus = 'disconnected';
      this.logger.error('خطأ في الاتصال بواتساب', error);
      throw error;
    }
  }

  async disconnect(): Promise<{ message: string }> {
    if (this.sock) {
      await this.sock.logout();
      this.sock = null;
      this.connectionStatus = 'disconnected';
      this.qrCodeDataUrl = null;
      this.phoneNumber = null;

      // Clean auth files
      const authDir = path.join(process.cwd(), 'whatsapp-auth');
      if (fs.existsSync(authDir)) {
        fs.rmSync(authDir, { recursive: true, force: true });
      }
    }
    return { message: 'تم قطع اتصال واتساب' };
  }

  async sendMessage(phone: string, message: string): Promise<void> {
    if (this.connectionStatus !== 'connected' || !this.sock) {
      this.logger.warn(
        `واتساب غير متصل. الرسالة إلى ${phone}: ${message}`,
      );
      return;
    }

    // Format phone: الرقم يجب أن يكون بصيغة كود الدولة + الرقم بدون أصفار
    // الأرقام المخزنة تكون موحدة مسبقاً (مثل 201095024638)
    const formattedPhone = phone.replace(/[^0-9]/g, '');

    const jid = formattedPhone + '@s.whatsapp.net';

    try {
      await this.sock.sendMessage(jid, { text: message });
      this.logger.log(`تم إرسال رسالة إلى ${formattedPhone}`);
    } catch (error) {
      this.logger.error(`خطأ في إرسال رسالة إلى ${formattedPhone}`, error);
      throw error;
    }
  }
}
