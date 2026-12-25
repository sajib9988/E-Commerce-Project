import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { PaymentsService } from './payments.service';

const DEFAULT_INTERVAL_MS = 5 * 60_000;
const MIN_INTERVAL_MS = 60_000;

@Processor('payment-reconciliation', { concurrency: 1 })
@Injectable()
export class PaymentReconciliationWorker
  extends WorkerHost
  implements OnModuleInit
{
  private readonly logger = new Logger(PaymentReconciliationWorker.name);

  constructor(
    private readonly payments: PaymentsService,
    @InjectQueue('payment-reconciliation') private readonly queue: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    const configuredInterval = Number(
      process.env.PAYMENT_RECONCILIATION_INTERVAL_MS ??
        DEFAULT_INTERVAL_MS,
    );
    const interval =
      Number.isFinite(configuredInterval) &&
      configuredInterval >= MIN_INTERVAL_MS
        ? configuredInterval
        : DEFAULT_INTERVAL_MS;

    await this.queue.add(
      'scan-pending-stripe-payments',
      {},
      {
        jobId: 'payment-reconciliation-repeat',
        repeat: { every: interval },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    );

    await this.queue.add(
      'scan-pending-stripe-payments',
      {},
      {
        jobId: `payment-reconciliation-start-${Date.now()}`,
        removeOnComplete: true,
      },
    );

    this.logger.log(
      `Payment reconciliation scheduled every ${interval}ms`,
    );
  }

  async process(_job: Job): Promise<void> {
    await this.payments.reconcilePendingPayments();
  }
}
