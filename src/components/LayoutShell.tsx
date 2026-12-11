import { useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import {
  AUTH_DISCLAIMER,
  REVIEW_DISCLAIMER,
  type PipelineProgress,
  type SafeUserView,
} from '../core/types';
import { PipelineBar } from './PipelineBar';

export type NavRoute =
  | 'dashboard'
  | 'data'
  | 'scoring'
  | 'optimizer'
  | 'recommendations'
  | 'reports'
  | 'admin-users';

interface LayoutShellProps {
  user: SafeUserView;
  activeRoute: NavRoute;
  progress: PipelineProgress;
  onNavigate: (route: NavRoute) => void;
  onSignOut: () => void;
  children: ReactNode;
}

const ROUTE_TITLES: Record<NavRoute, string> = {
  dashboard: 'Dashboard',
  data: 'Data Intake',
  scoring: 'Scoring',
  optimizer: 'Optimizer',
  recommendations: 'Recommendations',
  reports: 'Reports',
  'admin-users': 'Admin Users',
};

export function LayoutShell({
  user,
  activeRoute,
  progress,
  onNavigate,
  onSignOut,
  children,
}: LayoutShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (route: NavRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
  };

  const navLinkClass = (route: NavRoute) =>
    `flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
      activeRoute === route
        ? 'bg-emerald-700 text-white'
        : 'text-emerald-100/85 hover:bg-white/10 hover:text-white'
    }`;

  const datasetLabelText =
    progress.awardCount === 0
      ? 'No dataset loaded'
      : `${progress.datasetKind === 'synthetic' ? 'Synthetic' : 'Real'} · ${progress.datasetLabel} (${progress.awardCount} records)`;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[#063B2E] text-white">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="text-left text-base font-bold tracking-tight text-white whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            AuditPriority PH
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-md p-1.5 text-emerald-100 hover:bg-white/10 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Main navigation" className="px-3 py-5 space-y-6">
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-medium text-emerald-200/70">Start</p>
            <button
              type="button"
              onClick={() => handleNavClick('dashboard')}
              aria-current={activeRoute === 'dashboard' ? 'page' : undefined}
              className={navLinkClass('dashboard')}
            >
              <span>Dashboard</span>
            </button>
          </div>

          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-medium text-emerald-200/70">
              Prescriptive Pipeline
            </p>
            <button
              type="button"
              onClick={() => handleNavClick('data')}
              aria-current={activeRoute === 'data' ? 'page' : undefined}
              className={navLinkClass('data')}
            >
              <span>Data</span>
              <span className="font-mono text-xs opacity-75 tabular-nums">
                {progress.awardCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('scoring')}
              aria-current={activeRoute === 'scoring' ? 'page' : undefined}
              className={navLinkClass('scoring')}
            >
              <span>Scoring</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('optimizer')}
              aria-current={activeRoute === 'optimizer' ? 'page' : undefined}
              className={navLinkClass('optimizer')}
            >
              <span>Optimizer</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('recommendations')}
              aria-current={activeRoute === 'recommendations' ? 'page' : undefined}
              className={navLinkClass('recommendations')}
            >
              <span>Recommendations</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('reports')}
              aria-current={activeRoute === 'reports' ? 'page' : undefined}
              className={navLinkClass('reports')}
            >
              <span>Reports</span>
            </button>
          </div>

          {user.role === 'Admin' && (
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-medium text-emerald-200/70">
                Administration
              </p>
              <button
                type="button"
                onClick={() => handleNavClick('admin-users')}
                aria-current={activeRoute === 'admin-users' ? 'page' : undefined}
                className={navLinkClass('admin-users')}
              >
                <span>Admin Users</span>
              </button>
            </div>
          )}
        </nav>
      </div>

      <div className="border-t border-white/10 p-4 text-xs">
        <div className="font-semibold text-white truncate">{user.displayName}</div>
        <div className="mt-0.5 text-emerald-200/80">
          @{user.username} · {user.role}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-3 w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 whitespace-nowrap"
        >
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block lg:w-60 lg:shrink-0">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-50 w-72 max-w-[85vw] shadow-xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Single-Row Top Bar */}
        <header className="no-print flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
              {ROUTE_TITLES[activeRoute]}
            </h1>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
            <span className="hidden md:inline font-mono tabular-nums text-slate-500">
              Rev r{progress.revision}
            </span>
            <span className="hidden md:inline text-slate-300" aria-hidden="true">
              ·
            </span>
            <span
              className={`hidden sm:inline font-medium ${
                progress.datasetKind === 'synthetic' ? 'text-amber-800' : 'text-slate-700'
              }`}
            >
              {progress.awardCount === 0
                ? 'Empty workspace'
                : progress.datasetKind === 'synthetic'
                  ? 'Synthetic dataset'
                  : 'Real dataset'}
            </span>
            <span className="hidden sm:inline text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-emerald-800 whitespace-nowrap">
              {user.role}
            </span>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 lg:hidden whitespace-nowrap shrink-0"
            >
              Sign out
            </button>
          </div>
        </header>

        {/* Clean 5-Step Interactive Stepper */}
        <PipelineBar
          progress={progress}
          activeRoute={activeRoute}
          onNavigate={onNavigate}
        />

        {/* Main Content Viewport */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8 print-container">
          {children}
        </main>

        {/* Quiet Single-Line Source & Planning Disclaimer Footer */}
        <footer className="no-print border-t border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 lg:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <span
              className={
                progress.datasetKind === 'synthetic'
                  ? 'font-medium text-amber-800'
                  : 'font-medium text-slate-700'
              }
            >
              {datasetLabelText}
            </span>
            <span className="text-[11px] text-slate-500">
              {REVIEW_DISCLAIMER} · {AUTH_DISCLAIMER}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
