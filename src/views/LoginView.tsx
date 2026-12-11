import { useState, type FormEvent } from 'react';
import {
  authenticateDemoUser,
  DEMO_ACCOUNT_PRESETS,
  type DemoAccountPreset,
} from '../core/auth';
import { AUTH_DISCLAIMER, REVIEW_DISCLAIMER, type SafeUserView } from '../core/types';

interface LoginViewProps {
  onLoginSuccess: (user: SafeUserView) => void;
}

export function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('planner');
  const [password, setPassword] = useState('planner-demo');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const runLogin = async (u: string, p: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const user = await authenticateDemoUser(u, p);
      onLoginSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runLogin(username, password);
  };

  const handleQuickRole = async (preset: DemoAccountPreset) => {
    setUsername(preset.username);
    setPassword(preset.password);
    await runLogin(preset.username, preset.password);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Crisp Deep-Emerald Institutional Header Band */}
      <div className="bg-[#063B2E] px-4 py-10 text-white sm:py-12">
        <div className="mx-auto max-w-4xl">
          <p className="text-xs font-medium text-emerald-200">
            Caraga State University · Business Intelligence and Analytics
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white text-balance">
            AuditPriority PH
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-emerald-100/90">
            Prescriptive analytics for public procurement review planning: collect award
            records, score at exact centavo thresholds, and select the optimal set of reviews
            under a fixed staff-hour budget.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 py-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          {/* Sign-In Form */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
            <h2 className="text-base font-semibold text-slate-900">Sign in</h2>
            <p className="mt-1 text-xs text-slate-500">{AUTH_DISCLAIMER}</p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-medium text-slate-700"
                >
                  Username
                </label>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Demo password
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-800"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </section>

          {/* One-Click Role Presets */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
            <h2 className="text-base font-semibold text-slate-900">Quick Demo Roles</h2>
            <p className="mt-1 text-xs text-slate-500">
              Choose a role to explore the workflow immediately. Permissions are enforced in
              both the interface and data service layer.
            </p>

            <div className="mt-4 divide-y divide-slate-200 border-t border-slate-200">
              {DEMO_ACCOUNT_PRESETS.map((preset) => (
                <div
                  key={preset.username}
                  className="flex items-center justify-between gap-4 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {preset.role}
                      <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                        {preset.username} / {preset.password}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{preset.summary}</p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleQuickRole(preset)}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-emerald-700 hover:bg-emerald-50 hover:text-emerald-900 whitespace-nowrap shrink-0"
                  >
                    Use {preset.role}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>

        <footer className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-500">
          {REVIEW_DISCLAIMER}
        </footer>
      </div>
    </div>
  );
}
