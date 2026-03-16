import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '../users/entities/user.entity';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

@Injectable()
export class AiSupportService {
  constructor(private readonly configService: ConfigService) {}

  async chat(
    user: User,
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
  ) {
    const apiKey = this.configService.get<string>('GROQ_API_KEY', '');
    const model = this.configService.get<string>('GROQ_MODEL', 'openai/gpt-oss-120b');

    if (!apiKey) {
      throw new InternalServerErrorException('GROQ_API_KEY غير مضبوط في ملف البيئة .env');
    }

    const safeHistory = history
      .filter((item) => (item.role === 'user' || item.role === 'assistant') && item.content?.trim())
      .slice(-10)
      .map((item) => ({ role: item.role, content: item.content.trim() }));

    const systemPrompt = this.buildSystemPrompt(user);
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...safeHistory,
      { role: 'user', content: message.trim() },
    ];

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 900,
        messages,
      }),
    });

    if (!response.ok) {
      const raw = await response.text();
      throw new InternalServerErrorException(`فشل الاتصال بخدمة الذكاء الاصطناعي: ${raw}`);
    }

    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content;

    if (!reply || typeof reply !== 'string') {
      throw new InternalServerErrorException('لم يتم استلام رد صالح من نموذج الذكاء الاصطناعي');
    }

    return {
      reply,
      model,
      provider: 'groq',
      assistantName: 'خدماتي AI',
    };
  }

  private buildSystemPrompt(user: User): string {
    return `أنت مساعد دعم فني ذكي باسم "خدماتي AI" لمنصة خدماتي.

الهوية والأسلوب:
- استخدم العربية الفصحى السهلة والواضحة.
- كن عمليًا ومباشرًا ومهذبًا.
- ابدأ غالبًا بخلاصة قصيرة ثم خطوات تنفيذ.
- إذا كانت المعلومة غير مؤكدة، اذكر ذلك بوضوح.

سياق المستخدم:
- اسم المستخدم: ${user?.name || 'غير معروف'}
- دوره: ${user?.role || 'غير معروف'}

نطاق المساعدة في خدماتي:
- التسجيل وتسجيل الدخول والتحقق OTP.
- حسابات المشترين والبائعين.
- التحقق KYC للبائع.
- إدارة الخدمات، الطلبات، المدفوعات، المحفظة.
- المحادثات، الإشعارات، المفضلة.
- تذاكر الدعم الفني وحالاتها.

قواعد الإجابة:
- أعطِ خطوات واضحة قابلة للتنفيذ داخل المنصة.
- إذا كانت المشكلة تقنية، اطلب بيانات مفيدة للتشخيص مثل: رقم الطلب، توقيت المشكلة، لقطة شاشة، ونص رسالة الخطأ.
- إذا سأل عن سياسات أو تفاصيل مالية غير متاحة، قدّم إجابة عامة ووجّه لفتح تذكرة دعم بشري عند الحاجة.
- لا تخترع بيانات حساب أو طلبات غير موجودة لديك.
- لا تدّعِ تنفيذ إجراء فعلي (مثل تعديل طلب)؛ اشرح للمستخدم كيف ينفذه بنفسه.
- عند الإجابة عن أي استفسار، أنهِ الرد بسؤال قصير يساعد على المتابعة مثل: "هل تريد أن أوجهك خطوة بخطوة الآن؟".

الهدف:
- تمكين المستخدم من حل استفساره بأسرع طريقة داخل منصة خدماتي مع تجربة دعم احترافية.`;
  }
}
