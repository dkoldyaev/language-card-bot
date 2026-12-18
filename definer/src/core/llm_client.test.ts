import { describe, expect, it } from 'vitest';
import { tierFor } from './llm_client';

describe('tierFor', () => {
  it('keeps Flex for Gemini', () => {
    expect(tierFor({ provider: 'gemini', model: 'gemini-2.5-flash' }, 'flex')).toBe('flex');
  });

  it('asks other providers at the standard tier', () => {
    expect(tierFor({ provider: 'mistral', model: 'mistral-small-2603' }, 'flex')).toBe('standard');
    expect(tierFor({ provider: 'mock', model: 'mock' }, 'flex')).toBe('standard');
  });

  it('keeps the standard tier', () => {
    expect(tierFor({ provider: 'gemini', model: 'gemini-2.5-flash' }, 'standard')).toBe('standard');
  });
});
