"use client";

import { useState, type FormEvent } from "react";
import { CheckoutElementsProvider, PaymentElement, useCheckoutElements } from "@stripe/react-stripe-js/checkout";
import { loadStripe } from "@stripe/stripe-js";

import { Button } from "@/components/ui/button";

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = publishableKey ? loadStripe(publishableKey) : null;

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (result.type !== "success" || !result.checkout.canConfirm || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const confirmation = await result.checkout.confirm({
        returnUrl: `${window.location.origin}/account/orders?payment=processing&session_id={CHECKOUT_SESSION_ID}`,
      });

      if (confirmation.type === "error") {
        setErrorMessage(confirmation.error.message);
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to confirm payment. Please try again.");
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
    <form onSubmit={handleSubmit} className="space-y-5">
      <PaymentElement options={{ layout: "tabs" }} />
      {errorMessage ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</p>
      ) : null}
      <Button type="submit" disabled={!result.checkout.canConfirm || isSubmitting} className="h-12 w-full rounded-full">
        {isSubmitting ? "Processing payment..." : "Pay securely"}
      </Button>
      <p className="text-center text-xs text-stone-500">Secure payment powered by Stripe</p>
    </form>
  );
}
