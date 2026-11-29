import type { Page } from '@playwright/test';

/**
 * Game actions ignore a second tap within 400 ms (src/lib/ui/tap-guard.ts).
 * Tests whose steps are separate actions wait this long between them.
 */
export const pace = (page: Page) => page.waitForTimeout(450);
