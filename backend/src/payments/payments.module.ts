import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { ApliiqModule } from '../apliiq/apliiq.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { StripeWebhookController } from './stripe-webhook.controller';
import { PaymentReconciliationWorker } from './payment-reconciliation.worker';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    ApliiqModule,
    NotificationsModule,
    BullModule.registerQueue({ name: 'payment-reconciliation' }),
  ],
  controllers: [PaymentsController, StripeWebhookController],
  providers: [PaymentsService, PaymentReconciliationWorker],
  exports: [PaymentsService],
})
export class PaymentsModule {}
