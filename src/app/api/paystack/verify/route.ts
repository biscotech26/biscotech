import { courses } from "@/lib/courses";
import { errorResponse, paystack } from "@/lib/paystackServer";

// GET /api/paystack/verify?reference=…: asks Paystack (with the secret key) whether a payment
// really went through and for the full course fee. The browser's "payment successful" alone
// can't be trusted, so the receipt is only shown after this says paid.

type Transaction = {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  paid_at: string | null;
  channel: string;
  metadata?: { courseSlug?: string; mode?: string } | string | null;
};

export async function GET(request: Request) {
  const reference = new URL(request.url).searchParams.get("reference")?.trim() ?? "";
  if (!/^[\w.=-]{1,100}$/.test(reference)) {
    return Response.json({ success: false, message: "Invalid payment reference." }, { status: 400 });
  }

  try {
    const tx = await paystack<Transaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
    const meta = typeof tx.metadata === "object" && tx.metadata ? tx.metadata : {};
    const course = courses.find((c) => c.slug === meta.courseSlug);
    const expected = course && meta.mode && meta.mode in course.fees
      ? course.fees[meta.mode as keyof typeof course.fees] * 100
      : null;

    const paid = tx.status === "success" && tx.currency === "NGN" && expected !== null && tx.amount >= expected;

    return Response.json({
      success: true,
      paid,
      status: tx.status,
      reference: tx.reference,
      amount: tx.amount / 100,
      paidAt: tx.paid_at,
      channel: tx.channel,
      courseSlug: meta.courseSlug ?? null,
      mode: meta.mode ?? null,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
