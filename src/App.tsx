/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { LayoutShell, type NavRoute } from './components/LayoutShell';
import {
  authenticateDemoUser,
  getStoredSessionUserId,
  resolveSessionUser,
  seedDefaultUsers,
  setStoredSessionUserId,
} from './core/auth';
import {
  getActivePlan,
  getActiveRun,
  listAwards,
  listPlans,
  listRuns,
  progress as getPipelineProgress,
} from './core/pipeline';
import type {
  AwardRecord,
  PipelineProgress,
  PlanRecord,
  SafeUserView,
  ScoreRunRecord,
} from './core/types';
import { AdminUsersView } from './views/AdminUsersView';
import { DashboardView } from './views/DashboardView';
import { DataView } from './views/DataView';
import { LoginView } from './views/LoginView';
import { OptimizerView } from './views/OptimizerView';
import { RecommendationsView } from './views/RecommendationsView';
import { ReportsView } from './views/ReportsView';
import { ScoringView } from './views/ScoringView';

const INITIAL_PROGRESS: PipelineProgress = {
  revision: 0,
  awardCount: 0,
  datasetKind: null,
  datasetLabel: '',
  scoreId: null,
  planId: null,
  hasHistoricalPlans: false,
  steps: {
    data: 'pending',
    scoring: 'blocked',
    optimizer: 'blocked',
    recommendations: 'blocked',
    reports: 'blocked',
  },
  staleReason: null,
};

export default function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<SafeUserView | null>(null);
  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');

  const [pipelineProgress, setPipelineProgress] =
    useState<PipelineProgress>(INITIAL_PROGRESS);
  const [awards, setAwards] = useState<AwardRecord[]>([]);
  const [runs, setRuns] = useState<ScoreRunRecord[]>([]);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [activeRun, setActiveRun] = useState<ScoreRunRecord | null>(null);
  const [activePlan, setActivePlan] = useState<PlanRecord | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const refreshWorkspace = useCallback(async () => {
    const [nextProgress, nextAwards, nextRuns, nextPlans, nextActiveRun, nextActivePlan] =
      await Promise.all([
        getPipelineProgress(),
        listAwards(),
        listRuns(),
        listPlans(),
        getActiveRun(),
        getActivePlan(),
      ]);

    setPipelineProgress(nextProgress);
    setAwards(nextAwards);
    setRuns(nextRuns);
    setPlans(nextPlans);
    setActiveRun(nextActiveRun);
    setActivePlan(nextActivePlan);
    setSelectedPlanId((prev) => {
      if (prev && nextPlans.some((p) => p.id === prev)) {
        return prev;
      }
      return nextActivePlan?.id ?? nextPlans[0]?.id ?? null;
    });
  }, []);

  const refreshSession = useCallback(async () => {
    const storedId = getStoredSessionUserId();
    const resolved = await resolveSessionUser(storedId);
    setUser(resolved);
    if (!resolved) {
      setStoredSessionUserId(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await seedDefaultUsers();
        const params = new URLSearchParams(window.location.search);
        const storedId = getStoredSessionUserId();
        let resolved = await resolveSessionUser(storedId);

        if (!resolved && params.get('autostart') === '1') {
          resolved = await authenticateDemoUser('planner', 'planner-demo');
          setStoredSessionUserId(resolved.id);
        }

        if (!cancelled) {
          setUser(resolved);
          await refreshWorkspace();
        }
      } catch (err) {
        if (!cancelled) {
          setBootError(
            err instanceof Error
              ? err.message
              : 'Failed to initialize local IndexedDB persistence.',
          );
        }
      } finally {
        if (!cancelled) {
          setBootstrapping(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshWorkspace]);

  const handleLoginSuccess = async (loggedInUser: SafeUserView) => {
    setStoredSessionUserId(loggedInUser.id);
    setUser(loggedInUser);
    setActiveRoute('dashboard');
    await refreshWorkspace();
  };

  const handleSignOut = () => {
    setStoredSessionUserId(null);
    setUser(null);
    setActiveRoute('dashboard');
  };

  const handleNavigate = (route: NavRoute) => {
    if (route === 'admin-users' && user?.role !== 'Admin') {
      return;
    }
    setActiveRoute(route);
  };

  const handleOpenReport = (planId: string) => {
    setSelectedPlanId(planId);
    setActiveRoute('reports');
  };

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-sm text-slate-600">
        Initializing AuditPriority PH local workspace…
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-sm text-red-900">
          <h1 className="font-semibold">Workspace Initialization Error</h1>
          <p className="mt-2 text-xs text-red-700">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <LayoutShell
      user={user}
      activeRoute={activeRoute}
      progress={pipelineProgress}
      onNavigate={handleNavigate}
      onSignOut={handleSignOut}
    >
      {activeRoute === 'dashboard' && (
        <DashboardView
          user={user}
          awards={awards}
          progress={pipelineProgress}
          activeRun={activeRun}
          activePlan={activePlan}
          plans={plans}
          onNavigate={handleNavigate}
          onOpenReport={handleOpenReport}
          onWorkspaceMutated={async (planId) => {
            if (planId) setSelectedPlanId(planId);
            await refreshWorkspace();
          }}
        />
      )}

      {activeRoute === 'data' && (
        <DataView
          user={user}
          awards={awards}
          progress={pipelineProgress}
          onDataChanged={refreshWorkspace}
          onGoToScoring={() => handleNavigate('scoring')}
        />
      )}

      {activeRoute === 'scoring' && (
        <ScoringView
          user={user}
          progress={pipelineProgress}
          activeRun={activeRun}
          runs={runs}
          onScored={refreshWorkspace}
          onGoToData={() => handleNavigate('data')}
          onGoToOptimizer={() => handleNavigate('optimizer')}
        />
      )}

      {activeRoute === 'optimizer' && (
        <OptimizerView
          user={user}
          progress={pipelineProgress}
          activeRun={activeRun}
          activePlan={activePlan}
          plans={plans}
          onPlanGenerated={async (planId) => {
            setSelectedPlanId(planId);
            await refreshWorkspace();
          }}
          onGoToScoring={() => handleNavigate('scoring')}
          onGoToRecommendations={() => handleNavigate('recommendations')}
          onOpenReport={handleOpenReport}
        />
      )}

      {activeRoute === 'recommendations' && (
        <RecommendationsView
          user={user}
          progress={pipelineProgress}
          plans={plans}
          selectedPlanId={selectedPlanId}
          onSelectPlanId={setSelectedPlanId}
          onStatusUpdated={refreshWorkspace}
          onGoToOptimizer={() => handleNavigate('optimizer')}
          onOpenReport={handleOpenReport}
        />
      )}

      {activeRoute === 'reports' && (
        <ReportsView
          progress={pipelineProgress}
          plans={plans}
          selectedPlanId={selectedPlanId}
          onSelectPlanId={setSelectedPlanId}
          onGoToOptimizer={() => handleNavigate('optimizer')}
        />
      )}

      {activeRoute === 'admin-users' && (
        <AdminUsersView user={user} onSessionRefresh={refreshSession} />
      )}
    </LayoutShell>
  );
}
