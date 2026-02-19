'use client';

import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '@/lib/auth-context';

export default function AuthTestPage() {
  const { user, isLoading, isAuthenticated, loginWithGoogle, logout } = useAuth();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6">
      <h1 className="text-3xl font-bold">Auth Test</h1>

      {isLoading && <p>Loading...</p>}

      {!isLoading && !isAuthenticated && (
        <GoogleLogin
          onSuccess={async (response) => {
            if (response.credential) {
              await loginWithGoogle(response.credential);
            }
          }}
          onError={() => {
            console.error('Google login failed');
          }}
          theme="filled_black"
          size="large"
        />
      )}

      {isAuthenticated && user && (
        <div className="flex flex-col items-center gap-4">
          {user.avatarUrl && (
            <img src={user.avatarUrl} alt={user.name ?? ''} className="h-16 w-16 rounded-full" />
          )}
          <p className="text-lg">{user.name}</p>
          <p className="text-muted-foreground">{user.email}</p>
          <p>
            Subscriptions: <span className="font-bold">{user.activeSubscriptionCount}</span>
          </p>
          <button
            onClick={logout}
            className="rounded bg-red-600 px-4 py-2 text-white hover:bg-red-700"
          >
            Logout
          </button>
        </div>
      )}
    </main>
  );
}
