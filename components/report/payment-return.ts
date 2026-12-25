// Back from Stripe: whether the payment has been confirmed yet, read from
// /api/report without asking for a report (each POST can start a paid model run).

export interface ReportRead {
  status: number;
  payment_required?: boolean | undefined;
}

export async function readStatus(res: Response): Promise<ReportRead> {
  const body = (await res.json().catch(() => null)) as { payment_required?: boolean } | null;
  return { status: res.status, payment_required: body?.payment_required };
}

/**
 * Pure: whether a read of /api/report says nothing is left to pay: the
 * report is there, or it is missing and the server says no payment is
 * needed. A failed read says nothing.
 */
export function paymentConfirmed(read: ReportRead): boolean {
  if (read.status === 200) return true;
  return read.status === 404 && read.payment_required === false;
}
