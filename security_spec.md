# Security Specification — Dev Medicine Store Bahanaga

## 1. Data Invariants
1. **Default Deny**: All unmatched Firestore paths are strictly denied (`allow read, write: if false;`).
2. **RBAC Isolation**: Only the bootstrapped admin (`subhankarbehera4072@gmail.com` with `email_verified == true`) or UIDs present in `/admins/{uid}` have administrative access. Users can never self-assign `role: 'admin'` or `role: 'delivery'` on `/users/{userId}`.
3. **PII Isolation**: User profiles, orders, appointments, prescriptions, payment requests, and deliveries can only be read (`get` and `list`) by their verified owner (`customerUid`/`patientUid`/`deliveryStaffUid == request.auth.uid`) or an Admin.
4. **Payment Integrity**: Customers can create `/paymentRequests/{id}` only with `status == 'pending'` and `verifiedByWebhook == false`. Clients can never self-confirm a payment as `'paid'`.
5. **Prescription Gate**: Prescriptions can only be created with `status == 'pending_review'`. Only an authorized Pharmacist/Admin can approve or reject prescriptions.
6. **Inventory & Cost Protection**: Supplier costs, purchase invoices, counter bills, expenses, and batch records are strictly Admin-only.
7. **Temporal & Schema Integrity**: Every document enforces explicit `hasAll`/`hasOnly` keys on create, `affectedKeys().hasOnly(...)` on update, string `.size()` limits, bounded array sizes, and `request.time` timestamp validation.
8. **Terminal State Locking**: Completed/cancelled appointments, delivered/cancelled orders, and paid/cancelled payment requests cannot be modified by non-admins.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Privilege Escalation (Self-Admin)**: `POST /users/{uid}` with `{ role: "admin", ... }`
2. **Privilege Escalation (Self-Delivery)**: `PATCH /users/{uid}` changing `role` from `"customer"` to `"delivery"`
3. **Email Spoofing**: Admin request with `email: "subhankarbehera4072@gmail.com"` and `email_verified: false`
4. **Payment Self-Confirmation**: `POST /paymentRequests/{id}` with `{ status: "paid", verifiedByWebhook: true }`
5. **Payment Status Tampering**: Customer `PATCH /paymentRequests/{id}` changing `status` to `"paid"`
6. **Prescription Self-Approval**: Customer `PATCH /prescriptions/{id}` changing `status` to `"approved"`
7. **Shadow Ghost Field Injection**: `POST /orders/{id}` including unexpected key `isFreeOrder: true`
8. **Cross-User PII Read**: Customer A attempting `GET /users/{customerB}` or `LIST /orders` without `where('customerUid', '==', uidA)`
9. **ID Poisoning**: Creating `/orders/${'a'.repeat(300)}` exceeding `isValidId` 128-char regex constraint
10. **Token Capacity Overflow**: Customer incrementing `doctorSchedules/{id}.bookedTokens` past `maxTokens` or by `+5`
11. **Terminal State Mutation**: Customer cancelling an already `delivered` order or `completed` appointment
12. **Client Timestamp Forgery**: Creating a document with backdated `createdAt: Timestamp(2020-01-01)` instead of `request.time`
