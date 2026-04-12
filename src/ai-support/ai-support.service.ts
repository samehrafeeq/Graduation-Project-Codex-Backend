import {
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../common/enums/role.enum';
import { Service } from '../services/entities/service.entity';
import { ServiceStatus } from '../common/enums/service-status.enum';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../common/enums/order-status.enum';
import { Wallet } from '../wallet/entities/wallet.entity';
import { Favorite } from '../favorites/entities/favorite.entity';
import { Category } from '../categories/entities/category.entity';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface SellerServiceOption {
  id: number;
  title: string;
  status: string;
  price: number;
  totalOrders: number;
  category: string | null;
}

interface AiStructuredPayload {
  type: string;
  headline: string;
  metrics?: Array<{ label: string; value: string }>;
  bullets?: string[];
  recommendations?: Array<{ title: string; subtitle?: string; note?: string }>;
  actions?: string[];
}

type AiIntent =
  | 'seller_wallet_summary'
  | 'seller_services_summary'
  | 'seller_service_diagnosis'
  | 'seller_market_advice'
  | 'seller_service_draft'
  | 'buyer_recommend_services'
  | 'general';

const PLATFORM_CURRENCY = {
  code: 'EGP',
  labelAr: 'الجنيه المصري',
  shortAr: 'ج.م',
};

@Injectable()
export class AiSupportService {
  private readonly logger = new Logger(AiSupportService.name);

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(Service)
    private readonly servicesRepo: Repository<Service>,
    @InjectRepository(Order)
    private readonly ordersRepo: Repository<Order>,
    @InjectRepository(Wallet)
    private readonly walletsRepo: Repository<Wallet>,
    @InjectRepository(Favorite)
    private readonly favoritesRepo: Repository<Favorite>,
    @InjectRepository(Category)
    private readonly categoriesRepo: Repository<Category>,
  ) {}

  async chat(
    user: User,
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
  ) {
    const normalizedMessage = this.normalizeDigits(message).trim();
    const intent = this.detectIntent(user.role, normalizedMessage);
    const contextData = await this.buildContext(user, intent, normalizedMessage);

    const requiresServiceSelection =
      user.role === Role.SELLER &&
      (
        intent === 'seller_service_diagnosis' ||
        intent === 'seller_market_advice' ||
        intent === 'seller_service_draft'
      ) &&
      !!contextData?.diagnosis?.requiresServiceSelection;

    const structured = this.buildStructuredPayload(intent, contextData);

    if (requiresServiceSelection) {
      return this.buildFallbackResponse(user, intent, contextData, 'selection-required', structured);
    }

    const apiKey = this.configService.get<string>('GROQ_API_KEY', '');
    const model = this.configService.get<string>('GROQ_MODEL', 'openai/gpt-oss-120b');

    if (!apiKey) {
      return this.buildFallbackResponse(user, intent, contextData, 'local-fallback', structured);
    }

    const safeHistory = history
      .filter((item) => (item.role === 'user' || item.role === 'assistant') && item.content?.trim())
      .slice(-10)
      .map((item) => ({ role: item.role, content: item.content.trim() }));

    const systemPrompt = this.buildSystemPrompt(user, intent, contextData);
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...safeHistory,
      { role: 'user', content: normalizedMessage },
    ];

    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.25,
          max_tokens: 950,
          messages,
        }),
      });

      if (!response.ok) {
        const raw = await response.text();
        this.logger.warn(`Groq failure: ${raw}`);
        return this.buildFallbackResponse(user, intent, contextData, model, structured);
      }

      const data = await response.json();
      const reply = data?.choices?.[0]?.message?.content;

      if (!reply || typeof reply !== 'string') {
        return this.buildFallbackResponse(user, intent, contextData, model, structured);
      }

      return {
        reply,
        model,
        provider: 'groq',
        assistantName: 'خدماتي AI',
        intent,
        contextHint: contextData?.summary || null,
        requiresServiceSelection: !!contextData?.diagnosis?.requiresServiceSelection,
        serviceOptions: contextData?.diagnosis?.serviceOptions || [],
        structured,
      };
    } catch (error: any) {
      this.logger.warn(`AI chat failed, using fallback: ${error?.message || error}`);
      return this.buildFallbackResponse(user, intent, contextData, model, structured);
    }
  }

  private buildSystemPrompt(user: User, intent: AiIntent, contextData: any): string {
    const safeContext = JSON.stringify(contextData, null, 2);

    return `أنت مساعد أعمال ذكي باسم "خدماتي AI" داخل منصة خدماتي.

النية المكتشفة:
- intent: ${intent}

بيانات سياق موثوقة (من قاعدة البيانات مباشرة):
${safeContext}

الهوية والأسلوب:
- استخدم العربية الفصحى السهلة والواضحة.
- كن عمليًا ومباشرًا ومهذبًا.
- ابدأ بخلاصة سريعة، ثم أسباب رقمية، ثم خطة تنفيذ.
- إذا كانت المعلومة غير مؤكدة، اذكر ذلك بوضوح.

سياق المستخدم:
- اسم المستخدم: ${user?.name || 'غير معروف'}
- دوره: ${user?.role || 'غير معروف'}

قواعد الإجابة:
- استخدم فقط البيانات الموثوقة أعلاه، ولا تخترع أرقامًا.
- العملة الرسمية داخل المنصة دائمًا هي ${PLATFORM_CURRENCY.labelAr} (${PLATFORM_CURRENCY.shortAr}) برمز ${PLATFORM_CURRENCY.code}.
- عند ذكر أي سعر أو رصيد أو ميزانية استخدم ${PLATFORM_CURRENCY.shortAr} فقط، ولا تستخدم $ أو أي عملة أخرى.
- إذا كانت النية "seller_service_diagnosis" أو "seller_market_advice":
  1) اشرح لماذا الخدمة لا تباع بناءً على أرقام الخدمة والسوق.
  2) اقترح أين الأفضل بيعها (الفئة/الشريحة/المدن أو الدول إن توفرت).
  3) اعرض خطة تحسين خلال 7 أيام بخطوات يومية قصيرة.
- إذا كانت النية "seller_wallet_summary": فسّر الرصيد المتاح/المعلق وما الإجراء لزيادته.
- إذا كانت النية "buyer_recommend_services": رشّح 3-5 خدمات مع سبب واضح لكل خدمة وسعرها.
- إذا كانت النية "seller_service_draft":
  1) قدّم 3 عناوين مقترحة للخدمة.
  2) قدّم وصفًا محسّنًا جاهزًا للنشر.
  3) اقترح تسعير 3 باقات (اقتصادية/قياسية/مميزة).
- لا تدّعِ تنفيذ إجراء فعلي (مثل تعديل طلب)؛ اشرح خطوات التنفيذ للمستخدم.
- اختم بسؤال متابعة عملي.

الهدف:
- تمكين المستخدم من قرار أسرع ومبيعات أعلى وتجربة دعم احترافية.`;
  }

  private detectIntent(role: Role, message: string): AiIntent {
    const m = message.toLowerCase();

    if (role === Role.SELLER) {
      if (/(حسن|حسّن|طور|طوّر|صيغ|صياغة|عنوان جديد|وصف جديد|تسعير|باقات|draft)/i.test(m)) {
        return 'seller_service_draft';
      }
      if (/(رصيد|محفظ|سحب|ارباح|أرباح|balance|wallet)/i.test(m)) {
        return 'seller_wallet_summary';
      }
      if (/(خدماتي|خدمتي|ملخص خدمات|service list|my services)/i.test(m)) {
        return 'seller_services_summary';
      }
      if (/(افضل|أفضل).*(مكان|اماكن|أماكن|اسواق|أسواق|جمهور|فئ|category|market)/i.test(m)) {
        return 'seller_market_advice';
      }
      if (/(لماذا|ليش|سبب|حلل|تحليل).*(لا تباع|ما بتتباع|مبيعات|بيع|selling|service)/i.test(m)) {
        return 'seller_service_diagnosis';
      }
      return 'seller_service_diagnosis';
    }

    if (role === Role.BUYER) {
      if (/(اقترح|رشح|ترشيح|recommend|suggest|خدمة|خدمات|ميزانية|budget|شراء)/i.test(m)) {
        return 'buyer_recommend_services';
      }
    }

    return 'general';
  }

  private async buildContext(user: User, intent: AiIntent, message: string): Promise<any> {
    const baseProfile = {
      platformCurrency: PLATFORM_CURRENCY,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        status: user.status,
        country: user.country,
        city: user.city,
        createdAt: user.createdAt,
      },
    };

    if (user.role === Role.SELLER) {
      if (intent === 'seller_wallet_summary') {
        const wallet = await this.getWalletSnapshot(user.id);
        return {
          ...baseProfile,
          summary: 'seller_wallet_snapshot',
          wallet,
        };
      }

      if (intent === 'seller_services_summary') {
        const services = await this.getSellerServicesSnapshot(user.id);
        return {
          ...baseProfile,
          summary: 'seller_services_snapshot',
          services,
        };
      }

      if (intent === 'seller_service_diagnosis' || intent === 'seller_market_advice') {
        const diagnosis = await this.getSellerServiceDiagnosisSnapshot(user.id, message);
        return {
          ...baseProfile,
          summary: 'seller_service_diagnosis',
          diagnosis,
        };
      }

      if (intent === 'seller_service_draft') {
        const draft = await this.getSellerServiceDraftSnapshot(user.id, message);
        return {
          ...baseProfile,
          summary: 'seller_service_draft',
          diagnosis: {
            requiresServiceSelection: !!draft?.requiresServiceSelection,
            serviceOptions: draft?.serviceOptions || [],
          },
          draft,
        };
      }
    }

    if (user.role === Role.BUYER && intent === 'buyer_recommend_services') {
      const recommendations = await this.getBuyerRecommendationsSnapshot(user.id, message);
      return {
        ...baseProfile,
        summary: 'buyer_recommendations',
        recommendations,
      };
    }

    const wallet = await this.getWalletSnapshot(user.id);
    return {
      ...baseProfile,
      summary: 'generic_profile_snapshot',
      wallet,
    };
  }

  private async getWalletSnapshot(userId: number) {
    const wallet = await this.walletsRepo.findOne({ where: { userId } });
    return {
      availableBalance: this.toNumber(wallet?.availableBalance),
      pendingBalance: this.toNumber(wallet?.pendingBalance),
      totalEarnings: this.toNumber(wallet?.totalEarnings),
      totalWithdrawn: this.toNumber(wallet?.totalWithdrawn),
    };
  }

  private async getSellerServicesSnapshot(userId: number) {
    const services = await this.servicesRepo.find({
      where: { sellerId: userId },
      relations: ['category'],
      order: { createdAt: 'DESC' },
      take: 100,
    });

    const counts = {
      total: services.length,
      active: services.filter((s) => s.status === ServiceStatus.ACTIVE && s.isActive).length,
      pending: services.filter((s) => s.status === ServiceStatus.PENDING_REVIEW).length,
      rejected: services.filter((s) => s.status === ServiceStatus.REJECTED).length,
      inactive: services.filter((s) => !s.isActive || s.status === ServiceStatus.INACTIVE).length,
    };

    const topByOrders = [...services]
      .sort((a, b) => this.toNumber(b.totalOrders) - this.toNumber(a.totalOrders))
      .slice(0, 5)
      .map((s) => ({
        id: s.id,
        title: s.title,
        status: s.status,
        price: this.toEffectivePrice(s),
        totalOrders: this.toNumber(s.totalOrders),
        averageRating: this.toNumber(s.averageRating),
        category: s.category?.name || null,
      }));

    const weakServices = services
      .filter((s) => s.status === ServiceStatus.ACTIVE && this.toNumber(s.totalOrders) === 0)
      .slice(0, 5)
      .map((s) => ({
        id: s.id,
        title: s.title,
        price: this.toEffectivePrice(s),
        deliveryDays: s.deliveryDays,
        averageRating: this.toNumber(s.averageRating),
      }));

    return {
      counts,
      topByOrders,
      weakServices,
    };
  }

  private async getSellerServiceDiagnosisSnapshot(userId: number, message: string) {
    const sellerServices = await this.servicesRepo.find({
      where: { sellerId: userId },
      relations: ['category'],
      order: { createdAt: 'DESC' },
      take: 300,
    });

    if (!sellerServices.length) {
      return {
        hasService: false,
        message: 'لا توجد خدمات لديك حاليًا لتحليلها.',
      };
    }

    const serviceOptions = sellerServices.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.status,
      price: this.toEffectivePrice(s),
      totalOrders: this.toNumber(s.totalOrders),
      category: s.category?.name || null,
    }));

    const requestedServiceId = this.extractServiceId(message);

    if (!requestedServiceId) {
      return {
        hasService: false,
        requiresServiceSelection: true,
        message: 'يرجى اختيار الخدمة أولًا قبل بدء التحليل.',
        serviceOptions,
      };
    }

    const targetService = sellerServices.find((s) => s.id === requestedServiceId) || null;

    if (!targetService) {
      return {
        hasService: false,
        requiresServiceSelection: true,
        invalidServiceId: requestedServiceId,
        message: 'رقم الخدمة غير صحيح. اختر خدمة من القائمة التالية.',
        serviceOptions,
      };
    }

    const peerServices = await this.servicesRepo.find({
      where: {
        categoryId: targetService.categoryId,
        status: ServiceStatus.ACTIVE,
        isActive: true,
      },
      take: 120,
      order: { createdAt: 'DESC' },
    });

    const peerPrices = peerServices.map((s) => this.toEffectivePrice(s)).filter((n) => n > 0);
    const peerDeliveryDays = peerServices.map((s) => s.deliveryDays).filter((n) => n > 0);
    const peerRating = peerServices.map((s) => this.toNumber(s.averageRating)).filter((n) => n > 0);

    const medianPrice = this.median(peerPrices);
    const avgDelivery = this.average(peerDeliveryDays);
    const avgRating = this.average(peerRating);
    const servicePrice = this.toEffectivePrice(targetService);
    const impressions = this.toNumber(targetService.funnelImpressions);
    const detailViews = this.toNumber(targetService.funnelDetailViews);
    const chatStarts = this.toNumber(targetService.funnelChatStarts);
    const orderStarts = this.toNumber(targetService.funnelOrderStarts);
    const viewRate = impressions > 0 ? (detailViews / impressions) * 100 : 0;
    const chatRate = detailViews > 0 ? (chatStarts / detailViews) * 100 : 0;
    const orderStartRate = chatStarts > 0 ? (orderStarts / chatStarts) * 100 : 0;
    const finalOrderRate = orderStarts > 0 ? (this.toNumber(targetService.totalOrders) / orderStarts) * 100 : 0;

    const reasons: Array<{
      reason: string;
      evidence: string;
      action: string;
      priority: 'high' | 'medium' | 'low';
    }> = [];

    if (targetService.status !== ServiceStatus.ACTIVE || !targetService.isActive) {
      reasons.push({
        reason: 'الخدمة غير ظاهرة للجمهور بشكل كامل',
        evidence: `الحالة الحالية: ${targetService.status} / isActive=${targetService.isActive}`,
        action: 'تأكد من تفعيل الخدمة ومراجعة أسباب الرفض ثم أعد النشر بعد التعديل.',
        priority: 'high',
      });
    }

    if (impressions > 80 && detailViews <= 10) {
      reasons.push({
        reason: 'الظهور مرتفع لكن نسبة فتح الخدمة منخفضة',
        evidence: `الظهور: ${impressions} مقابل زيارات صفحة: ${detailViews} (CTR تقريبي ${viewRate.toFixed(1)}%)`,
        action: 'حسّن صورة الغلاف والعنوان لإبراز الفائدة خلال أول ثانيتين من المشاهدة.',
        priority: 'high',
      });
    }

    if (detailViews >= 20 && chatStarts === 0) {
      reasons.push({
        reason: 'العملاء يزورون الصفحة لكن لا يبدأون محادثة',
        evidence: `زيارات الصفحة: ${detailViews} مع بدء محادثات: ${chatStarts}`,
        action: 'أضف فقرة واضحة "ماذا ستحصل عليه؟" مع أمثلة نتائج فعلية وCTA واضح للتواصل.',
        priority: 'high',
      });
    }

    if (chatStarts > 0 && orderStarts === 0) {
      reasons.push({
        reason: 'هناك محادثات لكن لا تتحول لبدء طلب',
        evidence: `محادثات: ${chatStarts} مع بدء طلبات: ${orderStarts} (تحويل ${orderStartRate.toFixed(1)}%)`,
        action: 'استخدم عرض افتتاحي واضح (نطاق + سعر + وقت تسليم) داخل أول رسالة بعد الاستفسار.',
        priority: 'high',
      });
    }

    if (orderStarts > 0 && this.toNumber(targetService.totalOrders) === 0) {
      reasons.push({
        reason: 'تبدأ الطلبات لكن لا تكتمل بنجاح',
        evidence: `بدء طلبات: ${orderStarts} مقابل طلبات مكتملة: ${this.toNumber(targetService.totalOrders)} (إكمال ${finalOrderRate.toFixed(1)}%)`,
        action: 'راجع التسعير النهائي والإضافات وتعليمات الطلب لتقليل التردد قبل الإتمام.',
        priority: 'medium',
      });
    }

    if (targetService.title.trim().length < 20) {
      reasons.push({
        reason: 'العنوان قصير وغير جذاب في البحث',
        evidence: `طول العنوان: ${targetService.title.trim().length} حرف`,
        action: 'استخدم عنوانًا يتضمن النتيجة النهائية + الفئة + نقطة تميز.',
        priority: 'medium',
      });
    }

    if ((targetService.description || '').trim().length < 160) {
      reasons.push({
        reason: 'الوصف لا يجيب على أسئلة المشتري قبل الشراء',
        evidence: `طول الوصف: ${(targetService.description || '').trim().length} حرف`,
        action: 'أضف تفاصيل المخرجات، عدد التعديلات، وقت التسليم، وما لا يشمله العرض.',
        priority: 'high',
      });
    }

    if (!targetService.image) {
      reasons.push({
        reason: 'عدم وجود صورة عرض يقلل معدل النقر',
        evidence: 'لا توجد صورة رئيسية للخدمة',
        action: 'أضف صورة غلاف واضحة تعرض نتيجة الخدمة بصيغة قبل/بعد إن أمكن.',
        priority: 'medium',
      });
    }

    if (medianPrice > 0 && servicePrice > medianPrice * 1.3) {
      reasons.push({
        reason: 'السعر أعلى من متوسط السوق لنفس الفئة',
        evidence: `سعرك: ${servicePrice} ج.م مقابل وسيط سوق تقريبي: ${medianPrice.toFixed(2)} ج.م`,
        action: 'قدّم باقة دخول بسعر أقرب للسوق، واترك الباقة الأعلى للخدمات المتقدمة.',
        priority: 'high',
      });
    }

    if (medianPrice > 0 && servicePrice < medianPrice * 0.6) {
      reasons.push({
        reason: 'السعر منخفض جدًا وقد يضعف الثقة في الجودة',
        evidence: `سعرك: ${servicePrice} ج.م مقابل وسيط سوق تقريبي: ${medianPrice.toFixed(2)} ج.م`,
        action: 'ارفع السعر تدريجيًا مع توضيح قيمة الخدمة وما يميزك.',
        priority: 'medium',
      });
    }

    if (avgDelivery > 0 && targetService.deliveryDays > avgDelivery + 2) {
      reasons.push({
        reason: 'مدة التسليم أطول من السوق',
        evidence: `تسليمك: ${targetService.deliveryDays} يوم مقابل متوسط تقريبي: ${avgDelivery.toFixed(1)} يوم`,
        action: 'أضف باقة تسليم أسرع أو قلل مدة التسليم للطلبات الصغيرة.',
        priority: 'medium',
      });
    }

    if (this.toNumber(targetService.totalOrders) === 0 && this.daysSince(targetService.createdAt) > 14) {
      reasons.push({
        reason: 'الخدمة منشورة منذ فترة دون أي طلب',
        evidence: `الأيام منذ النشر: ${this.daysSince(targetService.createdAt)} يوم`,
        action: 'حدّث العنوان والصورة والوصف وأضف مثال عمل حديث ثم أعد تنشيط الخدمة.',
        priority: 'high',
      });
    }

    if (this.toNumber(targetService.totalReviews) >= 3 && this.toNumber(targetService.averageRating) < 4) {
      reasons.push({
        reason: 'تقييم الخدمة أقل من المعتاد في المنصة',
        evidence: `تقييمك: ${this.toNumber(targetService.averageRating).toFixed(1)} من 5`,
        action: 'حلل تعليقات العملاء السابقة وعدّل نطاق الخدمة لتجنب التوقعات الزائدة.',
        priority: 'high',
      });
    }

    if (reasons.length === 0) {
      reasons.push({
        reason: 'الخدمة مقبولة بنيويًا لكن تحتاج تحسين عرض وتسويق',
        evidence: 'لا توجد مشكلة حرجة واضحة في البيانات الأساسية.',
        action: 'جرّب اختبار A/B للعنوان والسعر خلال أسبوع وراقب التغير في الطلبات.',
        priority: 'medium',
      });
    }

    const marketInsights = await this.getMarketInsightsByCategory(targetService.categoryId);
    const sevenDayPlan = this.buildSevenDayPlan(reasons);

    return {
      hasService: true,
      requiresServiceSelection: false,
      serviceOptions,
      service: {
        id: targetService.id,
        title: targetService.title,
        category: targetService.category?.name || null,
        status: targetService.status,
        isActive: targetService.isActive,
        price: servicePrice,
        deliveryDays: targetService.deliveryDays,
        totalOrders: this.toNumber(targetService.totalOrders),
        totalReviews: this.toNumber(targetService.totalReviews),
        averageRating: this.toNumber(targetService.averageRating),
        funnelImpressions: impressions,
        funnelDetailViews: detailViews,
        funnelChatStarts: chatStarts,
        funnelOrderStarts: orderStarts,
        createdAt: targetService.createdAt,
      },
      benchmarks: {
        marketMedianPrice: medianPrice,
        marketAverageDeliveryDays: avgDelivery,
        marketAverageRating: avgRating,
        peerServicesCount: peerServices.length,
        viewRate: +viewRate.toFixed(2),
        chatRate: +chatRate.toFixed(2),
        orderStartRate: +orderStartRate.toFixed(2),
        finalOrderRate: +finalOrderRate.toFixed(2),
      },
      reasons,
      marketInsights,
      sevenDayPlan,
    };
  }

  private async getMarketInsightsByCategory(categoryId: number) {
    const statuses = [OrderStatus.COMPLETED, OrderStatus.DELIVERED, OrderStatus.IN_PROGRESS];

    const topCities = await this.ordersRepo
      .createQueryBuilder('o')
      .innerJoin('o.service', 'service')
      .innerJoin('o.buyer', 'buyer')
      .select('buyer.city', 'city')
      .addSelect('COUNT(o.id)', 'orders')
      .where('service.categoryId = :categoryId', { categoryId })
      .andWhere('o.status IN (:...statuses)', { statuses })
      .andWhere("buyer.city IS NOT NULL AND buyer.city <> ''")
      .groupBy('buyer.city')
      .orderBy('orders', 'DESC')
      .limit(5)
      .getRawMany();

    const topCountries = await this.ordersRepo
      .createQueryBuilder('o')
      .innerJoin('o.service', 'service')
      .innerJoin('o.buyer', 'buyer')
      .select('buyer.country', 'country')
      .addSelect('COUNT(o.id)', 'orders')
      .where('service.categoryId = :categoryId', { categoryId })
      .andWhere('o.status IN (:...statuses)', { statuses })
      .andWhere("buyer.country IS NOT NULL AND buyer.country <> ''")
      .groupBy('buyer.country')
      .orderBy('orders', 'DESC')
      .limit(5)
      .getRawMany();

    return {
      topCities: topCities.map((c) => ({ city: c.city, orders: Number(c.orders) || 0 })),
      topCountries: topCountries.map((c) => ({ country: c.country, orders: Number(c.orders) || 0 })),
    };
  }

  private buildSevenDayPlan(
    reasons: Array<{ reason: string; action: string; priority: 'high' | 'medium' | 'low' }>,
  ) {
    const topReasons = [...reasons]
      .sort((a, b) => this.priorityWeight(b.priority) - this.priorityWeight(a.priority))
      .slice(0, 3);

    const plan = [
      'اليوم 1: راجع عنوان الخدمة والصورة ووعد القيمة خلال أول 50 كلمة.',
      'اليوم 2: حسّن الوصف بإضافة المخرجات الدقيقة وما لا يشمله العرض.',
      'اليوم 3: اضبط السعر أو أضف باقة دخول للمشترين الجدد.',
      'اليوم 4: قلّل مدة التسليم أو أضف خيار تسليم سريع.',
      'اليوم 5: أضف أمثلة أعمال حديثة ورسالة ترحيب جاهزة للمحادثات.',
      'اليوم 6: حدّث الخدمة في وقت الذروة للفئة المستهدفة.',
      'اليوم 7: قارن النتائج (رسائل/طلبات) قبل وبعد التعديل وسجّل الأفضل.',
    ];

    return {
      focus: topReasons.map((r) => ({ reason: r.reason, action: r.action })),
      steps: plan,
    };
  }

  private async getBuyerRecommendationsSnapshot(userId: number, message: string) {
    const budget = this.extractBudget(message);
    const categories = await this.categoriesRepo.find({
      where: { isActive: true },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
      take: 100,
    });

    const requestedCategory = this.extractRequestedCategory(message, categories);

    const buyerOrders = await this.ordersRepo.find({
      where: { buyerId: userId },
      relations: ['service'],
      order: { createdAt: 'DESC' },
      take: 80,
    });

    const buyerFavorites = await this.favoritesRepo.find({
      where: { userId },
      relations: ['service'],
      order: { createdAt: 'DESC' },
      take: 80,
    });

    const preferredCategoryScore = new Map<number, number>();
    for (const o of buyerOrders) {
      if (o.service?.categoryId) {
        preferredCategoryScore.set(
          o.service.categoryId,
          (preferredCategoryScore.get(o.service.categoryId) || 0) + 3,
        );
      }
    }
    for (const f of buyerFavorites) {
      if (f.service?.categoryId) {
        preferredCategoryScore.set(
          f.service.categoryId,
          (preferredCategoryScore.get(f.service.categoryId) || 0) + 2,
        );
      }
    }

    const candidates = await this.servicesRepo.find({
      where: { status: ServiceStatus.ACTIVE, isActive: true },
      relations: ['category', 'seller'],
      order: { totalOrders: 'DESC', createdAt: 'DESC' },
      take: 240,
    });

    const ranked = candidates
      .filter((s) => s.sellerId !== userId)
      .map((service) => {
        const effectivePrice = this.toEffectivePrice(service);
        let score = 0;
        const reasons: string[] = [];

        if (requestedCategory && service.categoryId === requestedCategory.id) {
          score += 45;
          reasons.push(`مطابقة للفئة المطلوبة (${requestedCategory.name})`);
        }

        const prefScore = preferredCategoryScore.get(service.categoryId) || 0;
        if (prefScore > 0) {
          score += Math.min(30, prefScore * 4);
          reasons.push('متوافق مع اهتماماتك السابقة');
        }

        if (budget && budget > 0) {
          if (effectivePrice <= budget) {
            score += 24;
            reasons.push('ضمن ميزانيتك');
          } else {
            const over = (effectivePrice - budget) / budget;
            if (over <= 0.2) {
              score += 8;
              reasons.push('أعلى قليلًا من ميزانيتك');
            } else {
              score -= 12;
            }
          }
        }

        score += Math.min(28, this.toNumber(service.totalOrders) * 0.7);
        score += Math.min(20, this.toNumber(service.averageRating) * 4);

        if (service.deliveryDays <= 3) {
          score += 4;
          reasons.push('تسليم سريع نسبيًا');
        }

        return {
          service,
          score,
          effectivePrice,
          reasons: reasons.slice(0, 3),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((item) => ({
        id: item.service.id,
        title: item.service.title,
        category: item.service.category?.name || null,
        sellerName: item.service.seller?.name || 'بائع',
        price: item.effectivePrice,
        deliveryDays: item.service.deliveryDays,
        averageRating: this.toNumber(item.service.averageRating),
        totalOrders: this.toNumber(item.service.totalOrders),
        reasons: item.reasons,
      }));

    return {
      budget,
      requestedCategory: requestedCategory?.name || null,
      recommendations: ranked,
      buyerActivity: {
        previousOrders: buyerOrders.length,
        favoritesCount: buyerFavorites.length,
      },
    };
  }

  private async getSellerServiceDraftSnapshot(userId: number, message: string) {
    const diagnosis = await this.getSellerServiceDiagnosisSnapshot(userId, message);

    if (!diagnosis?.hasService) {
      return {
        hasService: false,
        requiresServiceSelection: !!diagnosis?.requiresServiceSelection,
        serviceOptions: diagnosis?.serviceOptions || [],
      };
    }

    const service = diagnosis?.service;
    if (!service) {
      return {
        hasService: false,
        requiresServiceSelection: true,
        serviceOptions: diagnosis?.serviceOptions || [],
      };
    }

    const medianPrice = this.toNumber(diagnosis?.benchmarks?.marketMedianPrice);
    const basePrice = this.toNumber(service?.price);
    const normalizedBase = basePrice > 0 ? basePrice : medianPrice || 100;

    const draftTitles = this.buildDraftTitles(service.title || 'خدمة احترافية', service.category || 'الخدمة');
    const draftDescription = this.buildDraftDescription(service.title || 'الخدمة', service.deliveryDays || 3);
    const pricingDraft = this.buildPricingDraft(normalizedBase, medianPrice);

    return {
      hasService: true,
      requiresServiceSelection: false,
      serviceOptions: diagnosis?.serviceOptions || [],
      service,
      pricingDraft,
      draftTitles,
      draftDescription,
    };
  }

  private buildDraftTitles(currentTitle: string, category: string): string[] {
    return [
      `${currentTitle} باحترافية وتسليم سريع`,
      `${category} بنتيجة عملية واضحة مع تعديلات مرنة`,
      `${category} بجودة عالية وسعر مناسب للشركات والأفراد`,
    ];
  }

  private buildDraftDescription(title: string, deliveryDays: number): string {
    return [
      `هل تبحث عن ${title} بنتيجة واضحة وقابلة للتنفيذ؟`,
      '',
      'ماذا ستحصل عليه:',
      '- تنفيذ احترافي وفق متطلباتك بدقة.',
      '- تحديثات منتظمة حتى التسليم النهائي.',
      '- تعديلات مرنة لضمان رضاك.',
      '',
      `مدة التسليم الأساسية: ${deliveryDays} يوم.`,
      'يمكن إضافة خيارات تسليم أسرع حسب الباقة.',
      '',
      'قبل البدء: أرسل تفاصيل هدفك والجمهور المستهدف ونمط النتيجة المطلوبة.',
    ].join('\n');
  }

  private buildPricingDraft(basePrice: number, marketMedianPrice: number) {
    const anchor = marketMedianPrice > 0 ? marketMedianPrice : basePrice;
    const economy = Math.max(50, Math.round(anchor * 0.85));
    const standard = Math.max(economy + 25, Math.round(anchor));
    const premium = Math.max(standard + 40, Math.round(anchor * 1.3));

    return [
      {
        name: 'الباقة الاقتصادية',
        price: economy,
        deliveryDays: 4,
        details: 'مناسبة كبداية سريعة مع نطاق أساسي.',
      },
      {
        name: 'الباقة القياسية',
        price: standard,
        deliveryDays: 3,
        details: 'أفضل توازن بين السعر والجودة ومع تعديلات إضافية.',
      },
      {
        name: 'الباقة المميزة',
        price: premium,
        deliveryDays: 2,
        details: 'لأولوية أعلى ونتيجة موسعة ودعم أسرع.',
      },
    ];
  }

  private buildStructuredPayload(intent: AiIntent, contextData: any): AiStructuredPayload | null {
    if (intent === 'seller_wallet_summary') {
      const wallet = contextData?.wallet;
      return {
        type: 'seller_wallet_summary',
        headline: 'ملخص المحفظة',
        metrics: [
          { label: 'المتاح', value: `${this.toNumber(wallet?.availableBalance).toFixed(2)} ج.م` },
          { label: 'المعلق', value: `${this.toNumber(wallet?.pendingBalance).toFixed(2)} ج.م` },
          { label: 'إجمالي الأرباح', value: `${this.toNumber(wallet?.totalEarnings).toFixed(2)} ج.م` },
          { label: 'إجمالي المسحوبات', value: `${this.toNumber(wallet?.totalWithdrawn).toFixed(2)} ج.م` },
        ],
        actions: ['ركّز على إنهاء الطلبات المعلقة لزيادة المتاح.', 'راجع طلبات السحب المرفوضة لتفادي التأخير.'],
      };
    }

    if (intent === 'seller_services_summary') {
      const counts = contextData?.services?.counts || {};
      return {
        type: 'seller_services_summary',
        headline: 'ملخص الخدمات',
        metrics: [
          { label: 'إجمالي الخدمات', value: `${this.toNumber(counts.total)}` },
          { label: 'الخدمات النشطة', value: `${this.toNumber(counts.active)}` },
          { label: 'قيد المراجعة', value: `${this.toNumber(counts.pending)}` },
          { label: 'المرفوضة', value: `${this.toNumber(counts.rejected)}` },
        ],
      };
    }

    if (intent === 'seller_service_diagnosis' || intent === 'seller_market_advice') {
      const diagnosis = contextData?.diagnosis;
      if (!diagnosis?.hasService || diagnosis?.requiresServiceSelection) return null;

      return {
        type: intent,
        headline: `تحليل الخدمة: ${diagnosis.service?.title || ''}`,
        metrics: [
          { label: 'السعر', value: `${this.toNumber(diagnosis.service?.price).toFixed(2)} ج.م` },
          { label: 'الطلبات', value: `${this.toNumber(diagnosis.service?.totalOrders)}` },
          { label: 'زيارات الصفحة', value: `${this.toNumber(diagnosis.service?.funnelDetailViews)}` },
          { label: 'بدء محادثة', value: `${this.toNumber(diagnosis.service?.funnelChatStarts)}` },
        ],
        bullets: (diagnosis.reasons || []).slice(0, 4).map((r: any) => `${r.reason}: ${r.evidence}`),
        recommendations: [
          ...((diagnosis.marketInsights?.topCities || []).slice(0, 3).map((c: any) => ({
            title: `مدينة مقترحة: ${c.city}`,
            subtitle: `عدد طلبات تقريبي: ${c.orders}`,
          })) || []),
          ...((diagnosis.marketInsights?.topCountries || []).slice(0, 2).map((c: any) => ({
            title: `دولة مقترحة: ${c.country}`,
            subtitle: `عدد طلبات تقريبي: ${c.orders}`,
          })) || []),
        ],
        actions: (diagnosis.sevenDayPlan?.steps || []).slice(0, 4),
      };
    }

    if (intent === 'seller_service_draft') {
      const draft = contextData?.draft;
      if (!draft?.hasService || draft?.requiresServiceSelection) return null;

      const packageLines = (draft.pricingDraft || []).map(
        (p: any) => `${p.name}: ${this.toNumber(p.price).toFixed(0)} ج.م - ${p.deliveryDays} يوم`,
      );

      return {
        type: 'seller_service_draft',
        headline: `مسودة تحسين للخدمة: ${draft.service?.title || ''}`,
        bullets: [
          'عناوين مقترحة:',
          ...(draft.draftTitles || []).map((t: string, i: number) => `${i + 1}) ${t}`),
          'تسعير مقترح:',
          ...packageLines,
        ],
        actions: ['اختر عنوانًا واحدًا وابدأ به لمدة 7 أيام.', 'اعتمد الباقة القياسية كباقة افتراضية.', 'حدّث الوصف ثم راقب التحويلات يوميًا.'],
      };
    }

    if (intent === 'buyer_recommend_services') {
      const recs = contextData?.recommendations?.recommendations || [];
      return {
        type: 'buyer_recommend_services',
        headline: 'أفضل الترشيحات لك',
        recommendations: recs.map((r: any) => ({
          title: `${r.title} - ${this.toNumber(r.price).toFixed(2)} ج.م`,
          subtitle: `تسليم ${r.deliveryDays} يوم | تقييم ${this.toNumber(r.averageRating).toFixed(1)}`,
          note: (r.reasons || []).join('، '),
        })),
      };
    }

    return null;
  }

  private buildFallbackResponse(
    user: User,
    intent: AiIntent,
    contextData: any,
    model: string,
    structured?: AiStructuredPayload | null,
  ) {
    const reply = this.formatFallbackReply(user, intent, contextData);
    return {
      reply,
      model,
      provider: 'local',
      assistantName: 'خدماتي AI',
      intent,
      contextHint: contextData?.summary || null,
      requiresServiceSelection: !!contextData?.diagnosis?.requiresServiceSelection,
      serviceOptions: contextData?.diagnosis?.serviceOptions || [],
      structured: structured || this.buildStructuredPayload(intent, contextData),
    };
  }

  private formatFallbackReply(user: User, intent: AiIntent, contextData: any): string {
    if (intent === 'seller_wallet_summary') {
      const wallet = contextData?.wallet;
      return [
        `مرحبًا ${user.name}، هذا ملخص محفظتك الآن:`,
        `- الرصيد المتاح: ${this.toNumber(wallet?.availableBalance).toFixed(2)} ج.م`,
        `- الرصيد المعلق: ${this.toNumber(wallet?.pendingBalance).toFixed(2)} ج.م`,
        `- إجمالي الأرباح: ${this.toNumber(wallet?.totalEarnings).toFixed(2)} ج.م`,
        `- إجمالي المسحوبات: ${this.toNumber(wallet?.totalWithdrawn).toFixed(2)} ج.م`,
        '',
        'نصيحة سريعة: لزيادة الرصيد المتاح بسرعة، ركّز على إنهاء الطلبات المعلقة ورفع جودة التسليم لزيادة الطلبات المتكررة.',
        'هل تريد مني الآن تحليل أقوى خدمة عندك مقابل أضعف خدمة؟',
      ].join('\n');
    }

    if (intent === 'seller_services_summary') {
      const services = contextData?.services;
      return [
        `مرحبًا ${user.name}، هذا ملخص خدماتك:`,
        `- إجمالي الخدمات: ${this.toNumber(services?.counts?.total)}`,
        `- نشطة: ${this.toNumber(services?.counts?.active)}`,
        `- قيد المراجعة: ${this.toNumber(services?.counts?.pending)}`,
        `- مرفوضة: ${this.toNumber(services?.counts?.rejected)}`,
        '',
        'لو رغبت، أستطيع الآن تحليل خدمة محددة ومعرفة لماذا لا تباع مع خطة 7 أيام لتحسينها.',
      ].join('\n');
    }

    if (intent === 'seller_service_diagnosis' || intent === 'seller_market_advice') {
      const diagnosis = contextData?.diagnosis;
      if (diagnosis?.requiresServiceSelection) {
        const serviceOptions: SellerServiceOption[] = diagnosis.serviceOptions || [];
        const servicesLines = serviceOptions.map(
          (s, idx) => `${idx + 1}) #${s.id} - ${s.title} (${s.price.toFixed(2)} ج.م) [${s.status}]`,
        );

        return [
          `مرحبًا ${user.name}، قبل بدء التحليل اختر الخدمة التي تريد الاستفسار عنها أولًا.`,
          'هذه كل خدماتك الحالية:',
          ...servicesLines,
          '',
          'أرسل رقم الخدمة فقط (مثال: 125) أو اخترها من القائمة في الواجهة، وبعدها أبدأ التحليل مباشرة.',
        ].join('\n');
      }

      if (!diagnosis?.hasService) {
        return 'لا أستطيع تحليل المبيعات الآن لأنه لا توجد خدمة متاحة لديك للتحليل. أضف خدمة أولًا ثم اطلب التحليل.';
      }

      const topReasons = (diagnosis.reasons || []).slice(0, 3);
      const cities = (diagnosis.marketInsights?.topCities || [])
        .slice(0, 3)
        .map((c: any) => `${c.city} (${c.orders})`)
        .join('، ');
      const countries = (diagnosis.marketInsights?.topCountries || [])
        .slice(0, 3)
        .map((c: any) => `${c.country} (${c.orders})`)
        .join('، ');

      return [
        `تم تحليل الخدمة: ${diagnosis.service.title}`,
        `- السعر الحالي: ${this.toNumber(diagnosis.service.price).toFixed(2)} ج.م`,
        `- الطلبات: ${this.toNumber(diagnosis.service.totalOrders)}`,
        `- التقييم: ${this.toNumber(diagnosis.service.averageRating).toFixed(1)} / 5`,
        '',
        'أهم أسباب ضعف البيع:',
        ...topReasons.map((r: any, idx: number) => `${idx + 1}) ${r.reason} — ${r.evidence}`),
        '',
        'أفضل الأسواق المقترحة حسب بيانات الطلب:',
        `- مدن: ${cities || 'لا توجد بيانات كافية بعد'}`,
        `- دول: ${countries || 'لا توجد بيانات كافية بعد'}`,
        '',
        `إجراء فوري مقترح: ${topReasons[0]?.action || 'حسّن العنوان والوصف والسعر ثم راقب الطلبات أسبوعًا.'}`,
        'هل تريد أن أجهز لك نسخة عنوان ووصف جديدة للخدمة الآن؟',
      ].join('\n');
    }

    if (intent === 'buyer_recommend_services') {
      const recs = contextData?.recommendations?.recommendations || [];
      if (!recs.length) {
        return 'لا توجد توصيات قوية الآن. حدّد لي الفئة والميزانية (مثل: تصميم شعار بميزانية 300) وسأقترح لك أفضل الخيارات.';
      }

      return [
        `مرحبًا ${user.name}، هذه أفضل ترشيحاتي لك الآن:`,
        ...recs.map(
          (r: any, idx: number) =>
            `${idx + 1}) ${r.title} — ${this.toNumber(r.price).toFixed(2)} ج.م — تسليم ${r.deliveryDays} يوم — سبب: ${(r.reasons || []).join('، ')}`,
        ),
        '',
        'إذا أردت، أستطيع ترشيح نسخة أرخص أو نسخة أسرع تسليمًا حسب أولويتك.',
      ].join('\n');
    }

    if (intent === 'seller_service_draft') {
      const draft = contextData?.draft;
      if (draft?.requiresServiceSelection) {
        const serviceOptions: SellerServiceOption[] = draft.serviceOptions || [];
        const servicesLines = serviceOptions.map(
          (s, idx) => `${idx + 1}) #${s.id} - ${s.title} (${s.price.toFixed(2)} ج.م)`,
        );

        return [
          `مرحبًا ${user.name}، قبل تجهيز مسودة التحسين اختر الخدمة أولًا.`,
          ...servicesLines,
          'أرسل رقم الخدمة فقط أو اخترها من القائمة.',
        ].join('\n');
      }

      if (!draft?.hasService) {
        return 'لا أستطيع تجهيز مسودة الآن لعدم وجود خدمة محددة.';
      }

      const packages = (draft.pricingDraft || []).map(
        (p: any) => `- ${p.name}: ${this.toNumber(p.price).toFixed(0)} ج.م (${p.deliveryDays} يوم)`,
      );

      return [
        `هذه مسودة تحسين لخدمة: ${draft.service?.title || ''}`,
        '',
        'عناوين مقترحة:',
        ...(draft.draftTitles || []).map((t: string, i: number) => `${i + 1}) ${t}`),
        '',
        'تسعير مقترح:',
        ...packages,
        '',
        'إذا أردت، أرسل لي "اعتمد العنوان 2" وسأجهز لك نسخة وصف نهائية عليه.',
      ].join('\n');
    }

    return `مرحبًا ${user.name}، أنا جاهز لمساعدتك بناءً على بيانات حسابك الفعلية. اكتب طلبك بشكل مباشر مثل: "حلل لماذا خدمتي لا تباع" أو "اقترح لي خدمات بميزانية 300".`;
  }

  private extractServiceId(text: string): number | null {
    const normalized = this.normalizeDigits(text);
    const m = normalized.match(/(?:خدمة|الخدمة|service|رقم|id)\s*#?\s*(\d{1,10})/i);
    if (!m) return null;
    const id = Number(m[1]);
    return Number.isFinite(id) ? id : null;
  }

  private extractBudget(text: string): number | null {
    const normalized = this.normalizeDigits(text);
    const m = normalized.match(/(?:ميزانية|budget|بحدود|حتى|اقل من|أقل من|within)\s*(\d{2,8})/i);
    if (!m) return null;
    const value = Number(m[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    return value;
  }

  private extractRequestedCategory(text: string, categories: Category[]): Category | null {
    const normalized = text.toLowerCase();
    return categories.find((c) => normalized.includes((c.name || '').toLowerCase())) || null;
  }

  private normalizeDigits(value: string): string {
    const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
    const easternArabicIndic = '۰۱۲۳۴۵۶۷۸۹';
    let output = value;
    for (let i = 0; i < 10; i += 1) {
      output = output.replace(new RegExp(arabicIndic[i], 'g'), String(i));
      output = output.replace(new RegExp(easternArabicIndic[i], 'g'), String(i));
    }
    return output;
  }

  private toEffectivePrice(service: Service): number {
    const now = Date.now();
    const discountStillActive =
      service.discountPrice !== null &&
      service.discountPrice !== undefined &&
      service.discountEndsAt !== null &&
      service.discountEndsAt !== undefined &&
      new Date(service.discountEndsAt).getTime() > now;

    return discountStillActive
      ? this.toNumber(service.discountPrice)
      : this.toNumber(service.price);
  }

  private toNumber(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private average(values: number[]): number {
    if (!values.length) return 0;
    return values.reduce((acc, v) => acc + v, 0) / values.length;
  }

  private median(values: number[]): number {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 0) {
      return (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return sorted[mid];
  }

  private daysSince(date: Date | null | undefined): number {
    if (!date) return 0;
    const diff = Date.now() - new Date(date).getTime();
    return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
  }

  private priorityWeight(priority: 'high' | 'medium' | 'low'): number {
    if (priority === 'high') return 3;
    if (priority === 'medium') return 2;
    return 1;
  }
}
