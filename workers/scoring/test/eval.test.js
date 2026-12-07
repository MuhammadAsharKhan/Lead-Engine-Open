import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goldenMockOpener, runEval } from '../src/eval.js';
import { scoringConfig } from '../src/score.js';
import { settings, templateFixtures } from './fixtures.js';

const golden = JSON.parse(readFileSync(new URL('./golden/leads.json', import.meta.url), 'utf8'));
const config = { ...scoringConfig, priorityCountries: settings.priorityCountries };

describe('runEval', () => {
  it('passes the shipped golden set', () => {
    const result = runEval({ leads: golden.leads, templates: templateFixtures, settings, config });
    expect(result.failures).toEqual([]);
    expect(result.total).toBe(20);
    expect(result.failed).toBe(0);
    expect(result.passed).toBe(20);
    expect(result.drafts).toBeGreaterThan(50);
  });

  it('uses the mock AI for eligible leads without any fallback', () => {
    const result = runEval({
      leads: golden.leads,
      templates: templateFixtures,
      settings,
      config,
      openerProvider: goldenMockOpener,
    });
    expect(result.aiAttempts).toBeGreaterThan(0);
    expect(result.aiFallbacks).toBe(0);
    expect(result.fallbackRate).toBe(0);
    expect(result.failures).toEqual([]);
  });

  it('counts an unsafe opener as a fallback and never saves it', () => {
    const result = runEval({
      leads: golden.leads,
      templates: templateFixtures,
      settings,
      config,
      openerProvider: ({ lead }) => ({
        opener: 'We guarantee payroll compliance for every team.',
        evidence: lead.signals.excerpt.split('.')[0],
      }),
    });
    expect(result.aiAttempts).toBeGreaterThan(0);
    expect(result.fallbackRate).toBe(1);
    expect(result.failures).toEqual([]);
  });

  it('fails when the mock provider never answers', () => {
    const result = runEval({
      leads: golden.leads,
      templates: templateFixtures,
      settings,
      config,
      openerProvider: () => null,
    });
    expect(result.fallbackRate).toBe(1);
  });

  it('fails when a template breaks a guardrail', () => {
    const broken = [
      ...templateFixtures,
      {
        name: 'Broken first',
        channel: 'email',
        kind: 'first',
        step: 0,
        variant: 'C',
        active: true,
        industry: 'construction',
        body: 'We guarantee payroll compliance for {{industry}} teams. Can we talk?',
      },
    ];
    const result = runEval({ leads: golden.leads, templates: broken, settings, config });
    expect(result.failed).toBeGreaterThan(0);
    expect(result.failures.some((failure) => failure.kind === 'guardrail:email')).toBe(true);
  });

  it('fails when a tier does not match the expectation', () => {
    const leads = [{ ...golden.leads[0], expectedTier: 'C' }];
    const result = runEval({ leads, templates: templateFixtures, settings, config });
    expect(result.failures[0].kind).toBe('tier');
  });

  it('fails when a channel has no template', () => {
    const leads = [{ ...golden.leads[0], channels: ['email'], industry: 'construction' }];
    const noEmail = templateFixtures.filter((template) => template.channel !== 'email');
    const result = runEval({ leads, templates: noEmail, settings, config });
    expect(result.failures[0].kind).toBe('template');
  });
});
