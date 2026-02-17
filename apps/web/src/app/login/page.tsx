'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GoogleLogin, type CredentialResponse } from '@react-oauth/google';
import { useAuth } from '@/lib/auth-context';

export default function LoginPage() {
  const { login, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace('/dashboard');
    }
  }, [isAuthenticated, isLoading, router]);

  async function handleSuccess(response: CredentialResponse) {
    const idToken = response.credential;
    if (!idToken) {
      setError('No credential received from Google');
      return;
    }

    try {
      setError(null);
      await login(idToken);
      router.replace('/dashboard');
    } catch {
      setError('Failed to sign in. Please try again.');
    }
  }

  function handleError() {
    setError('Google Sign-In failed. Please try again.');
  }

  if (isLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground">Loading...</p>
      </main>
    );
  }

  if (isAuthenticated) {
    return null;
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8">
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-3xl font-bold tracking-tight">StartClaw.ai</h1>
        <p className="text-muted-foreground">
          Deploy AI-powered Telegram bots in one click
        </p>
      </div>

      <div className="flex flex-col items-center gap-4">
        <GoogleLogin onSuccess={handleSuccess} onError={handleError} />
        {error && (
          <p className="text-sm text-destructive">{error}</p>
        )}
      </div>
    </main>
  );
}
