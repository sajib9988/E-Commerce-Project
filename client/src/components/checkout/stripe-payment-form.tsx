"use client";

import { useState, type ComponentProps, type FormEvent } from "react";
import {
  CheckoutElementsProvider,
  ExpressCheckoutElement,
  PaymentElement,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";
import { loadStripe } from "@stripe/stripe-js";

import { Button } from "@/components/ui/button";

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = publishableKey ? loadStripe(publishableKey) : null;
const returnUrl = () =>
  `${window.location.origin}/account/orders?payment=processing&session_id={CHECKOUT_SESSION_ID}`;

export function StripePaymentForm({ clientSecret }: { clientSecret: string }) {
  if (!publishableKey || !stripePromise) {
    return (
      <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        Stripe is not configured. Add NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY to the client environment.
      </p>
    );
  }

  return (
    <CheckoutElementsProvider
      stripe={stripePromise}
      options={{
        clientSecret,
        elementsOptions: {
          appearance: {
            theme: "stripe",
            variables: {
              colorPrimary: "#1c1917",
              borderRadius: "12px",
              fontFamily: "Inter, system-ui, sans-serif",
            },
          },
        },
      }}
    >
      <CheckoutPaymentForm />
    </CheckoutElementsProvider>
  );
}

function CheckoutPaymentForm() {
  const result = useCheckoutElements();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [walletsAvailable, setWalletsAvailable] = useState(false);

  async function handleCardSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (result.type !== "success" || !result.checkout.canConfirm || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const confirmation = await result.checkout.confirm({ returnUrl: returnUrl() });

      if (confirmation.type === "error") {
        setErrorMessage(confirmation.error.message);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to confirm payment. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleExpressCheckoutConfirm(event: Parameters<
    NonNullable<ComponentProps<typeof ExpressCheckoutElement>["onConfirm"]>
  >[0]) {
    if (result.type !== "success" || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const confirmation = await result.checkout.confirm({
        expressCheckoutConfirmEvent: event,
        returnUrl: returnUrl(),
      });

      if (confirmation.type === "error") {
        setErrorMessage(confirmation.error.message);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to confirm wallet payment. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (result.type === "loading") {
    return <div className="h-40 animate-pulse rounded-xl bg-stone-100" aria-label="Loading payment methods" />;
  }

  if (result.type === "error") {
    return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{result.error.message}</p>;
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <ExpressCheckoutElement
          options={{
            buttonHeight: 48,
            buttonTheme: {
              applePay: "black",
              googlePay: "black",
            },
            buttonType: {
              applePay: "check-out",
              googlePay: "checkout",
            },
            layout: {
              maxColumns: 2,
              maxRows: 1,
              overflow: "auto",
            },
            // An empty order keeps Stripe's default dynamic payment-method ordering.
            paymentMethodOrder: [],
            paymentMethods: {
              applePay: "auto",
              googlePay: "auto",
            },
          }}
          onConfirm={handleExpressCheckoutConfirm}
          onAvailablePaymentMethodsChange={({ paymentMethods }) => {
            setWalletsAvailable(Boolean(paymentMethods?.applePay || paymentMethods?.googlePay));
          }}
        />
        {walletsAvailable ? (
          <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-stone-400">
            <span className="h-px flex-1 bg-stone-200" />
            <span>Or pay another way</span>
            <span className="h-px flex-1 bg-stone-200" />
          </div>
        ) : null}
      </div>

      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">Pay with card</h3>
          <p className="mt-1 text-xs text-stone-500">
            Order total: <span className="font-semibold text-stone-900">{result.checkout.total.total.amount}</span>
          </p>
        </div>
        <form onSubmit={handleCardSubmit} className="space-y-5">
          <PaymentElement options={{ layout: "tabs" }} />
          {errorMessage ? (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</p>
          ) : null}
          <Button type="submit" disabled={!result.checkout.canConfirm || isSubmitting} className="h-12 w-full rounded-full">
            {isSubmitting ? "Processing payment..." : "Pay securely"}
          </Button>
        </form>
      </div>

      <p className="text-center text-xs text-stone-500">Secure payment powered by Stripe</p>
    </div>
  );
}
