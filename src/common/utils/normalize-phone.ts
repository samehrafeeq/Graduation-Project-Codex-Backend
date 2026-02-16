/**
 * توحيد صيغة رقم الهاتف المصري
 *
 * يتعامل مع الأشكال التالية:
 * - 01095024638   → 201095024638
 * - +201095024638 → 201095024638
 * - 201095024638  → 201095024638
 * - 1095024638    → 201095024638
 *
 * يمكن التوسع لدول أخرى لاحقاً
 */
export function normalizePhone(phone: string): string {
  // إزالة كل شيء عدا الأرقام
  let cleaned = phone.replace(/[^\d]/g, '');

  // مصر: أرقام تبدأ بـ 0 محلياً (01x)
  if (cleaned.startsWith('0') && cleaned.length === 11) {
    // 01095024638 → 201095024638
    cleaned = '20' + cleaned.substring(1);
  }
  // رقم مصري بدون كود الدولة (1095024638) - 10 أرقام تبدأ بـ 1
  else if (cleaned.startsWith('1') && cleaned.length === 10) {
    cleaned = '20' + cleaned;
  }
  // تبدأ بـ 20 بالفعل — لا تغيير
  // أي شكل آخر — نتركه كما هو

  return cleaned;
}
