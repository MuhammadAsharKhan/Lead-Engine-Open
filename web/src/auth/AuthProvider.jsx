import { createContext, useContext, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { api } from '../api/client.js';
import { auth } from '../lib/firebase.js';
import { PageSkeleton } from '../components/ui/Skeleton.jsx';
import { needsWorkspaceOnboarding } from '../lib/workspace.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(!auth);
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [rejection, setRejection] = useState(null);

  // Firebase keeps the session; this listener runs on sign-in, sign-out and page reload.
  useEffect(() => {
    if (!auth) return undefined;
    return onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setReady(true);
    });
  }, []);

  // The key changes with the uid, so signing in or out fetches the server identity again.
  const meQuery = useQuery({
    queryKey: ['me', firebaseUser?.uid ?? 'anonymous'],
    queryFn: api.me,
    enabled: ready,
    retry: false,
  });

  // A 403 means the server refused to provision this account. Keep the message and end the
  // Firebase session, so the login screen can explain it instead of looping on /.
  useEffect(() => {
    if (meQuery.error?.status !== 403) return;
    setRejection(meQuery.error.message);
    if (auth?.currentUser) signOut(auth).catch(() => {});
  }, [meQuery.error]);

  // A new sign-in attempt replaces the previous rejection notice.
  useEffect(() => {
    if (firebaseUser) setRejection(null);
  }, [firebaseUser]);

  const logout = useMutation({
    mutationFn: () => (auth ? signOut(auth) : Promise.resolve()),
    onSuccess: () => queryClient.clear(),
  });

  // A 401 from the API means the token is no longer accepted: drop the Firebase session.
  useEffect(() => {
    const expire = () => {
      if (auth?.currentUser) signOut(auth).catch(() => {});
      queryClient.setQueryData(['me', firebaseUser?.uid ?? 'anonymous'], null);
    };
    window.addEventListener('lead-engine:unauthorized', expire);
    return () => window.removeEventListener('lead-engine:unauthorized', expire);
  }, [queryClient, firebaseUser]);

  const user = meQuery.data?.authenticated ? meQuery.data : null;
  const status = !ready || meQuery.isPending ? 'loading' : user ? 'authenticated' : 'anonymous';

  return (
    <AuthContext.Provider value={{ status, user, logout, rejection }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

/** Signed-out visitors never see a protected screen. */
export function RequireAuth({ children }) {
  const { status, user } = useAuth();
  if (status === 'loading') return <PageSkeleton />;
  if (status !== 'authenticated') return <Navigate to="/login" replace />;
  if (needsWorkspaceOnboarding(user.workspace?.name)) {
    return <Navigate to="/onboarding" replace />;
  }
  return children;
}
