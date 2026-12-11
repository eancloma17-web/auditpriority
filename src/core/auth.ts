import { defaultDb, type AuditPriorityDB } from './schema';
import type { LocalUserRecord, SafeUserView, UserRole } from './types';

const SESSION_STORAGE_KEY = 'auditpriority_demo_session_user_id';

export interface DemoAccountPreset {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  summary: string;
}

export const DEMO_ACCOUNT_PRESETS: readonly DemoAccountPreset[] = [
  {
    username: 'planner',
    password: 'planner-demo',
    displayName: 'Sample',
    role: 'Planner',
    summary: 'Imports/edits awards, runs scoring & optimizer, updates review statuses.',
  },
  {
    username: 'viewer',
    password: 'viewer-demo',
    displayName: 'Sample',
    role: 'Viewer',
    summary: 'Read-only access to dashboard, scores, plans, recommendations, and reports.',
  },
  {
    username: 'admin',
    password: 'admin-demo',
    displayName: 'Sample',
    role: 'Admin',
    summary: 'Manages local demo user accounts and role assignments; read-only on pipeline.',
  },
];

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return toHex(new Uint8Array(digest));
}

export async function createCredentialVerifier(
  username: string,
  password: string,
): Promise<string> {
  const normalizedUser = username.trim().toLowerCase();
  const salt = `auditpriority-demo-v1:${normalizedUser}`;
  const hash = await sha256Hex(`${salt}:${password}`);
  return `sha256$${salt}$${hash}`;
}

export async function verifyCredential(
  username: string,
  password: string,
  verifier: string,
): Promise<boolean> {
  const expected = await createCredentialVerifier(username, password);
  return expected === verifier;
}

export function toSafeUser(user: LocalUserRecord): SafeUserView {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    active: user.active,
  };
}

export async function seedDefaultUsers(db: AuditPriorityDB = defaultDb): Promise<void> {
  const existingCount = await db.users.count();
  if (existingCount > 0) {
    const existingUsers = await db.users.toArray();
    await db.users.bulkPut(
      existingUsers.map((user) => ({
        ...user,
        displayName: 'Sample',
      })),
    );
    return;
  }

  const seeded: LocalUserRecord[] = [];
  for (const preset of DEMO_ACCOUNT_PRESETS) {
    seeded.push({
      id: `user-${preset.username}`,
      username: preset.username,
      displayName: preset.displayName,
      role: preset.role,
      active: true,
      credentialVerifier: await createCredentialVerifier(preset.username, preset.password),
    });
  }

  await db.users.bulkPut(seeded);
}

export async function authenticateDemoUser(
  username: string,
  password: string,
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView> {
  await seedDefaultUsers(db);
  const normalized = username.trim().toLowerCase();
  if (!normalized || !password) {
    throw new Error('Username and password are required.');
  }

  const user = await db.users.where('username').equals(normalized).first();
  if (!user) {
    throw new Error('Invalid demo credentials.');
  }
  if (!user.active) {
    throw new Error('This demo account has been deactivated by an Admin.');
  }

  const ok = await verifyCredential(normalized, password, user.credentialVerifier);
  if (!ok) {
    throw new Error('Invalid demo credentials.');
  }

  return toSafeUser(user);
}

export async function resolveSessionUser(
  sessionUserId: string | null | undefined,
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView | null> {
  if (!sessionUserId) {
    return null;
  }
  await seedDefaultUsers(db);
  const user = await db.users.get(sessionUserId);
  if (!user || !user.active) {
    return null;
  }
  return toSafeUser(user);
}

export async function assertAuthorizedRole(
  sessionUserId: string | null | undefined,
  allowedRoles: readonly UserRole[],
  actionLabel: string,
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView> {
  const user = await resolveSessionUser(sessionUserId, db);
  if (!user) {
    throw new Error(`Authentication required to ${actionLabel}. Please sign in with an active demo account.`);
  }
  if (!allowedRoles.includes(user.role)) {
    throw new Error(
      `Access denied: role "${user.role}" cannot ${actionLabel}. Required role: ${allowedRoles.join(' or ')}.`,
    );
  }
  return user;
}

export async function listUsers(
  sessionUserId: string | null | undefined,
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView[]> {
  await assertAuthorizedRole(sessionUserId, ['Admin'], 'view local demo accounts', db);
  const all = await db.users.toArray();
  return all
    .sort((a, b) => a.username.localeCompare(b.username))
    .map(toSafeUser);
}

export async function createLocalUser(
  sessionUserId: string | null | undefined,
  input: {
    username: string;
    displayName: string;
    role: UserRole;
    password: string;
  },
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView> {
  await assertAuthorizedRole(sessionUserId, ['Admin'], 'create demo user accounts', db);

  const username = input.username.trim().toLowerCase();
  const displayName = 'Sample';
  const password = input.password;

  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('Username must be 3–32 characters (letters, numbers, dot, underscore, hyphen).');
  }
  if (password.length < 4) {
    throw new Error('Demo password must be at least 4 characters.');
  }

  const existing = await db.users.where('username').equals(username).first();
  if (existing) {
    throw new Error(`Username "${username}" already exists.`);
  }

  const newUser: LocalUserRecord = {
    id: `user-${globalThis.crypto.randomUUID()}`,
    username,
    displayName,
    role: input.role,
    active: true,
    credentialVerifier: await createCredentialVerifier(username, password),
  };

  await db.users.add(newUser);
  return toSafeUser(newUser);
}

async function countActiveAdmins(db: AuditPriorityDB): Promise<number> {
  const users = await db.users.toArray();
  return users.filter((u) => u.active && u.role === 'Admin').length;
}

export async function updateLocalUserRole(
  sessionUserId: string | null | undefined,
  targetUserId: string,
  nextRole: UserRole,
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView> {
  await assertAuthorizedRole(sessionUserId, ['Admin'], 'change user roles', db);

  const target = await db.users.get(targetUserId);
  if (!target) {
    throw new Error('Target demo user not found.');
  }

  if (target.role === 'Admin' && target.active && nextRole !== 'Admin') {
    const activeAdmins = await countActiveAdmins(db);
    if (activeAdmins <= 1) {
      throw new Error('Cannot demote the last active Admin account.');
    }
  }

  const updated: LocalUserRecord = { ...target, role: nextRole };
  await db.users.put(updated);
  return toSafeUser(updated);
}

export async function setLocalUserActive(
  sessionUserId: string | null | undefined,
  targetUserId: string,
  active: boolean,
  db: AuditPriorityDB = defaultDb,
): Promise<SafeUserView> {
  await assertAuthorizedRole(sessionUserId, ['Admin'], 'activate or deactivate users', db);

  const target = await db.users.get(targetUserId);
  if (!target) {
    throw new Error('Target demo user not found.');
  }

  if (!active && target.role === 'Admin' && target.active) {
    const activeAdmins = await countActiveAdmins(db);
    if (activeAdmins <= 1) {
      throw new Error('Cannot deactivate the last active Admin account.');
    }
  }

  const updated: LocalUserRecord = { ...target, active };
  await db.users.put(updated);
  return toSafeUser(updated);
}

export async function deleteLocalUser(
  sessionUserId: string | null | undefined,
  targetUserId: string,
  db: AuditPriorityDB = defaultDb,
): Promise<void> {
  await assertAuthorizedRole(sessionUserId, ['Admin'], 'remove demo user accounts', db);

  const target = await db.users.get(targetUserId);
  if (!target) {
    throw new Error('Target demo user not found.');
  }

  if (target.role === 'Admin' && target.active) {
    const activeAdmins = await countActiveAdmins(db);
    if (activeAdmins <= 1) {
      throw new Error('Cannot remove the last active Admin account.');
    }
  }

  await db.users.delete(targetUserId);
}

export function getStoredSessionUserId(): string | null {
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredSessionUserId(userId: string | null): void {
  try {
    if (userId) {
      window.localStorage.setItem(SESSION_STORAGE_KEY, userId);
    } else {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}
