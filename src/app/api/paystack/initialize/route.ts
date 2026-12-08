import { courses, trainingModes } from "@/lib/courses";
import { errorResponse, newPaymentReference, paystack } from "@/lib/paystackServer";

// POST /api/paystack/initialize: starts a Paystack transaction for a course registration.
// The fee is looked up here from the course list, never taken from the browser, so nobody
// can change the price they pay. Returns the access code the checkout page opens the
// Paystack popup with.

type Body = {
  courseSlug?: string;
  mode?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  billingName?: string;
};

const text = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Body | null;
  const email = text(body?.email);
  const course = courses.find((c) => c.slug === text(body?.courseSlug));
  const mode = trainingModes.find((m) => m.id === text(body?.mode));

  if (!course || !mode) {
    return Response.json({ success: false, message: "Please choose a course and training type." }, { status: 400 });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ success: false, message: "Please enter a valid email address." }, { status: 400 });
  }

  const student = `${text(body?.firstName)} ${text(body?.lastName)}`.trim();
  const fee = course.fees[mode.id];

  try {
    const data = await paystack<{ access_code: string; reference: string }>("/transaction/initialize", {
      method: "POST",
      body: {
        email,
        amount: fee * 100, // kobo
        currency: "NGN",
        reference: newPaymentReference(),
        metadata: {
          courseSlug: course.slug,
          mode: mode.id,
          // Shown on the transaction in the Paystack dashboard
          custom_fields: [
            { display_name: "Student", variable_name: "student", value: student },
            { display_name: "Paid by", variable_name: "billing_name", value: text(body?.billingName) || student },
            { display_name: "Programme", variable_name: "programme", value: course.title },
            { display_name: "Training type", variable_name: "training_type", value: mode.label },
            { display_name: "Phone", variable_name: "phone", value: text(body?.phone, 40) },
          ],
        },
      },
    });
    return Response.json({ success: true, accessCode: data.access_code, reference: data.reference });
  } catch (error) {
    return errorResponse(error);
  }
}
