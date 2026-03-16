import { Module, Logger } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ScheduleModule } from '@nestjs/schedule';
import { join } from 'path';
import * as mysql from 'mysql2/promise';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { KycModule } from './kyc/kyc.module';
import { OtpModule } from './otp/otp.module';
import { AdminModule } from './admin/admin.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { SeederModule } from './seeder/seeder.module';
import { CategoriesModule } from './categories/categories.module';
import { ServicesModule } from './services/services.module';
import { OrdersModule } from './orders/orders.module';
import { ReviewsModule } from './reviews/reviews.module';
import { WalletModule } from './wallet/wallet.module';
import { SettingsModule } from './settings/settings.module';
import { ChatModule } from './chat/chat.module';
import { NotificationsModule } from './notifications/notifications.module';
import { FavoritesModule } from './favorites/favorites.module';
import { SupportTicketsModule } from './support-tickets/support-tickets.module';
import { AiSupportModule } from './ai-support/ai-support.module';
import { MissingServiceRequestsModule } from './missing-service-requests/missing-service-requests.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const logger = new Logger('DatabaseInit');
        const host = configService.get<string>('DB_HOST', 'localhost');
        const port = configService.get<number>('DB_PORT', 3306);
        const username = configService.get<string>('DB_USERNAME', 'root');
        const password = configService.get<string>('DB_PASSWORD', '');
        const database = configService.get<string>('DB_DATABASE', 'khadamati');
        const isDev = configService.get<string>('NODE_ENV', 'development') !== 'production';

        // إنشاء قاعدة البيانات تلقائياً إذا لم تكن موجودة
        try {
          const connection = await mysql.createConnection({ host, port, user: username, password });
          await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
          await connection.end();
          logger.log(`✅ قاعدة البيانات "${database}" جاهزة`);
        } catch (err) {
          logger.error(`❌ فشل إنشاء/التحقق من قاعدة البيانات: ${err.message}`);
        }

        return {
          type: 'mysql',
          host,
          port,
          username,
          password,
          database,
          entities: [join(__dirname, '**', '*.entity.{ts,js}')],
          // التطوير: مزامنة تلقائية — الإنتاج: تشغيل migrations فقط
          synchronize: isDev,
          migrationsRun: !isDev,
          migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
          logging: isDev ? ['error', 'warn', 'schema'] : ['error'],
        };
      },
      inject: [ConfigService],
    }),
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'uploads'),
      serveRoot: '/uploads',
    }),
    AuthModule,
    UsersModule,
    KycModule,
    OtpModule,
    AdminModule,
    WhatsappModule,
    SeederModule,
    SettingsModule,
    CategoriesModule,
    ServicesModule,
    OrdersModule,
    ReviewsModule,
    WalletModule,
    ChatModule,
    NotificationsModule,
    FavoritesModule,
    SupportTicketsModule,
    AiSupportModule,
    MissingServiceRequestsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
