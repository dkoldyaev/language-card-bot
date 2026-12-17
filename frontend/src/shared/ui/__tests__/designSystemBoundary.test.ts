import { describe, expect, it } from 'vitest';

/**
 * Screens are built only from the design system in `shared/ui`: styling lives there and nowhere
 * else, so a control looks and behaves the same on every screen and is fixed in one place.
 * Tests may reach for anything.
 */
const ALL_SOURCES = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/**/*.d.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const FEATURE_SOURCES = Object.entries(ALL_SOURCES).filter(([file]) => !file.startsWith('/src/shared/ui/'));

const RULES: Array<{ name: string; pattern: RegExp }> = [
  { name: 'imports @mui/material (use a shared/ui component)', pattern: /from\s+['"]@mui\/(material|system|lab)(\/[^'"]*)?['"]/ },
  { name: 'imports @emotion (use a shared/ui component)', pattern: /from\s+['"]@emotion\// },
  { name: 'passes sx', pattern: /\bsx=\{/ },
  { name: 'passes style', pattern: /\bstyle=\{/ },
  { name: 'passes className', pattern: /\bclassName=/ },
  { name: 'calls styled()', pattern: /\bstyled\(/ },
];

describe('design system boundary', () => {
  it('styles nothing outside shared/ui', () => {
    const violations = FEATURE_SOURCES.flatMap(([file, text]) =>
      RULES.filter((rule) => rule.pattern.test(text)).map((rule) => `${file}: ${rule.name}`),
    );

    expect(violations).toEqual([]);
  });

  it('really looks at the feature code', () => {
    // A broken glob would make the check above pass vacuously.
    expect(FEATURE_SOURCES.some(([file]) => file === '/src/features/dashboard/pages/DashboardPage.tsx')).toBe(true);
  });
});
