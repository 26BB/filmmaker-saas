import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlatformFeeInr } from '../lib/razorpay.ts';
import { calculatePlatformFee } from '../lib/stripe.ts';

describe('Revenue Split Engine — Zero Leakage Guarantee', () => {
  describe('India INR (Razorpay 85/15)', () => {
    const inrCases = [
      { amount: 49, label: '₹49 micro-short film' },
      { amount: 79, label: '₹79 regional cinema rental' },
      { amount: 99, label: '₹99 standard 48h rental' },
      { amount: 149, label: '₹149 special festival premiere' },
      { amount: 199, label: '₹199 standard feature buy' },
      { amount: 249, label: '₹249 mid-tier buy' },
      { amount: 299, label: '₹299 lifetime 4K pass' },
      { amount: 499, label: '₹499 director cut edition' },
      { amount: 999, label: '₹999 festival season bundle' },
      { amount: 19.95, label: '₹19.95 fractional test' },
    ];

    for (const { amount, label } of inrCases) {
      it(`guarantees exact zero-paisa leakage for ${label} (₹${amount})`, () => {
        const split = calculatePlatformFeeInr(amount);

        // 1. Integer paise conservation
        assert.equal(
          split.platformFeePaise + split.filmmakerPayoutPaise,
          split.totalAmountPaise,
          `Paise sum must equal total: ${split.platformFeePaise} + ${split.filmmakerPayoutPaise} !== ${split.totalAmountPaise}`
        );

        // 2. Rupee representation conservation
        const sumInr = Number((split.platformFeeInr + split.filmmakerPayoutInr).toFixed(2));
        assert.equal(
          sumInr,
          split.totalAmountInr,
          `Rupee sum must equal total: ${sumInr} !== ${split.totalAmountInr}`
        );

        // 3. 15% platform cut precision
        const expectedFeePaise = Math.round(split.totalAmountPaise * 0.15);
        assert.equal(split.platformFeePaise, expectedFeePaise);

        // 4. Filmmaker receives at least 84.5% to 85.5% (effective 85%)
        assert.ok(split.filmmakerPayoutPaise > 0);
        assert.ok(split.filmmakerPayoutPaise >= split.platformFeePaise * 5);
      });
    }

    it('rejects zero or negative amounts with descriptive errors', () => {
      assert.throws(() => calculatePlatformFeeInr(0), /Amount must be greater than zero/);
      assert.throws(() => calculatePlatformFeeInr(-99), /Amount must be greater than zero/);
    });
  });

  describe('USD Global (Stripe 85/15)', () => {
    const usdCases = [2.99, 4.99, 9.99, 12.99, 14.99, 19.99, 49.99];

    for (const amount of usdCases) {
      it(`guarantees zero-cent leakage for $${amount}`, () => {
        const totalCents = Math.round(amount * 100);
        const { platformFeeCents, filmmakerAmountCents } = calculatePlatformFee(totalCents);

        // Cent conservation
        assert.equal(
          platformFeeCents + filmmakerAmountCents,
          totalCents,
          `Cent sum must equal total: ${platformFeeCents} + ${filmmakerAmountCents} !== ${totalCents}`
        );

        // 15% platform tier
        const expectedFeeCents = Math.round(totalCents * 0.15);
        assert.equal(platformFeeCents, expectedFeeCents);
      });
    }

    it('rejects zero or negative cents with descriptive errors', () => {
      assert.throws(() => calculatePlatformFee(0), /Amount must be greater than zero/);
      assert.throws(() => calculatePlatformFee(-500), /Amount must be greater than zero/);
    });
  });

  describe('India-First Formatting Utilities', () => {
    // Dynamic import to test formatting utilities
    it('formats currency with INR as default and USD when specified', async () => {
      const { formatCurrency } = await import('../lib/utils.ts');
      const inrFormatted = formatCurrency(4900);
      assert.ok(inrFormatted.includes('₹') && inrFormatted.includes('49'), `Expected INR symbol and amount: ${inrFormatted}`);

      const usdFormatted = formatCurrency(499, 'USD');
      assert.ok(usdFormatted.includes('$4.99'), `Expected USD format: ${usdFormatted}`);

      assert.equal(formatCurrency(0), 'Free');
      assert.equal(formatCurrency(null), 'Free');
    });

    it('formats dates in DD/MM/YYYY format per AGENTS.md rule', async () => {
      const { formatDate } = await import('../lib/utils.ts');
      const formatted = formatDate('2026-12-28T09:00:00Z');
      assert.equal(formatted, '28/12/2026');
    });

    it('formats date and time in DD/MM/YYYY with IST time and padding', async () => {
      const { formatDateTime } = await import('../lib/utils.ts');
      const formatted = formatDateTime('2026-12-28T09:30:00Z');
      assert.ok(formatted.startsWith('28/12/2026'), `Expected 28/12/2026 prefix: ${formatted}`);
      assert.ok(formatted.includes('IST'), `Expected IST suffix: ${formatted}`);
    });
  });
});
