"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { StripePaymentForm } from "@/components/checkout/stripe-payment-form";

type PaymentSession = { orderId: string; clientSecret: string };

export function PaymentPageClient() {
  const [session, setSession] = useState<PaymentSession | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("checkout-payment");
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PaymentSession>;
        if (typeof parsed.orderId === "string" && typeof parsed.clientSecret === "string") {
          setSession({ orderId: parsed.orderId, clientSecret: parsed.clientSecret });
        }
      }
    } catch {
      sessionStorage.removeItem("checkout-payment");
    } finally {
      setReady(true);
    }
  }, []);

  if (!ready) return <main className="mx-auto max-w-3xl px-4 py-16"><div className="h-48 animate-pulse rounded-2xl bg-stone-100" /></main>;
  if (!session) return (
    <main className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold text-stone-950">No active payment session</h1>
      <p className="mt-2 text-sm text-stone-600">Return to checkout to prepare your order and payment securely.</p>
      <Link href="/checkout" className="mt-6 rounded-full bg-stone-950 px-6 py-3 text-sm font-semibold text-white">Back to checkout</Link>
    </main>
  );

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <Link href="/checkout" className="inline-flex items-center gap-2 text-sm text-stone-500 hover:text-stone-950"><ArrowLeft size={16} /> Back to checkout</Link>
      <header className="mt-7 border-b border-stone-200 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">Secure payment</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-950">Choose your payment method</h1>
        <p className="mt-2 text-sm text-stone-600">Order reference: <span className="font-medium text-stone-900">{session.orderId}</span></p>
      </header>
      <section className="mt-8 rounded-2xl border border-stone-200 bg-white p-4 sm:p-6">
        <div className="mb-5 flex items-center gap-2 text-sm text-stone-600"><LockKeyhole size={16} /> Payment details are encrypted and processed by Stripe.</div>
        <StripePaymentForm clientSecret={session.clientSecret} />
      </section>
    </main>
  );
}
