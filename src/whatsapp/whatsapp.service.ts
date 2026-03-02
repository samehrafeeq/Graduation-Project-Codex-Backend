import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as path from 'path';
import * as fs from 'fs';
import * as QRCode from 'qrcode';

@Injectable()
export class WhatsappService implements OnModuleInit {
  private readonly logger = new Logger(WhatsappService.name);
  private sock: any = null;
  private qrCodeDataUrl: string | null = null;
  private connectionStatus: 'disconnected' | 'connecting' | 'connected' =
    'disconnected';
  private phoneNumber: string | null = null;

  /** حماية من تشغيل عدة اتصالات متزامنة */
  private isConnecting = false;
  /** عداد محاولات إعادة الاتصال */
  private retryCount = 0;
  /** الحد الأقصى لمحاولات إعادة الاتصال */
  private readonly MAX_RETRIES = 5;
  /** مرجع للـ timeout لإلغائه عند الحاجة */
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly authDir = path.join(process.cwd(), 'whatsapp-auth');

  async onModuleInit() {
    if (fs.existsSync(this.authDir)) {
      const files = fs.readdirSync(this.authDir);
      if (files.length > 0) {
        this.logger.log(
          'تم اكتشاف جلسة واتساب سابقة، جاري إعادة الاتصال تلقائياً...',
        );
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

  /** حذف ملفات الجلسة */
  private clearAuthFiles(): void {
    if (fs.existsSync(this.authDir)) {
      fs.rmSync(this.authDir, { recursive: true, force: true });
      this.logger.log('تم حذف ملفات جلسة واتساب');
    }
  }

  /** إعادة ضبط الحالة بالكامل */
  private resetState(): void {
    this.sock = null;
    this.phoneNumber = null;
    this.qrCodeDataUrl = null;
    this.connectionStatus = 'disconnected';
    this.isConnecting = false;
  }

  async connect(): Promise<{ message: string }> {
    if (this.connectionStatus === 'connected') {
      return { message: 'واتساب متصل بالفعل' };
    }

    // منع الاتصالات المتزامنة
    if (this.isConnecting) {
      return { message: 'جاري الاتصال بواتساب بالفعل...' };
    }

    this.isConnecting = true;
    this.connectionStatus = 'connecting';

    try {
      // Dynamic import for ESM baileys module
      const baileys = await (new Function(
        'return import("@whiskeysockets/baileys")',
      )() as Promise<typeof import('@whiskeysockets/baileys')>);

      const makeWASocket = baileys.default;
      const {
        useMultiFileAuthState,
        DisconnectReason,
        fetchLatestBaileysVersion,
        Browsers,
      } = baileys;

      // جلب أحدث إصدار من واتساب لتجنب رفض الاتصال (405)
      let version: [number, number, number] | undefined;
      try {
        const versionInfo = await fetchLatestBaileysVersion();
        version = versionInfo.version;
        this.logger.log(`إصدار واتساب: ${version.join('.')}`);
      } catch (err) {
        this.logger.warn('تعذر جلب أحدث إصدار، سيتم استخدام الإصدار الافتراضي');
      }

      if (!fs.existsSync(this.authDir)) {
        fs.mkdirSync(this.authDir, { recursive: true });
      }

      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);

      this.sock = makeWASocket({
        auth: state,
        browser: Browsers.windows('Desktop'),
        ...(version ? { version } : {}),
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
          this.isConnecting = false;

          const statusCode =
            (lastDisconnect?.error as any)?.output?.statusCode;

          // أسباب تستوجب حذف الجلسة وعدم إعادة المحاولة
          const isLoggedOut = statusCode === DisconnectReason.loggedOut;
          const isBadSession = statusCode === 405;
          const isMultideviceMismatch = statusCode === 411;
          const shouldClearSession =
            isLoggedOut || isBadSession || isMultideviceMismatch;

          if (shouldClearSession) {
            this.logger.warn(
              `اتصال واتساب مغلق نهائياً. السبب: ${statusCode}. يجب إعادة مسح QR Code.`,
            );
            this.clearAuthFiles();
            this.resetState();
            return;
          }

          // إعادة الاتصال مع حد أقصى للمحاولات وتأخير تصاعدي
          this.retryCount++;
          if (this.retryCount <= this.MAX_RETRIES) {
            const delay = Math.min(3000 * this.retryCount, 30000); // 3s, 6s, 9s... حتى 30s
            this.logger.warn(
              `اتصال واتساب مغلق. السبب: ${statusCode}. إعادة محاولة ${this.retryCount}/${this.MAX_RETRIES} بعد ${delay / 1000} ثوانٍ...`,
            );
            this.reconnectTimer = setTimeout(() => this.connect(), delay);
          } else {
            this.logger.error(
              `فشل الاتصال بواتساب بعد ${this.MAX_RETRIES} محاولات. يُرجى إعادة الاتصال يدوياً من لوحة التحكم.`,
            );
            this.retryCount = 0;
            this.resetState();
          }
        } else if (connection === 'open') {
          this.connectionStatus = 'connected';
          this.qrCodeDataUrl = null;
          this.isConnecting = false;
          this.retryCount = 0; // إعادة العداد عند نجاح الاتصال
          this.phoneNumber = this.sock?.user?.id?.split(':')[0] || null;
          this.logger.log(`واتساب متصل بنجاح: ${this.phoneNumber}`);
        }
      });

      this.sock.ev.on('creds.update', saveCreds);

      return { message: 'جاري الاتصال بواتساب...' };
    } catch (error) {
      this.connectionStatus = 'disconnected';
      this.isConnecting = false;
      this.logger.error('خطأ في الاتصال بواتساب', error);
      throw error;
    }
  }

  async disconnect(): Promise<{ message: string }> {
    // إلغاء أي محاولة إعادة اتصال معلقة
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.sock) {
      try {
        await this.sock.logout();
      } catch (error) {
        this.logger.warn('خطأ أثناء تسجيل الخروج من واتساب', error);
      }
      this.clearAuthFiles();
      this.resetState();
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
