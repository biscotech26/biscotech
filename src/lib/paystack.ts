// Browser side of the Paystack payment. The server (/api/paystack/initialize) starts the
// transaction with the secret key and the real course fee; this opens Paystack's popup
// (InlineJS v2) for it, then asks the server (/api/paystack/verify) whether it was paid.
// No public key is needed in the browser: the access code carries everything.

const SCRIPT_SRC = "https://js.paystack.co/v2/inline.js";

type PaystackPop = {
  resumeTransaction(
    accessCode: string,
    callbacks: {
      onSuccess: (transaction: { reference: string }) => void;
      onCancel: () => void;
      onError?: (error: { message?: string }) => void;
    },
  ): void;
};

declare global {
  interface Window {
    PaystackPop?: new () => PaystackPop;
  }
}

let scriptLoading: Promise<void> | null = null;

function loadScript() {
  if (window.PaystackPop) return Promise.resolve();
  scriptLoading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoading = null;
      script.remove();
      reject(new Error("We couldn't load the secure payment window. Check your connection and try again."));
    };
    document.head.appendChild(script);
  });
  return scriptLoading;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
  } catch {
    throw new Error("We couldn't reach the payment service. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.message || "Something went wrong. Please try again.");
  return json as T;
}

export type PaymentDetails = {
  courseSlug: string;
  mode: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  billingName: string;
};

export type PaymentResult =
  | { status: "paid"; reference: string; paidAt: string; channel: string }
  | { status: "cancelled" }
  | { status: "unverified"; reference: string };

/** Starts the payment, opens the Paystack popup and verifies the result on the server */
export async function payWithPaystack(details: PaymentDetails): Promise<PaymentResult> {
  const [{ accessCode }] = await Promise.all([
    api<{ accessCode: string; reference: string }>("/api/paystack/initialize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(details),
    }),
    loadScript(),
  ]);
  const Pop = window.PaystackPop;
  if (!Pop) throw new Error("We couldn't load the secure payment window. Please try again.");

  const reference = await new Promise<string | null>((resolve, reject) => {
    new Pop().resumeTransaction(accessCode, {
      onSuccess: (transaction) => resolve(transaction.reference),
      onCancel: () => resolve(null),
      onError: (error) => reject(new Error(error?.message || "The payment failed. Please try again.")),
    });
  });
  if (!reference) return { status: "cancelled" };

  try {
    const result = await api<{ paid: boolean; paidAt: string | null; channel: string }>(
      `/api/paystack/verify?reference=${encodeURIComponent(reference)}`,
    );
    if (result.paid) {
      return { status: "paid", reference, paidAt: result.paidAt ?? new Date().toISOString(), channel: result.channel };
    }
  } catch {
    // Fall through: paid on Paystack's side but we couldn't confirm it here
  }
  return { status: "unverified", reference };
}
