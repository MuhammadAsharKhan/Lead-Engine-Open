import { describe, expect, it } from 'vitest';
import { verifyEmail } from '../src/verify/adapter.js';
import { checkEmailDomain } from '../src/verify/mx.js';

const mxExists = async () => [{ exchange: 'mx.example', priority: 10 }];
const noMx = async () => {
  throw new Error('ENOTFOUND');
};
const addressExists = async () => ['203.0.113.10'];
const noAddress = async () => {
  throw new Error('ENODATA');
};

describe('checkEmailDomain', () => {
  it('accepts a domain with MX records', async () => {
    expect(await checkEmailDomain('a.example', { resolveMxFn: mxExists, resolve4Fn: noAddress })).toEqual({
      mxOk: true,
      verified: 'unknown',
    });
  });

  it('accepts a domain with only an address record', async () => {
    expect(await checkEmailDomain('b.example', { resolveMxFn: noMx, resolve4Fn: addressExists })).toEqual({
      mxOk: true,
      verified: 'unknown',
    });
  });

  it('rejects a domain with neither', async () => {
    expect(await checkEmailDomain('c.example', { resolveMxFn: noMx, resolve4Fn: noAddress })).toEqual({
      mxOk: false,
      verified: 'invalid',
    });
  });
});

describe('verifyEmail', () => {
  it('stays unknown without a provider', async () => {
    const result = await verifyEmail('info@a.example', {
      provider: 'none',
      resolveMxFn: mxExists,
      resolve4Fn: noAddress,
    });
    expect(result).toEqual({ mxOk: true, verified: 'unknown' });
  });

  it('takes the provider verdict after MX passes', async () => {
    const result = await verifyEmail('info@a.example', {
      providerAdapter: { verify: async () => ({ verified: 'risky' }) },
      resolveMxFn: mxExists,
      resolve4Fn: noAddress,
    });
    expect(result).toEqual({ mxOk: true, verified: 'risky' });
  });

  it('never asks the provider about a domain with no mail route', async () => {
    let asked = false;
    const result = await verifyEmail('info@dead.example', {
      providerAdapter: {
        verify: async () => {
          asked = true;
          return { verified: 'valid' };
        },
      },
      resolveMxFn: noMx,
      resolve4Fn: noAddress,
    });
    expect(asked).toBe(false);
    expect(result).toEqual({ mxOk: false, verified: 'invalid' });
  });

  it('falls back to unknown when the provider throws', async () => {
    const result = await verifyEmail('info@a.example', {
      providerAdapter: {
        verify: async () => {
          throw new Error('provider down');
        },
      },
      resolveMxFn: mxExists,
      resolve4Fn: noAddress,
    });
    expect(result).toEqual({ mxOk: true, verified: 'unknown' });
  });
});
