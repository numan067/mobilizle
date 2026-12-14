# Security Specification — Mobilizle TV Firestore Rules

## 1. Data Invariants
1. **Default Deny**: All unmatched paths are strictly denied (`allow read, write: if false`).
2. **PII Isolation (`/members/{memberId}`)**: Emails, first names, and last names are readable ONLY by the document owner (`request.auth.uid == memberId`) or a verified Admin (`isAdmin()`). `list` is strictly limited to `isAdmin()`.
3. **No Self-Approval or Role Escalation**: On `create` of `/members/{memberId}`, the user MUST set `uid == request.auth.uid`, `status == 'pending'`, and `role == 'member'`. Users cannot modify `status`, `role`, `uid`, or `createdAt` on update.
4. **Approved-Only Member Broadcasts (`/memberChannels/{channelId}`)**: Only verified admins or verified users whose `/members/{uid}` document exists with `status == 'approved'` can read/list `/memberChannels`. Only verified admins can create, update, or delete `/memberChannels`.
5. **Verified Identity & Strict Timestamps**: All writes require `request.auth != null && request.auth.token.email_verified == true`, exact server timestamps (`request.time`), strict `hasAll` / `hasOnly` key allowlists, and `.size()` limits on every string field.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Approval on Create**: `{ uid: "u1", firstName: "Ali", lastName: "Can", email: "a@b.com", status: "approved", role: "member", createdAt: NOW, updatedAt: NOW }`
2. **Self-Admin Role Escalation on Create**: `{ uid: "u1", firstName: "Ali", lastName: "Can", email: "a@b.com", status: "pending", role: "admin", createdAt: NOW, updatedAt: NOW }`
3. **Shadow Ghost Field on Member Create**: `{ ...validMember, isVerified: true }`
4. **Member Self-Update Status to Approved**: `update({ status: "approved", updatedAt: NOW })` as non-admin owner.
5. **Identity Spoofing on Create**: User `u1` creating `/members/u2` with `uid: "u2"`.
6. **PII Blanket Read / List**: Authenticated non-admin `u1` calling `get(/members/u2)` or `list(/members)`.
7. **Unverified Admin Email Spoof**: Request with `email: "numan067@gmail.com"` and `email_verified: false`.
8. **Pending Member Reading Exclusive Channels**: User with `status: "pending"` calling `list(/memberChannels)` or `get(/memberChannels/ch1)`.
9. **Non-Admin Creating Member Channel**: Approved member calling `create(/memberChannels/ch1)`.
10. **ID Poisoning**: Document ID containing spaces/symbols or >128 chars (`../../../etc`).
11. **Value Poisoning (Oversized String)**: `firstName` with 500 characters or `streamUrl` with `javascript:alert(1)`.
12. **Client-Forged Timestamp / Immutable Field Mutation**: Updating `createdAt` or `uid` on `/members/u1`.
