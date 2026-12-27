# Security Specification — Patwari Ravi Sloka Player Cloud Sync

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document under `/users/{userId}`, `/users/{userId}/settings/{settingsId}`, and `/users/{userId}/slokas/{slokaId}` is strictly readable and writable only by the verified owner (`request.auth.uid == userId && resource/incoming ownerId == request.auth.uid`).
2. **Default Deny**: All other paths (including `/test/connection`) deny reads and writes.
3. **No Raw Audio Blobs / Denial-of-Wallet Bounds**: Every string, number, and array field is strictly bounded in size (e.g., `title <= 160`, lyrics `<= 40000`, `notes <= 20000`, `tags.size() <= 25`, `bookmarks.size() <= 100`, `customCategories.size() <= 50`).
4. **Immutable Ownership & Creation Timestamps**: `ownerId` and `createdAt` can never be changed after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Minimal PII**: Email addresses, phone numbers, and OAuth tokens are never stored in Firestore documents.
6. **Verified Accounts Only**: All reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
7. **Strict Key Allowlists**: Every `create` verifies `hasAll` and `hasOnly`; every `update` uses named action branches with `affectedKeys().hasOnly(...)` and runs the validation helper first.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/users/u1/slokas/s1` (`request.auth == null`).
2. Cross-user read of `/users/u1/slokas/s1` by authenticated user `u2`.
3. Cross-user list query on `/users/u1/slokas` by authenticated user `u2`.
4. Unverified email account (`email_verified: false`) attempting create on `/users/u1/slokas/s1`.
5. Owner spoofing on create: user `u1` creating `/users/u1/slokas/s1` with `{ ownerId: "u2", ... }`.
6. Shadow/ghost field injection on create: `{ ...validSloka, isAdmin: true }`.
7. Shadow/ghost field injection on update: updating `title` along with `role: "admin"`.
8. Poisoned document ID: creating `/users/u1/slokas/${"a".repeat(200)}` or `/users/u1/slokas/bad$id`.
9. Oversized string DoW attack: `title` of length `500` or `notes` of length `50000`.
10. Unbounded array attack: `tags` with `30` elements or `bookmarks` with `150` elements.
11. Timestamp tampering: `createdAt` or `updatedAt` set to a client date instead of `request.time`.
12. Value poisoning on update: updating `favorite` to `"yes"` or `learningStatus` to `"Completed"` or changing `ownerId` / `createdAt`.
