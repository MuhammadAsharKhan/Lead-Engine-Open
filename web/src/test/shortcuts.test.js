import { describe, expect, it } from 'vitest';
import { isTypingTarget, resolveShortcut } from '../lib/shortcuts.js';

const key = (value, overrides = {}) => ({ key: value, target: { tagName: 'BODY' }, ...overrides });

describe('resolveShortcut', () => {
  it('maps the documented keys', () => {
    expect(resolveShortcut(key('s'))).toBe('sent');
    expect(resolveShortcut(key('S'))).toBe('sent');
    expect(resolveShortcut(key('o'))).toBe('open');
    expect(resolveShortcut(key('z'))).toBe('snooze');
    expect(resolveShortcut(key('r'))).toBe('reply');
    expect(resolveShortcut(key('1'))).toBe('channel-whatsapp');
    expect(resolveShortcut(key('2'))).toBe('channel-email');
    expect(resolveShortcut(key('3'))).toBe('channel-linkedin');
    expect(resolveShortcut(key('?'))).toBe('help');
  });

  it('stays quiet while typing and with modifier keys', () => {
    expect(resolveShortcut(key('s', { target: { tagName: 'TEXTAREA' } }))).toBeNull();
    expect(resolveShortcut(key('s', { target: { tagName: 'INPUT' } }))).toBeNull();
    expect(resolveShortcut(key('s', { target: { isContentEditable: true } }))).toBeNull();
    expect(resolveShortcut(key('s', { metaKey: true }))).toBeNull();
    expect(resolveShortcut(key('s', { ctrlKey: true }))).toBeNull();
  });

  it('ignores keys that are not shortcuts', () => {
    expect(resolveShortcut(key('q'))).toBeNull();
  });
});

describe('isTypingTarget', () => {
  it('recognises form controls', () => {
    expect(isTypingTarget({ tagName: 'select' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
