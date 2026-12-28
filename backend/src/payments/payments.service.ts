
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client';
import {
  PaymentAttemptStatus,
  PaymentStatus,
  OrderStatus,
} from '../../generated/prisma/enums';
import Stripe from 'stripe';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';

// Keep a one-minute buffer above Stripe's 30-minute minimum expiry.
const CHECKOUT_SESSION_TTL_SECONDS = 31 * 60;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly stripe: Stripe;
  private readonly frontendUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {
    const secretKey = config.get<string>('STRIPE_SECRET_KEY');
    const frontendUrl = config.get<string>('FRONTEND_URL');

    if (!secretKey || !frontendUrl) {
      throw new Error('STRIPE_SECRET_KEY and FRONTEND_URL are required');
    }

    this.stripe = new Stripe(secretKey);
    this.frontendUrl = frontendUrl.replace(/\/$/, '');
  }

  // USD-style, two-decimal currency only.
  // Never use JS float for money math.
  private toMinorUnits(amount: Prisma.Decimal): number {
    const minor = amount.mul(100);

    if (!minor.isInteger()) {
      throw new BadRequestException(
        'Order total has invalid currency precision',
      );
    }

    const value = minor.toNumber();

    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new BadRequestException('Order total is invalid');
    }

    return value;
  }

  async createCheckoutSession(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      include: {
        items: true,
        stockReservation: {
          select: {
            status: true,
            expiresAt: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    if (order.paymentStatus === PaymentStatus.PAID) {
      throw new BadRequestException('Order is already paid');
    }

    if (order.status !== OrderStatus.PENDING_PAYMENT) {
      throw new BadRequestException('Order is not awaiting payment');
    }

    if (
      !order.stockReservation ||
      order.stockReservation.status !== 'RESERVED'
    ) {
      throw new ConflictException(
        'The stock reservation has expired. Create a new order to continue.',
      );
    }

    if (!order.items.length) {
      throw new BadRequestException('Cannot pay for an empty order');
    }

    // Reuse an existing open session on retries.
    const currentAttempt = await this.prisma.paymentAttempt.findFirst({
      where: {
        orderId: order.id,
        status: PaymentAttemptStatus.CREATED,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (currentAttempt?.stripeCheckoutSessionId) {
      let currentSession: Stripe.Checkout.Session;

      try {
        currentSession = await this.stripe.checkout.sessions.retrieve(
          currentAttempt.stripeCheckoutSessionId,
        );
      } catch (error: unknown) {
        this.logger.error(
          'Stripe existing Checkout Session retrieval failed',
          error instanceof Error ? error.stack : String(error),
        );

        throw new ServiceUnavailableException(
          'Could not confirm the existing payment session. Please retry shortly.',
        );
      }

      if (
        currentSession.status === 'open' &&
        currentSession.client_secret
      ) {
        if (currentSession.expires_at) {
          const existingExpiry = new Date(
            currentSession.expires_at * 1000,
          );

          const [, reservationSync] = await this.prisma.$transaction([
            this.prisma.paymentAttempt.updateMany({
              where: {
                id: currentAttempt.id,
                status: PaymentAttemptStatus.CREATED,
              },
              data: {
                checkoutExpiresAt: existingExpiry,
              },
            }),
            this.prisma.stockReservation.updateMany({
              where: {
                orderId: order.id,
                status: 'RESERVED',
              },
              data: {
                expiresAt: existingExpiry,
              },
            }),
          ]);

          if (reservationSync.count !== 1) {
            throw new ConflictException(
              'Stock reservation is no longer active; contact support before paying.',
            );
          }
        }

        return {
          clientSecret: currentSession.client_secret,
          orderId: order.id,
        };
      }

      if (currentSession.status === 'complete') {
        throw new ConflictException(
          'Payment is processing. Wait for the payment confirmation before retrying.',
        );
      }

      await this.prisma.paymentAttempt.updateMany({
        where: {
          id: currentAttempt.id,
          status: PaymentAttemptStatus.CREATED,
        },
        data: {
          status: PaymentAttemptStatus.CANCELLED,
        },
      });
    }

    // Lock the order row so simultaneous requests reuse one attempt.
    const checkoutExpiresAt = new Date(
      Date.now() + CHECKOUT_SESSION_TTL_SECONDS * 1000,
    );

    const attempt = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "orders"
        WHERE "id" = ${order.id}
        FOR UPDATE
      `;

      const reservation = await tx.stockReservation.findUnique({
        where: { orderId: order.id },
      });

      if (!reservation || reservation.status !== 'RESERVED') {
        throw new ConflictException(
          'The stock reservation has expired. Create a new order to continue.',
        );
      }

      if (reservation.expiresAt <= new Date()) {
        throw new ConflictException(
          'The stock reservation has expired. Create a new order to continue.',
        );
      }

      const active = await tx.paymentAttempt.findFirst({
        where: {
          orderId: order.id,
          status: PaymentAttemptStatus.CREATED,
        },
        orderBy: { createdAt: 'desc' },
      });

      if (active) {
        const stableExpiry =
          active.checkoutExpiresAt ?? checkoutExpiresAt;

        if (!active.checkoutExpiresAt) {
          await tx.paymentAttempt.update({
            where: { id: active.id },
            data: {
              checkoutExpiresAt: stableExpiry,
            },
          });
        }

        const extended = await tx.stockReservation.updateMany({
          where: {
            id: reservation.id,
            status: 'RESERVED',
            expiresAt: { gt: new Date() },
          },
          data: {
            expiresAt: stableExpiry,
          },
        });

        if (extended.count !== 1) {
          throw new ConflictException(
            'Stock reservation expired while starting payment',
          );
        }

        return {
          ...active,
          checkoutExpiresAt: stableExpiry,
        };
      }

      const extended = await tx.stockReservation.updateMany({
        where: {
          id: reservation.id,
          status: 'RESERVED',
          expiresAt: { gt: new Date() },
        },
        data: {
          expiresAt: checkoutExpiresAt,
        },
      });

      if (extended.count !== 1) {
        throw new ConflictException(
          'Stock reservation expired while starting payment',
        );
      }

      return tx.paymentAttempt.create({
        data: {
          orderId: order.id,
          provider: 'STRIPE',
          status: PaymentAttemptStatus.CREATED,
          amount: order.totalAmount,
          currency: order.currency.toLowerCase(),
          checkoutExpiresAt,
        },
      });
    });

    const sessionExpiresAt =
      attempt.checkoutExpiresAt ?? checkoutExpiresAt;

    try {
      const amount = this.toMinorUnits(order.totalAmount);

      const session = await this.stripe.checkout.sessions.create(
        {
          ui_mode: 'elements',
          mode: 'payment',
          expires_at: Math.floor(
            sessionExpiresAt.getTime() / 1000,
          ),
          line_items: [
            {
              price_data: {
                currency: order.currency.toLowerCase(),
                product_data: {
                  name: `Order ${order.orderNumber}`,
                  description: `Payment for order ${order.orderNumber}`,
                },
                unit_amount: amount,
              },
              quantity: 1,
            },
          ],
          client_reference_id: order.id,
          metadata: {
            orderId: order.id,
            paymentAttemptId: attempt.id,
          },
          return_url: `${this.frontendUrl}/account/orders?payment=processing&session_id={CHECKOUT_SESSION_ID}`,
        },
        {
          idempotencyKey: `checkout-attempt:${attempt.id}`,
        },
      );

      if (!session.client_secret) {
        throw new Error(
          'Stripe did not return a Checkout Session client secret',
        );
      }

      await this.prisma.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          stripeCheckoutSessionId: session.id,
        },
      });

      return {
        clientSecret: session.client_secret,
        orderId: order.id,
      };
    } catch (error: unknown) {
      this.logger.error(
        'Stripe Checkout creation failed',
        error instanceof Error ? error.stack : String(error),
      );

      // Keep the attempt CREATED because Stripe's response may be ambiguous.
      throw new ServiceUnavailableException(
        'Could not confirm Stripe Checkout creation. Please retry the same order.',
      );
    }
  }

  async expireCheckoutSessionsForOrder(
    orderId: string,
  ): Promise<void> {
    const attempts = await this.prisma.paymentAttempt.findMany({
      where: {
        orderId,
        status: PaymentAttemptStatus.CREATED,
        stripeCheckoutSessionId: { not: null },
      },
      select: {
        id: true,
        stripeCheckoutSessionId: true,
      },
    });

    for (const attempt of attempts) {
      if (!attempt.stripeCheckoutSessionId) continue;

      let session: Stripe.Checkout.Session;

      try {
        session = await this.stripe.checkout.sessions.retrieve(
          attempt.stripeCheckoutSessionId,
        );
      } catch {
        throw new ServiceUnavailableException(
          'Could not verify the current Stripe session; order was not cancelled.',
        );
      }

      if (session.status === 'complete') {
        throw new ConflictException(
          'Payment has already completed or is processing; the order cannot be cancelled.',
        );
      }

      if (session.status === 'open') {
        try {
          await this.stripe.checkout.sessions.expire(session.id);
        } catch {
          throw new ServiceUnavailableException(
            'Could not expire the Stripe Checkout Session; order was not cancelled.',
          );
        }
      }

      await this.prisma.paymentAttempt.updateMany({
        where: {
          id: attempt.id,
          status: PaymentAttemptStatus.CREATED,
        },
        data: {
          status: PaymentAttemptStatus.CANCELLED,
        },
      });
    }
  }

  async handleCheckoutCompleted(
    session: Stripe.Checkout.Session,
    eventId: string,
  ) {
    const orderId = session.metadata?.orderId;
    const attemptId = session.metadata?.paymentAttemptId;

    if (
      !orderId ||
      !attemptId ||
      session.payment_status !== 'paid'
    ) {
      throw new BadRequestException(
        'Checkout session is not a paid, linked session',
      );
    }

    let confirmation: {
      email: string;
      orderNumber: string;
      customerName?: string | null;
      totalAmount: string;
      currency: string;
    } | null = null;

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "orders"
        WHERE "id" = ${orderId}
        FOR UPDATE
      `;

      const eventClaim = await tx.stripeWebhookEvent.createMany({
        data: [
          {
            id: eventId,
            type: 'checkout.session.completed',
          },
        ],
        skipDuplicates: true,
      });

      if (eventClaim.count === 0) return;

      const attempt = await tx.paymentAttempt.findFirst({
        where: {
          id: attemptId,
          orderId,
          stripeCheckoutSessionId: session.id,
        },
        include: {
          order: true,
        },
      });

      if (!attempt) {
        throw new BadRequestException(
          'Matching payment attempt not found',
        );
      }

      const expectedAmount = this.toMinorUnits(attempt.amount);

      if (
        session.amount_total !== expectedAmount ||
        session.currency?.toLowerCase() !==
          attempt.currency.toLowerCase() ||
        attempt.order.totalAmount.toString() !==
          attempt.amount.toString() ||
        attempt.order.currency.toLowerCase() !==
          attempt.currency.toLowerCase()
      ) {
        throw new BadRequestException(
          'Stripe amount or currency mismatch',
        );
      }

      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id;

      if (attempt.order.paymentStatus === PaymentStatus.PAID) {
        if (attempt.status !== PaymentAttemptStatus.SUCCEEDED) {
          await tx.paymentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: PaymentAttemptStatus.SUCCEEDED,
              paidAt: new Date(),
              stripePaymentIntentId:
                paymentIntentId ?? undefined,
              requiresManualReview: true,
              reviewReason: 'LATE_DUPLICATE_CAPTURE',
            },
          });
        }

        return;
      }

      const reservation = await tx.stockReservation.findUnique({
        where: { orderId },
      });

      if (
        !reservation ||
        reservation.status !== 'RESERVED' ||
        attempt.order.status === OrderStatus.CANCELLED
      ) {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: PaymentAttemptStatus.SUCCEEDED,
            paidAt: new Date(),
            stripePaymentIntentId:
              paymentIntentId ?? undefined,
            requiresManualReview: true,
            reviewReason:
              'LATE_PAYMENT_AFTER_RESERVATION_RELEASE',
          },
        });

        await tx.order.update({
          where: { id: orderId },
          data: {
            paymentStatus: PaymentStatus.PAID,
            paidAt: new Date(),
          },
        });

        return;
      }

      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: PaymentAttemptStatus.SUCCEEDED,
          paidAt: new Date(),
          stripePaymentIntentId:
            paymentIntentId ?? undefined,
        },
      });

      await tx.order.update({
        where: { id: orderId },
        data: {
          paymentStatus: PaymentStatus.PAID,
          status: OrderStatus.PROCESSING,
          paidAt: new Date(),
        },
      });

      await tx.stockReservation.updateMany({
        where: {
          orderId,
          status: 'RESERVED',
        },
        data: {
          status: 'COMMITTED',
          committedAt: new Date(),
        },
      });

      await tx.couponRedemption.updateMany({
        where: {
          orderId,
          status: 'RESERVED',
        },
        data: {
          status: 'REDEEMED',
          redeemedAt: new Date(),
        },
      });

      await tx.fulfillment.upsert({
        where: {
          orderId_provider: {
            orderId,
            provider: 'APLIIQ',
          },
        },
        create: {
          orderId,
          provider: 'APLIIQ',
          submissionStatus: 'QUEUED',
        },
        update: {},
      });

      confirmation = {
        email: attempt.order.customerEmail,
        orderNumber: attempt.order.orderNumber,
        customerName: attempt.order.customerName,
        totalAmount: attempt.amount.toString(),
        currency: attempt.currency,
      };
    });

    if (confirmation) {
      await this.notifications.orderConfirmed(confirmation);
    }
  }

  async handleCheckoutFailed(
    session: Stripe.Checkout.Session,
    eventId: string,
  ) {
    const attemptId = session.metadata?.paymentAttemptId;
    const orderId = session.metadata?.orderId;

    if (!attemptId || !orderId) return;

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "orders"
        WHERE "id" = ${orderId}
        FOR UPDATE
      `;

      const eventClaim = await tx.stripeWebhookEvent.createMany({
        data: [
          {
            id: eventId,
            type: 'checkout.session.async_payment_failed',
          },
        ],
        skipDuplicates: true,
      });

      if (eventClaim.count === 0) return;

      await tx.paymentAttempt.updateMany({
        where: {
          id: attemptId,
          orderId,
          stripeCheckoutSessionId: session.id,
          status: PaymentAttemptStatus.CREATED,
        },
        data: {
          status: PaymentAttemptStatus.FAILED,
        },
      });

      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          paymentStatus: true,
          status: true,
        },
      });

      if (
        !order ||
        order.paymentStatus === PaymentStatus.PAID
      ) {
        return;
      }

      const otherActiveAttempt =
        await tx.paymentAttempt.findFirst({
          where: {
            orderId,
            status: PaymentAttemptStatus.CREATED,
          },
        });

      if (otherActiveAttempt) return;

      const reservation = await tx.stockReservation.findUnique({
        where: { orderId },
        include: { items: true },
      });

      if (reservation?.status === 'RESERVED') {
        const claimed = await tx.stockReservation.updateMany({
          where: {
            id: reservation.id,
            status: 'RESERVED',
          },
          data: {
            status: 'RELEASED',
            releasedAt: new Date(),
          },
        });

        if (claimed.count === 1) {
          for (const item of reservation.items) {
            if (item.variantId) {
              await tx.productVariant.update({
                where: { id: item.variantId },
                data: {
                  stockQuantity: {
                    increment: item.quantity,
                  },
                },
              });
            } else {
              await tx.product.update({
                where: { id: item.productId },
                data: {
                  stockQuantity: {
                    increment: item.quantity,
                  },
                },
              });
            }
          }
        }
      }

      const redemption =
        await tx.couponRedemption.findUnique({
          where: { orderId },
        });

      if (redemption?.status === 'RESERVED') {
        const claimed = await tx.couponRedemption.updateMany({
          where: {
            id: redemption.id,
            status: 'RESERVED',
          },
          data: {
            status: 'RELEASED',
            releasedAt: new Date(),
          },
        });

        if (claimed.count === 1) {
          await tx.coupon.update({
            where: { id: redemption.couponId },
            data: {
              usageCount: { decrement: 1 },
            },
          });
        }
      }

      await tx.order.updateMany({
        where: {
          id: orderId,
          paymentStatus: PaymentStatus.PENDING,
        },
        data: {
          status: OrderStatus.CANCELLED,
        },
      });
    });
  }

  async handleCheckoutExpired(
    session: Stripe.Checkout.Session,
    eventId: string,
  ) {
    const attemptId = session.metadata?.paymentAttemptId;
    const orderId = session.metadata?.orderId;

    if (!attemptId || !orderId) return;

    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "orders"
        WHERE "id" = ${orderId}
        FOR UPDATE
      `;

      const eventClaim = await tx.stripeWebhookEvent.createMany({
        data: [
          {
            id: eventId,
            type: 'checkout.session.expired',
          },
        ],
        skipDuplicates: true,
      });

      if (eventClaim.count === 0) return;

      await tx.paymentAttempt.updateMany({
        where: {
          id: attemptId,
          orderId,
          stripeCheckoutSessionId: session.id,
          status: PaymentAttemptStatus.CREATED,
        },
        data: {
          status: PaymentAttemptStatus.CANCELLED,
        },
      });

      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          paymentStatus: true,
          status: true,
        },
      });

      if (
        !order ||
        order.paymentStatus === PaymentStatus.PAID
      ) {
        return;
      }

      const otherActiveAttempt =
        await tx.paymentAttempt.findFirst({
          where: {
            orderId,
            status: PaymentAttemptStatus.CREATED,
          },
        });

      if (otherActiveAttempt) return;

      const reservation = await tx.stockReservation.findUnique({
        where: { orderId },
        include: { items: true },
      });

      if (reservation?.status === 'RESERVED') {
        const claimed = await tx.stockReservation.updateMany({
          where: {
            id: reservation.id,
            status: 'RESERVED',
          },
          data: {
            status: 'RELEASED',
            releasedAt: new Date(),
          },
        });

        if (claimed.count === 1) {
          for (const item of reservation.items) {
            if (item.variantId) {
              await tx.productVariant.update({
                where: { id: item.variantId },
                data: {
                  stockQuantity: {
                    increment: item.quantity,
                  },
                },
              });
            } else {
              await tx.product.update({
                where: { id: item.productId },
                data: {
                  stockQuantity: {
                    increment: item.quantity,
                  },
                },
              });
            }
          }
        }
      }

      const redemption =
        await tx.couponRedemption.findUnique({
          where: { orderId },
        });

      if (redemption?.status === 'RESERVED') {
        const claimed = await tx.couponRedemption.updateMany({
          where: {
            id: redemption.id,
            status: 'RESERVED',
          },
          data: {
            status: 'RELEASED',
            releasedAt: new Date(),
          },
        });

        if (claimed.count === 1) {
          await tx.coupon.update({
            where: { id: redemption.couponId },
            data: {
              usageCount: { decrement: 1 },
            },
          });
        }
      }

      await tx.order.updateMany({
        where: {
          id: orderId,
          paymentStatus: PaymentStatus.PENDING,
        },
        data: {
          status: OrderStatus.CANCELLED,
        },
      });
    });
  }

  async resolveManualReview(
    attemptId: string,
    adminUserId: string,
    decision: 'REFUND' | 'RESOLVE_NO_REFUND',
    note: string,
  ) {
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { id: attemptId },
      include: { order: true },
    });

    if (!attempt) {
      throw new NotFoundException('Payment attempt not found');
    }

    if (!attempt.requiresManualReview) {
      throw new ConflictException(
        'Payment attempt is not awaiting manual review',
      );
    }

    const normalizedNote = note.trim();

    if (
      normalizedNote.length < 5 ||
      normalizedNote.length > 500
    ) {
      throw new BadRequestException(
        'Resolution note must be between 5 and 500 characters',
      );
    }

    if (decision === 'REFUND') {
      if (!attempt.stripePaymentIntentId) {
        throw new ConflictException(
          'No Stripe PaymentIntent is recorded; refund cannot be automated',
        );
      }

      const refund = attempt.stripeRefundId
        ? await this.stripe.refunds.retrieve(
            attempt.stripeRefundId,
          )
        : await this.stripe.refunds.create(
            {
              payment_intent: attempt.stripePaymentIntentId,
              reason: 'requested_by_customer',
              metadata: {
                orderId: attempt.orderId,
                paymentAttemptId: attempt.id,
                reviewedBy: adminUserId,
                reviewNote: normalizedNote.slice(0, 450),
              },
            },
            {
              idempotencyKey:
                'manual-review-refund:' + attempt.id,
            },
          );

      if (!attempt.stripeRefundId) {
        await this.prisma.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            stripeRefundId: refund.id,
            reviewReason:
              'REFUND_REQUESTED_PENDING_STRIPE_WEBHOOK',
          },
        });
      }

      return {
        success: true,
        refundId:
          typeof refund.id === 'string'
            ? refund.id
            : undefined,
        reconciliation: 'PENDING_STRIPE_WEBHOOK',
        message:
          'Refund requested. The order/payment state will update after Stripe confirms the refund.',
      };
    }

    return this.prisma.paymentAttempt.update({
      where: { id: attempt.id },
      data: {
        requiresManualReview: false,
        reviewResolvedAt: new Date(),
        reviewResolvedBy: adminUserId,
        reviewResolution: 'NO_REFUND: ' + normalizedNote,
      },
    });
  }

  private async restockCommittedReservation(
    tx: Prisma.TransactionClient,
    orderId: string,
  ): Promise<boolean> {
    const reservation = await tx.stockReservation.findUnique({
      where: { orderId },
      include: { items: true },
    });

    if (
      !reservation ||
      reservation.status !== 'COMMITTED' ||
      reservation.restockedAt
    ) {
      return false;
    }

    const claimed = await tx.stockReservation.updateMany({
      where: {
        id: reservation.id,
        status: 'COMMITTED',
        restockedAt: null,
      },
      data: {
        restockedAt: new Date(),
      },
    });

    if (claimed.count !== 1) return false;

    for (const item of reservation.items) {
      if (item.variantId) {
        await tx.productVariant.update({
          where: { id: item.variantId },
          data: {
            stockQuantity: {
              increment: item.quantity,
            },
          },
        });
      } else {
        await tx.product.update({
          where: { id: item.productId },
          data: {
            stockQuantity: {
              increment: item.quantity,
            },
          },
        });
      }
    }

    return true;
  }

  async handleChargeRefunded(
    charge: Stripe.Charge,
    eventId: string,
  ) {
    const paymentIntentId =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;

    if (!paymentIntentId) {
      throw new BadRequestException(
        'Refunded Stripe charge has no PaymentIntent',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.paymentAttempt.findFirst({
        where: {
          stripePaymentIntentId: paymentIntentId,
        },
        include: { order: true },
      });

      if (!attempt) {
        throw new NotFoundException(
          'No payment attempt matches the refunded Stripe PaymentIntent',
        );
      }

      await tx.$queryRaw`
        SELECT "id" FROM "orders"
        WHERE "id" = ${attempt.orderId}
        FOR UPDATE
      `;

      const claimed = await tx.stripeWebhookEvent.createMany({
        data: [
          {
            id: eventId,
            type: 'charge.refunded',
          },
        ],
        skipDuplicates: true,
      });

      if (claimed.count === 0) return;

      const fullRefund =
        charge.amount_refunded >= charge.amount;

      const otherSuccessfulAttempts =
        await tx.paymentAttempt.count({
          where: {
            orderId: attempt.orderId,
            id: { not: attempt.id },
            status: PaymentAttemptStatus.SUCCEEDED,
          },
        });

      if (!fullRefund || otherSuccessfulAttempts > 0) {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            requiresManualReview: true,
            reviewReason: fullRefund
              ? 'FULL_DUPLICATE_CAPTURE_REFUNDED_REVIEW_OTHER_CAPTURE'
              : 'PARTIAL_REFUND_CONFIRMED_MANUAL_REVIEW_REQUIRED',
          },
        });

        return;
      }

      const chargeRefunds = charge.refunds?.data ?? [];

      for (const refund of chargeRefunds) {
        const refundRequestId =
          refund.metadata?.refundRequestId;

        if (!refundRequestId) continue;

        const refundRequest =
          await tx.refundRequest.findFirst({
            where: {
              id: refundRequestId,
              orderId: attempt.orderId,
            },
            select: {
              id: true,
              amount: true,
            },
          });

        if (!refundRequest) continue;

        await tx.refundRequest.updateMany({
          where: {
            id: refundRequest.id,
            stripeRefundId: null,
          },
          data: {
            stripeRefundId: refund.id,
          },
        });

        if (
          refund.status === 'succeeded' &&
          refund.amount >=
            refundRequest.amount.mul(100).toNumber()
        ) {
          await tx.refundRequest.updateMany({
            where: {
              id: refundRequest.id,
              status: {
                in: ['APPROVED', 'PROCESSING'],
              },
            },
            data: {
              status: 'REFUNDED',
              stripeRefundId: refund.id,
              processedAt: new Date(),
            },
          });
        }
      }

      await tx.order.update({
        where: { id: attempt.orderId },
        data: {
          paymentStatus: PaymentStatus.REFUNDED,
          status: OrderStatus.REFUNDED,
        },
      });

      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          requiresManualReview: true,
          reviewReason:
            'FULL_REFUND_CONFIRMED_FULFILLMENT_RECONCILIATION_REQUIRED',
        },
      });

      const fulfillment =
        await tx.fulfillment.findUnique({
          where: {
            orderId_provider: {
              orderId: attempt.orderId,
              provider: 'APLIIQ',
            },
          },
        });

      if (!fulfillment) {
        await this.restockCommittedReservation(
          tx,
          attempt.orderId,
        );
        return;
      }

      if (fulfillment.submissionStatus === 'QUEUED') {
        await tx.fulfillment.update({
          where: { id: fulfillment.id },
          data: {
            submissionStatus: 'CANCELLED',
            providerStatus:
              'Not submitted - Stripe refund confirmed',
            lastErrorCode: null,
          },
        });

        await this.restockCommittedReservation(
          tx,
          attempt.orderId,
        );
        return;
      }

      const providerAlreadyCancelled = [
        'cancelled',
        'canceled',
      ].includes(
        (fulfillment.providerStatus ?? '')
          .trim()
          .toLowerCase(),
      );

      if (
        providerAlreadyCancelled ||
        fulfillment.submissionStatus === 'CANCELLED'
      ) {
        const shipped = Boolean(fulfillment.shippedAt);

        await tx.fulfillment.update({
          where: { id: fulfillment.id },
          data: {
            submissionStatus: 'CANCELLED',
            lastErrorCode: shipped
              ? 'PROVIDER_CANCELLATION_AFTER_SHIPMENT_REQUIRES_MANUAL_REVIEW_NO_RESTOCK'
              : null,
          },
        });

        if (!shipped) {
          await this.restockCommittedReservation(
            tx,
            attempt.orderId,
          );
        } else {
          await tx.paymentAttempt.update({
            where: { id: attempt.id },
            data: {
              requiresManualReview: true,
              reviewReason:
                'REFUNDED_AFTER_SHIPMENT_REQUIRES_MANUAL_REVIEW_NO_INVENTORY_RESTOCK',
            },
          });
        }

        return;
      }

      await tx.fulfillment.update({
        where: { id: fulfillment.id },
        data: {
          submissionStatus: 'CANCELLATION_REQUIRED',
          lastErrorCode: fulfillment.externalOrderId
            ? 'MANUAL_APLIIQ_DASHBOARD_CANCELLATION_AND_RECONCILIATION_REQUIRED'
            : 'APLIIQ_SUBMISSION_STATE_UNKNOWN_CHECK_PROVIDER_BEFORE_RESTOCK',
        },
      });
    });
  }

  async handleRefundUpdated(
    refund: Stripe.Refund,
    eventId: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const request = await tx.refundRequest.findFirst({
        where: {
          OR: [
            { stripeRefundId: refund.id },
            ...(refund.metadata?.refundRequestId
              ? [{ id: refund.metadata.refundRequestId }]
              : []),
          ],
        },
        select: {
          id: true,
          orderId: true,
          amount: true,
          status: true,
        },
      });

      if (!request) return;

      await tx.$queryRaw`
        SELECT "id" FROM "orders"
        WHERE "id" = ${request.orderId}
        FOR UPDATE
      `;

      const claimed = await tx.stripeWebhookEvent.createMany({
        data: [
          {
            id: eventId,
            type: 'refund.updated',
          },
        ],
        skipDuplicates: true,
      });

      if (claimed.count === 0) return;

      if (refund.status === 'succeeded') {
        const expectedMinorAmount =
          request.amount.mul(100).toNumber();

        if (refund.amount < expectedMinorAmount) {
          await tx.paymentAttempt.updateMany({
            where: { orderId: request.orderId },
            data: {
              requiresManualReview: true,
              reviewReason:
                'PARTIAL_REFUND_CONFIRMED_MANUAL_REVIEW_REQUIRED',
            },
          });

          return;
        }

        await tx.refundRequest.updateMany({
          where: {
            id: request.id,
            status: {
              in: ['APPROVED', 'PROCESSING'],
            },
          },
          data: {
            status: 'REFUNDED',
            processedAt: new Date(),
          },
        });

        await tx.order.update({
          where: { id: request.orderId },
          data: {
            paymentStatus: PaymentStatus.REFUNDED,
            status: OrderStatus.REFUNDED,
          },
        });

        return;
      }

      if (
        refund.status === 'failed' ||
        refund.status === 'canceled'
      ) {
        await tx.refundRequest.updateMany({
          where: {
            id: request.id,
            status: {
              in: ['APPROVED', 'PROCESSING'],
            },
          },
          data: {
            status: 'FAILED',
            stripeRefundId: refund.id,
            processedAt: null,
          },
        });

        await tx.fulfillment.updateMany({
          where: {
            orderId: request.orderId,
            provider: 'APLIIQ',
            submissionStatus: 'CANCELLATION_REQUIRED',
            lastErrorCode:
              'REFUND_PENDING_PROVIDER_SUBMISSION_BLOCKED',
          },
          data: {
            submissionStatus: 'QUEUED',
            lastErrorCode: null,
          },
        });

        return;
      }

      await tx.refundRequest.updateMany({
        where: {
          id: request.id,
          status: {
            in: ['APPROVED', 'PROCESSING'],
          },
        },
        data: {
          status: 'PROCESSING',
          stripeRefundId: refund.id,
        },
      });
    });
  }


  /**
   * Recover paid Checkout Sessions whose Stripe webhook was not applied.
   * The existing handler remains the single source of truth for amount checks,
   * row locking, idempotency, inventory/coupon commits and fulfillment enqueueing.
   */
  async reconcilePendingPayments(): Promise<{
    checked: number;
    recovered: number;
    expired: number;
    errors: number;
  }> {
    const staleBefore = new Date(Date.now() - 2 * 60_000);
    const attempts = await this.prisma.paymentAttempt.findMany({
      where: {
        provider: 'STRIPE',
        status: PaymentAttemptStatus.CREATED,
        stripeCheckoutSessionId: { not: null },
        updatedAt: { lte: staleBefore },
        order: { is: { paymentStatus: PaymentStatus.PENDING } },
      },
      select: {
        id: true,
        orderId: true,
        stripeCheckoutSessionId: true,
      },
      orderBy: { updatedAt: 'asc' },
      take: 50,
    });

    let checked = 0;
    let recovered = 0;
    let expired = 0;
    let errors = 0;

    for (const attempt of attempts) {
      if (!attempt.stripeCheckoutSessionId) continue;
      checked += 1;

      try {
        const session = await this.stripe.checkout.sessions.retrieve(
          attempt.stripeCheckoutSessionId,
        );

        if (
          session.status === 'complete' &&
          session.payment_status === 'paid'
        ) {
          await this.handleCheckoutCompleted(
            session,
            `reconciliation:checkout-completed:${session.id}`,
          );

          const current = await this.prisma.paymentAttempt.findUnique({
            where: { id: attempt.id },
            select: { status: true },
          });
          if (current?.status === PaymentAttemptStatus.SUCCEEDED) {
            recovered += 1;
          }
        } else if (session.status === 'expired') {
          await this.handleCheckoutExpired(
            session,
            `reconciliation:checkout-expired:${session.id}`,
          );
          expired += 1;
        } else {
          // Keep unresolved sessions eligible for a later check without allowing
          // the oldest 50 attempts to monopolize every scheduled scan.
          await this.prisma.paymentAttempt.updateMany({
            where: {
              id: attempt.id,
              status: PaymentAttemptStatus.CREATED,
            },
            data: { updatedAt: new Date() },
          });
        }
      } catch (error: unknown) {
        errors += 1;
        this.logger.warn(
          `Payment reconciliation failed for attempt ${attempt.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
        await this.prisma.paymentAttempt.updateMany({
          where: {
            id: attempt.id,
            status: PaymentAttemptStatus.CREATED,
          },
          data: { updatedAt: new Date() },
        });
      }
    }

    if (checked > 0) {
      this.logger.log(
        `Payment reconciliation checked=${checked} recovered=${recovered} expired=${expired} errors=${errors}`,
      );
    }

    return { checked, recovered, expired, errors };
  }

  /**
   * Admin-only view of payment/order state mismatches and unresolved reviews.
   * This is read-only: it never marks an order paid or initiates a refund.
   */
  async getReconciliationDashboard() {
    const staleBefore = new Date(Date.now() - 5 * 60_000);
    const select = {
      id: true,
      orderId: true,
      status: true,
      amount: true,
      currency: true,
      createdAt: true,
      updatedAt: true,
      requiresManualReview: true,
      reviewReason: true,
      order: {
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentStatus: true,
          totalAmount: true,
          currency: true,
          createdAt: true,
        },
      },
    } as const;

    const [
      stalePending,
      pendingWithoutSession,
      succeededButPending,
      unresolvedManualReview,
    ] = await Promise.all([
      this.prisma.paymentAttempt.findMany({
        where: {
          status: PaymentAttemptStatus.CREATED,
          stripeCheckoutSessionId: { not: null },
          createdAt: { lte: staleBefore },
          order: { is: { paymentStatus: PaymentStatus.PENDING } },
        },
        select,
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
      this.prisma.paymentAttempt.findMany({
        where: {
          status: PaymentAttemptStatus.CREATED,
          stripeCheckoutSessionId: null,
          createdAt: { lte: staleBefore },
          order: { is: { paymentStatus: PaymentStatus.PENDING } },
        },
        select,
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
      this.prisma.paymentAttempt.findMany({
        where: {
          status: PaymentAttemptStatus.SUCCEEDED,
          order: { is: { paymentStatus: PaymentStatus.PENDING } },
        },
        select,
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
      this.prisma.paymentAttempt.findMany({
        where: {
          requiresManualReview: true,
          reviewResolvedAt: null,
        },
        select,
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      summary: {
        stalePending: stalePending.length,
        pendingWithoutCheckoutSession: pendingWithoutSession.length,
        succeededAttemptWithPendingOrder: succeededButPending.length,
        unresolvedManualReview: unresolvedManualReview.length,
      },
      items: {
        stalePending,
        pendingWithoutCheckoutSession: pendingWithoutSession,
        succeededAttemptWithPendingOrder: succeededButPending,
        unresolvedManualReview,
      },
    };
  }

  async findAllForAdmin(
    page = 1,
    limit = 30,
    status?: string,
  ) {
    const take = Math.min(Math.max(limit, 1), 100);
    const skip = (Math.max(page, 1) - 1) * take;

    const allowedStatuses =
      Object.values(PaymentAttemptStatus) as string[];

    if (status && !allowedStatuses.includes(status)) {
      throw new BadRequestException(
        'Invalid payment status filter',
      );
    }

    const where = status
      ? { status: status as PaymentAttemptStatus }
      : {};

    const [items, total] = await this.prisma.$transaction([
      this.prisma.paymentAttempt.findMany({
        where,
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              paymentStatus: true,
              totalAmount: true,
              currency: true,
              customerEmail: true,
              customerName: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.paymentAttempt.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page: Math.max(page, 1),
        limit: take,
        total,
        pages: Math.ceil(total / take),
      },
    };
  }

  async findAttemptsForManualReview() {
    return this.prisma.paymentAttempt.findMany({
      where: { requiresManualReview: true },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            totalAmount: true,
            currency: true,
            userId: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }
}
