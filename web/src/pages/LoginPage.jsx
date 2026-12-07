import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { useAuth } from '../auth/AuthProvider.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Input } from '../components/ui/Input.jsx';
import { auth } from '../lib/firebase.js';

const googleProvider = new GoogleAuthProvider();

const MESSAGES = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/invalid-login-credentials': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/missing-password': 'Enter your password.',
  'auth/too-many-requests': 'Too many attempts. Try again in a little while.',
  'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
  'auth/cancelled-popup-request': 'Google sign-in was cancelled.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase.',
  'auth/account-exists-with-different-credential': 'This email already uses another sign-in method.',
  'auth/network-request-failed': 'The network request failed. Check your connection and try again.',
};

function messageFor(error) {
  return MESSAGES[error?.code] ?? error?.message ?? 'Sign-in failed.';
}

export function LoginPage() {
  const { status, rejection } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  if (status === 'authenticated') return <Navigate to="/" replace />;

  const signIn = async (action) => {
    setError(null);
    if (!auth) {
      setError('Firebase is not configured. Set the VITE_FIREBASE_* values in web/.env.');
      return;
    }
    setPending(true);
    try {
      await action();
      navigate('/', { replace: true });
    } catch (signInError) {
      setError(messageFor(signInError));
    } finally {
      setPending(false);
    }
  };

  const onSubmit = (event) => {
    event.preventDefault();
    signIn(() => signInWithEmailAndPassword(auth, email.trim(), password));
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm">
        <p className="text-xs font-semibold uppercase tracking-widest text-muted">Lead Engine</p>
        <h1 className="mt-2 text-2xl font-semibold text-ink">Sign in</h1>
        <p className="mt-1 text-sm text-muted">Use your Google account or your work email.</p>

        <div className="mt-6 space-y-4 rounded-lg border border-line bg-surface p-4">
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => signIn(() => signInWithPopup(auth, googleProvider))}
            disabled={pending}
          >
            Sign in with Google
          </Button>

          <p className="text-center text-xs uppercase tracking-widest text-muted">or</p>

          <form onSubmit={onSubmit} className="space-y-4">
            <Input
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoFocus
            />
            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {error || rejection ? (
              <p role="alert" className="text-sm text-danger">
                {error ?? rejection}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={pending || !email || !password}>
              {pending ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
