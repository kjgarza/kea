import { test, expect } from '@playwright/test';

/**
 * The deck list shows only decks in the current UI language; the header
 * EN/ES switch is the only way to see the other language's decks.
 */

test.use({ viewport: { width: 390, height: 844 } });

test('deck list follows the language switch', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('kea.locale', JSON.stringify({ v: 1, data: 'en' }));
      sessionStorage.setItem('seeded', '1');
    }
  });
  await page.goto('/game/charades');
  await expect(page.getByRole('heading', { name: 'Choose a deck' })).toBeVisible();
  await expect(page.getByText(/Also in/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /animales/i })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/deck-list-en.png', fullPage: true });

  await page.getByTestId('locale-switch').click();
  await expect(page.getByRole('heading', { name: 'Elige una baraja' })).toBeVisible();
  await expect(page.getByText(/También en/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /animals/i })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/deck-list-es.png', fullPage: true });
});
