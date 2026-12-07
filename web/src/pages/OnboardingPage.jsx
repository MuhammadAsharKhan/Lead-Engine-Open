import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input } from '../components/ui/Input.jsx';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { needsWorkspaceOnboarding } from '../lib/workspace.js';

export function OnboardingPage() {
  const { status, user, logout } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');

  const save = useMutation({
    mutationFn: (value) => api.updateWorkspace(value),
    onSuccess: (data) => {
      // The PATCH response is the new identity; no second round trip before entering the app.
      queryClient.setQueriesData({ queryKey: ['me'] }, (current) =>
        current ? { ...current, workspace: data.workspace } : current,
      );
      navigate('/', { replace: true });
    },
  });

  if (status === 'loading') return <PageSkeleton />;
  if (status !== 'authenticated') return <Navigate to="/login" replace />;
  if (!needsWorkspaceOnboarding(user.workspace?.name)) return <Navigate to="/" replace />;

  const submit = (event) => {
    event.preventDefault();
    save.mutate(name.trim());
  };

  const message = save.error?.message;

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-bg px-4 py-12 text-ink">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[38rem] -translate-x-1/2 rounded-full bg-primary/15 blur-3xl"
      />
      <div className="relative w-full max-w-md">
        <div className="mb-8 text-center">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-white shadow-sm">
            LE
          </span>
          <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-muted">
            Lead Engine
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-8 shadow-xl shadow-black/5">
          <h1 className="text-2xl font-semibold tracking-tight">Welcome!</h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            What is the name of your company or agency?
          </p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="workspace-name" className="mb-1.5 block text-sm font-medium">
                Workspace name
              </label>
              <Input
                id="workspace-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Acme Talent"
                maxLength={120}
                autoFocus
                autoComplete="organization"
              />
            </div>

            {message ? (
              <p role="alert" className="text-sm text-danger">
                {message}
              </p>
            ) : null}

            <Button type="submit" className="w-full" disabled={save.isPending || !name.trim()}>
              {save.isPending ? 'Setting up...' : 'Create workspace'}
            </Button>
          </form>
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          Signed in as {user.user.email}.{' '}
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="font-medium text-primary hover:underline"
          >
            Logout
          </button>
        </p>
      </div>
    </div>
  );
}
