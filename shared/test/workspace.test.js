import { afterEach, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { requireWorkspaceId, requireWorkerWorkspaceId } from '../src/workspace.js';

const original = process.env.WORKSPACE_ID;

afterEach(() => {
  if (original === undefined) delete process.env.WORKSPACE_ID;
  else process.env.WORKSPACE_ID = original;
});

describe('requireWorkspaceId', () => {
  it('returns a workspace ObjectId for an explicit id', () => {
    const id = new mongoose.Types.ObjectId();
    expect(requireWorkspaceId(id).equals(id)).toBe(true);
    expect(requireWorkspaceId(String(id)).equals(id)).toBe(true);
  });

  it('never falls back to WORKSPACE_ID, so server code fails loudly instead of binding to it', () => {
    process.env.WORKSPACE_ID = String(new mongoose.Types.ObjectId());
    expect(() => requireWorkspaceId()).toThrow(/workspace id is required/);
    expect(() => requireWorkspaceId(undefined)).toThrow(/workspace id is required/);
    expect(() => requireWorkspaceId(null)).toThrow(/workspace id is required/);
  });

  it('rejects a value that is not an ObjectId', () => {
    expect(() => requireWorkspaceId('not-an-id')).toThrow(/not a valid workspace id/);
  });
});

describe('requireWorkerWorkspaceId', () => {
  it('takes the worker CLI argument over the environment', () => {
    const explicit = new mongoose.Types.ObjectId();
    process.env.WORKSPACE_ID = String(new mongoose.Types.ObjectId());
    expect(requireWorkerWorkspaceId(String(explicit)).equals(explicit)).toBe(true);
  });

  it('falls back to WORKSPACE_ID for worker entry points', () => {
    const fromEnv = new mongoose.Types.ObjectId();
    process.env.WORKSPACE_ID = String(fromEnv);
    expect(requireWorkerWorkspaceId().equals(fromEnv)).toBe(true);
  });

  it('still throws when neither a value nor the environment is set', () => {
    delete process.env.WORKSPACE_ID;
    expect(() => requireWorkerWorkspaceId()).toThrow(/workspace id is required/);
  });
});
