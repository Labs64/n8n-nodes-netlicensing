import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: { include: ['test/demo.live.ts'], testTimeout: 120_000, hookTimeout: 120_000 },
});
