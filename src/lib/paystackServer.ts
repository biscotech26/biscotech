// Server side of the Paystack payment (used only by the /api/paystack route handlers).
// PAYSTACK_SECRET_KEY (sk_test_… while testing, sk_live_… when live) goes in .env.local and in
// Hostinger's environment variables. It has no NEXT_PUBLIC_ prefix, so it never reaches the
// browser.

const PAYSTACK_API = "https://api.paystack.co";

export class PaystackError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

export async function paystack<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new PaystackError("Online payment isn't set up yet.", 503);

  let res: Response;
  try {
    res = await fetch(`${PAYSTACK_API}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new PaystackError("We couldn't reach the payment provider. Please try again.");
  }
  const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
  if (!res.ok || !json?.status || !json.data) {
    throw new PaystackError(json?.message || "The payment provider returned an error.", res.status === 404 ? 404 : 502);
  }
  return json.data;
}

/** "BTA-PAY-20261208-482193": the date plus six random digits */
export function newPaymentReference(date = new Date()) {
  const day = date.toISOString().slice(0, 10).replaceAll("-", "");
  const random = Math.floor(100000 + Math.random() * 900000);
  return `BTA-PAY-${day}-${random}`;
}

export function errorResponse(error: unknown) {
  if (error instanceof PaystackError) {
    return Response.json({ success: false, message: error.message }, { status: error.status });
  }
  return Response.json({ success: false, message: "Something went wrong. Please try again." }, { status: 500 });
}
