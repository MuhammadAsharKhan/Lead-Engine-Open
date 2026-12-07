import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { useTheme } from '../lib/theme.js';
import { OfflineBanner } from './OfflineBanner.jsx';
import { Button } from './ui/Button.jsx';

const NAV = [
  { to: '/', label: 'Today', end: true },
  { to: '/leads', label: 'Leads' },
  { to: '/pipeline', label: 'Pipeline' },
  { to: '/stats', label: 'Stats' },
  { to: '/templates', label: 'Templates' },
  { to: '/settings', label: 'Settings' },
];

export function AppShell({ children }) {
  const { theme, toggle } = useTheme();
  const { logout, user } = useAuth();
  const workspaceName = user?.workspace?.name ?? 'Workspace';

  return (
    <div className="min-h-screen bg-bg text-ink">
      <OfflineBanner />
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link to="/" className="flex min-w-0 flex-col leading-tight">
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
              Lead Engine
            </span>
            <span className="max-w-[13rem] truncate text-sm font-semibold tracking-tight text-ink">
              {workspaceName}
            </span>
          </Link>
          <nav aria-label="Main" className="order-3 w-full overflow-x-auto md:order-none md:w-auto">
            <ul className="flex gap-1">
              {NAV.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `inline-block rounded-md px-3 py-1.5 text-sm ${
                        isActive ? 'bg-primary/10 text-primary' : 'text-muted hover:bg-surfaceAlt'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={toggle}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? 'Light' : 'Dark'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              Logout
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
