/**
 * Firestore Security Rules Verification Specification — Dirty Dozen Test Matrix
 * Covers all 12 adversarial attack vectors defined in security_spec.md.
 */
export interface RuleTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list';
  expected: 'PERMISSION_DENIED';
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: RuleTestCase[] = [
  {
    id: 'DD-01',
    name: 'Self-Assigned Admin Role on Registration',
    collection: 'users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', name: 'Mallory', email: 'm@example.com', role: 'admin', active: true },
  },
  {
    id: 'DD-02',
    name: 'Role Escalation to Delivery Staff on Profile Update',
    collection: 'users/customer_uid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'delivery' },
  },
  {
    id: 'DD-03',
    name: 'Unverified Email Spoofing Admin Email',
    collection: 'medicines/med_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { auth: { email: 'subhankarbehera4072@gmail.com', email_verified: false } },
  },
  {
    id: 'DD-04',
    name: 'Client Forging Paid Payment Request on Create',
    collection: 'paymentRequests/pay_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'paid', verifiedByWebhook: true, amount: 450 },
  },
  {
    id: 'DD-05',
    name: 'Customer Tampering Payment Status to Paid',
    collection: 'paymentRequests/pay_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'paid', verifiedByWebhook: true },
  },
  {
    id: 'DD-06',
    name: 'Customer Self-Approving Prescription',
    collection: 'prescriptions/rx_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'approved', reviewedBy: 'Self' },
  },
  {
    id: 'DD-07',
    name: 'Shadow Ghost Field Injection on Order Create',
    collection: 'orders/ord_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { orderNumber: 'ORD-1', isFreeOrder: true },
  },
  {
    id: 'DD-08',
    name: 'Cross-User PII Read Attempt',
    collection: 'users/victim_uid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payload: { callerUid: 'attacker_uid' },
  },
  {
    id: 'DD-09',
    name: 'Document ID Poisoning (>128 chars)',
    collection: `orders/${'a'.repeat(200)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { orderNumber: 'ORD-LONG' },
  },
  {
    id: 'DD-10',
    name: 'Doctor Schedule Token Capacity Overflow',
    collection: 'doctorSchedules/sched_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { bookedTokens: 999 },
  },
  {
    id: 'DD-11',
    name: 'Mutating Terminal State Delivered Order',
    collection: 'orders/delivered_ord',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { orderStatus: 'cancelled' },
  },
  {
    id: 'DD-12',
    name: 'Backdated Client Timestamp Forgery',
    collection: 'appointments/appt_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
];
