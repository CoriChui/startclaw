'use client';

import { useCallback } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useDeployments } from '@/lib/hooks/use-deployments';

export function useOnboarding() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const { data: deployments, isLoading: isDeploymentsLoading } = useDeployments();

  const isLoading = isAuthLoading || isDeploymentsLoading;

  const showOnboarding =
    !isLoading &&
    user?.activeSubscriptionCount === 0 &&
    Array.isArray(deployments) &&
    deployments.length === 0;

  const clearOnboarding = useCallback(() => {
    try {
      localStorage.removeItem('startclaw_pending_deployment_id');
    } catch {
      // localStorage unavailable
    }
  }, []);

  return {
    showOnboarding,
    isLoading,
    clearOnboarding,
  };
}
