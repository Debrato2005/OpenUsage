import type { Page } from '@playwright/test';

// Fixed inputs for renderer journeys. The zone and locale come from playwright.config.ts.
// Noon in Asia/Kolkata and 06:30 in UTC, so no fixture day sits near midnight in either zone.
export const FIXED_NOW = Date.parse('2026-12-20T06:30:00.000Z');

// Starts the page clock at a fixed instant before the page loads. Time then moves only as page timers run.
export const fixClock = (page: Page, at: number = FIXED_NOW) => page.clock.install({ time: at });
