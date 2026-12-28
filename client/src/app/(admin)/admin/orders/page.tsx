export const instant = false;
import { getAdminOrders } from "@/service/order.service";
import { getAdminPayments, getPaymentReconciliationDashboard } from "@/service/payment.service";
import { getAdminRefundRequests } from "@/service/refund.service";
import { AdminOperationsClient } from "@/components/admin/admin-operations-client";

export default async function AdminOrdersPage() {
  const [orders, payments, refunds, reconciliation] = await Promise.all([
    getAdminOrders({ page: 1, limit: 50 }),
    getAdminPayments({ page: 1, limit: 50 }),
    getAdminRefundRequests(),
    getPaymentReconciliationDashboard(),
  ]);

  return (
    <AdminOperationsClient
      orders={orders}
      payments={payments}
      refunds={refunds}
      reconciliation={reconciliation}
    />
  );
}
