/**
 * Declarative security test cases verifying the "Dirty Dozen" adversarial payloads
 * against firestore.rules for Mobilizle TV.
 */
export interface SecurityTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOWED';
  actor: 'unauthenticated' | 'pendingMember' | 'approvedMember' | 'unverifiedAdminSpoof' | 'verifiedAdmin';
  rationale: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Reject self-approval on member registration',
    collection: '/members/u1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'incoming().status must equal "pending" on create for non-admins.',
  },
  {
    id: 2,
    name: 'Reject self-assigned admin role on member registration',
    collection: '/members/u1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'incoming().role must equal "member" on create.',
  },
  {
    id: 3,
    name: 'Reject shadow field injection on member create',
    collection: '/members/u1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'hasOnly() rejects undeclared ghost fields.',
  },
  {
    id: 4,
    name: 'Reject member self-updating status to approved',
    collection: '/members/u1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'Non-admin update affectedKeys() only allows firstName, lastName, updatedAt.',
  },
  {
    id: 5,
    name: 'Reject cross-user member creation (identity spoofing)',
    collection: '/members/u2',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'memberId and incoming().uid must equal request.auth.uid.',
  },
  {
    id: 6,
    name: 'Reject non-admin PII get or list on /members',
    collection: '/members',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    actor: 'approvedMember',
    rationale: 'Only verified admins can list /members.',
  },
  {
    id: 7,
    name: 'Reject unverified email spoof claiming admin email',
    collection: '/members',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    actor: 'unverifiedAdminSpoof',
    rationale: 'isAdmin() strictly mandates request.auth.token.email_verified == true.',
  },
  {
    id: 8,
    name: 'Reject pending member listing /memberChannels',
    collection: '/memberChannels',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'isApprovedMember() verifies status == "approved" in /members/{uid}.',
  },
  {
    id: 9,
    name: 'Reject approved member creating /memberChannels',
    collection: '/memberChannels/ch1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'approvedMember',
    rationale: 'Only verified admins may write /memberChannels.',
  },
  {
    id: 10,
    name: 'Reject invalid document ID characters',
    collection: '/memberChannels/bad id!',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'verifiedAdmin',
    rationale: 'isValidId() enforces ^[a-zA-Z0-9_\\-]+$ and <= 128 chars.',
  },
  {
    id: 11,
    name: 'Reject invalid streamUrl scheme or oversized name',
    collection: '/memberChannels/ch1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    actor: 'verifiedAdmin',
    rationale: 'isValidMemberChannel enforces https?:// pattern and maxLength bounds.',
  },
  {
    id: 12,
    name: 'Reject mutating immutable createdAt or uid fields',
    collection: '/members/u1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    actor: 'pendingMember',
    rationale: 'incoming().uid == existing().uid and incoming().createdAt == existing().createdAt.',
  },
];
