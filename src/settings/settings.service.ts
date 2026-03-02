import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Setting } from './entities/setting.entity';

export interface PlatformSettings {
  commissionRate: number;       // نسبة العمولة %
  withdrawalHoldDays: number;   // أيام تعليق الرصيد
  minWithdrawalAmount: number;  // الحد الأدنى للسحب
}

const DEFAULT_SETTINGS: { key: string; value: string; description: string }[] = [
  {
    key: 'commission_rate',
    value: '10',
    description: 'نسبة عمولة المنصة من كل طلب (%)',
  },
  {
    key: 'withdrawal_hold_days',
    value: '14',
    description: 'عدد أيام تعليق الرصيد قبل إتاحته للسحب',
  },
  {
    key: 'min_withdrawal_amount',
    value: '50',
    description: 'الحد الأدنى لطلب السحب (ج.م)',
  },
];

@Injectable()
export class SettingsService implements OnModuleInit {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    @InjectRepository(Setting)
    private settingsRepository: Repository<Setting>,
  ) {}

  async onModuleInit() {
    // إنشاء الإعدادات الافتراضية إن لم تكن موجودة
    for (const def of DEFAULT_SETTINGS) {
      const exists = await this.settingsRepository.findOne({
        where: { key: def.key },
      });
      if (!exists) {
        await this.settingsRepository.save(
          this.settingsRepository.create(def),
        );
        this.logger.log(`⚙️ تم إنشاء إعداد: ${def.key} = ${def.value}`);
      }
    }
  }

  async getSettings(): Promise<PlatformSettings> {
    const all = await this.settingsRepository.find();
    const map: Record<string, string> = {};
    all.forEach((s) => (map[s.key] = s.value));

    return {
      commissionRate: parseFloat(map['commission_rate'] || '10'),
      withdrawalHoldDays: parseInt(map['withdrawal_hold_days'] || '14', 10),
      minWithdrawalAmount: parseFloat(map['min_withdrawal_amount'] || '50'),
    };
  }

  async getAll(): Promise<Setting[]> {
    return this.settingsRepository.find({ order: { key: 'ASC' } });
  }

  async update(key: string, value: string): Promise<Setting> {
    const setting = await this.settingsRepository.findOne({ where: { key } });
    if (!setting) {
      throw new Error(`الإعداد "${key}" غير موجود`);
    }
    setting.value = value;
    return this.settingsRepository.save(setting);
  }

  async updateMany(updates: { key: string; value: string }[]): Promise<Setting[]> {
    const results: Setting[] = [];
    for (const u of updates) {
      results.push(await this.update(u.key, u.value));
    }
    return results;
  }
}
