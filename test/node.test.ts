import { describe, expect, it, vi } from 'vitest';

const calls: unknown[][] = [];

vi.mock('netlicensing-client', async (importOriginal) => {
	const real = await importOriginal<typeof import('netlicensing-client')>();
	const record =
		(name: string) =>
		async (...args: unknown[]) => {
			calls.push([name, ...args.slice(1)]);
			return { number: 'X1' };
		};
	return {
		...real,
		ProductService: { create: record('product.create'), delete: record('product.delete') },
	};
});

const { NetLicensing } = await import('../nodes/NetLicensing/NetLicensing.node');

async function run(params: Record<string, unknown>) {
	calls.length = 0;
	const [output] = await new NetLicensing().execute.call({
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({ apiKey: 'test' }),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => false,
		getNode: () => ({}),
	} as never);
	return output.map((item) => item.json);
}

describe('NetLicensing node', () => {
	it('sends required, additional and custom fields on create', async () => {
		await run({
			resource: 'product',
			operation: 'create',
			name: 'Demo',
			version: '1.0',
			additionalFields: {
				licenseeAutoCreate: true,
				customProperties: { property: [{ name: 'tier', value: 'gold' }] },
			},
		});
		const entity = calls[0][1] as { serialize: () => Record<string, string> };
		expect(entity.serialize()).toEqual({
			active: 'true',
			name: 'Demo',
			version: '1.0',
			licenseeAutoCreate: 'true',
			tier: 'gold',
		});
	});

	it('returns deleted: true on delete', async () => {
		const result = await run({ resource: 'product', operation: 'delete', number: 'P1' });
		expect(calls).toEqual([['product.delete', 'P1', false]]);
		expect(result).toEqual([{ deleted: true }]);
	});
});
