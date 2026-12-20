import { ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole } from '../../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';

const ORDER_SELECT = {
  orderNumber: true,
  status: true,
  paymentStatus: true,
  currency: true,
  totalAmount: true,
  createdAt: true,
  items: {
    select: {
      productName: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
    },
  },
  fulfillments: {
    select: {
      providerStatus: true,
      trackingCompany: true,
      trackingNumbers: true,
      trackingUrls: true,
      shippedAt: true,
    },
  },
} as const;

@Injectable()
export class OrderSearchService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The user ID always comes from the verified JWT, never from model arguments.
   */
  async getMyOrders(userId: string) {
    const orders = await this.prisma.order.findMany({
      where: { userId },
      select: ORDER_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    return orders.map((order) => this.serializeOrder(order));
  }

  /**
   * Admin-only lookup by an exact customer email.
   * Role is checked here as defense in depth, even though the AI tool is
   * only exposed to admins by AiService.
   */
  async getCustomerOrders(actorRole: UserRole, email: string) {
    if (
      actorRole !== UserRole.ADMIN &&
      actorRole !== UserRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Only admins can view another customer orders');
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (
      normalizedEmail.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      return { customer: null, orders: [] };
    }

    const customer = await this.prisma.user.findFirst({
      where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      select: { id: true, name: true, email: true },
    });

    if (!customer) return { customer: null, orders: [] };

    const orders = await this.prisma.order.findMany({
      where: { userId: customer.id },
      select: ORDER_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    return {
      customer: { name: customer.name, email: customer.email },
      orders: orders.map((order) => this.serializeOrder(order)),
    };
  }

  private serializeOrder(order: {
    orderNumber: string;
    status: string;
    paymentStatus: string;
    currency: string;
    totalAmount: { toString(): string };
    createdAt: Date;
    items: Array<{
      productName: string;
      quantity: number;
      unitPrice: { toString(): string };
      lineTotal: { toString(): string };
    }>;
    fulfillments: Array<{
      providerStatus: string | null;
      trackingCompany: string | null;
      trackingNumbers: string[];
      trackingUrls: string[];
      shippedAt: Date | null;
    }>;
  }) {
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      currency: order.currency,
      totalAmount: order.totalAmount.toString(),
      createdAt: order.createdAt.toISOString(),
      items: order.items.map((item) => ({
        productName: item.productName,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        lineTotal: item.lineTotal.toString(),
      })),
      fulfillment: order.fulfillments.map((item) => ({
        status: item.providerStatus,
        carrier: item.trackingCompany,
        trackingNumbers: item.trackingNumbers,
        trackingUrls: item.trackingUrls,
        shippedAt: item.shippedAt?.toISOString() ?? null,
      })),
    };
  }
}
