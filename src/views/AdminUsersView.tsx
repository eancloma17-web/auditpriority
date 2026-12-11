import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  createLocalUser,
  deleteLocalUser,
  listUsers,
  setLocalUserActive,
  updateLocalUserRole,
} from '../core/auth';
import { AUTH_DISCLAIMER, type SafeUserView, type UserRole } from '../core/types';

interface AdminUsersViewProps {
  user: SafeUserView;
  onSessionRefresh: () => Promise<void>;
}

export function AdminUsersView({ user, onSessionRefresh }: AdminUsersViewProps) {
  const [users, setUsers] = useState<SafeUserView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New user form
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('Viewer');
  const [password, setPassword] = useState('');

  // Confirm delete modal
  const [pendingDelete, setPendingDelete] = useState<SafeUserView | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listUsers(user.id);
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load local demo users.');
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    if (user.role === 'Admin') {
      loadUsers();
    }
  }, [user.role, loadUsers]);

  if (user.role !== 'Admin') {
    return (
      <section
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-900"
      >
        <h2 className="font-semibold">Admin Role Required</h2>
        <p className="mt-1 text-xs">
          Local demo user management is restricted to active Admin accounts.
        </p>
      </section>
    );
  }

  const activeAdminCount = users.filter((u) => u.active && u.role === 'Admin').length;

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createLocalUser(user.id, {
        username,
        displayName,
        role,
        password,
      });
      setUsername('');
      setDisplayName('');
      setRole('Viewer');
      setPassword('');
      await loadUsers();
      setNotice(`Added local demo account "@${created.username}" with role ${created.role}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (target: SafeUserView, nextRole: UserRole) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateLocalUserRole(user.id, target.id, nextRole);
      await loadUsers();
      await onSessionRefresh();
      setNotice(`Updated "@${target.username}" role to ${nextRole}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change role.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (target: SafeUserView) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await setLocalUserActive(user.id, target.id, !target.active);
      await loadUsers();
      await onSessionRefresh();
      setNotice(
        `${!target.active ? 'Activated' : 'Deactivated'} demo account "@${target.username}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change account status.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteLocalUser(user.id, pendingDelete.id);
      setPendingDelete(null);
      await loadUsers();
      await onSessionRefresh();
      setNotice(`Removed local demo account "@${pendingDelete.username}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove user.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">
          Local Demo User Management
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {AUTH_DISCLAIMER} Manage demo roles here; the system prevents removing, demoting, or
          deactivating the last active Admin.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Create User Form */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Add Local Demo Account
          </h3>
          <form onSubmit={handleCreateUser} className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="new-username" className="block text-xs font-medium text-slate-700">
                Username
              </label>
              <input
                id="new-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. auditor01"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-display-name" className="block text-xs font-medium text-slate-700">
                Display name
              </label>
              <input
                id="new-display-name"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Ana Lim"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="new-role" className="block text-xs font-medium text-slate-700">
                Role
              </label>
              <select
                id="new-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              >
                <option value="Viewer">Viewer (Read-only)</option>
                <option value="Planner">Planner (Data, Scoring, Optimizer, Decisions)</option>
                <option value="Admin">Admin (Local User Management)</option>
              </select>
            </div>

            <div>
              <label htmlFor="new-password" className="block text-xs font-medium text-slate-700">
                Demo password
              </label>
              <input
                id="new-password"
                type="password"
                required
                minLength={4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 4 characters"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? 'Creating…' : 'Create Demo User'}
            </button>
          </form>
        </section>

        {/* Users Table */}
        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Registered Local Demo Users ({users.length})
            </h3>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              Active Admins: {activeAdminCount}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading users…</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-medium">User</th>
                    <th className="px-4 py-2.5 font-medium">Role</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => {
                    const isLastActiveAdmin =
                      u.role === 'Admin' && u.active && activeAdminCount <= 1;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {u.displayName}
                            {u.id === user.id && (
                              <span className="ml-1.5 font-normal text-emerald-700">(You)</span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">@{u.username}</div>
                        </td>
                        <td className="px-4 py-3">
                          <label htmlFor={`role-${u.id}`} className="sr-only">
                            Role for {u.username}
                          </label>
                          <select
                            id={`role-${u.id}`}
                            value={u.role}
                            disabled={busy || isLastActiveAdmin}
                            title={
                              isLastActiveAdmin
                                ? 'Cannot demote the last active Admin'
                                : 'Change demo role'
                            }
                            onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            <option value="Admin">Admin</option>
                            <option value="Planner">Planner</option>
                            <option value="Viewer">Viewer</option>
                          </select>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={
                              u.active
                                ? 'font-semibold text-emerald-700'
                                : 'font-medium text-slate-400'
                            }
                          >
                            {u.active ? 'Active' : 'Inactive'}
                          </span>
                          {isLastActiveAdmin && (
                            <div className="text-[11px] text-slate-400">Protected last admin</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy || isLastActiveAdmin}
                              aria-label={`${u.active ? 'Deactivate' : 'Activate'} ${u.username}`}
                              onClick={() => handleToggleActive(u)}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {u.active ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              disabled={busy || isLastActiveAdmin}
                              aria-label={`Remove ${u.username}`}
                              onClick={() => setPendingDelete(u)}
                              className="rounded p-1 text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ConfirmModal
        open={pendingDelete !== null}
        title={`Remove demo user "@${pendingDelete?.username ?? ''}"?`}
        description="This removes the local demo account from IndexedDB. Existing score runs and saved plans are unaffected."
        confirmLabel="Remove User"
        tone="danger"
        busy={busy}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
