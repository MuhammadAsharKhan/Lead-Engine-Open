import { Component } from 'react';

/**
 * Last resort for a render crash. The data is on the server, so a reload is the right
 * recovery; the message says that in plain words instead of showing a stack.
 */
export class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // The action, never lead data or message text.
    console.error(`Screen failed to render: ${error?.message ?? 'unknown error'}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto max-w-md space-y-3 p-6">
        <h1 className="text-xl font-semibold text-ink">This screen could not load</h1>
        <p className="text-sm text-muted">
          Nothing was lost: everything is saved on the server. Reload to carry on.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-white"
        >
          Reload
        </button>
      </div>
    );
  }
}
