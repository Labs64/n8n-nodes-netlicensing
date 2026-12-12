import { describe, expect, it, vi } from 'vitest';
import {
	buildProperties,
	createClient,
	groupModuleParameters,
	listItems,
	executeOperation,
	mapError,
	normalizeResult,
	OPERATIONS,
	type NetLicensingClient,
} from '../lib/operations';

function mockClient(services: Record<string, Record<string, unknown>>): NetLicensingClient {
	return {
		context: {} as never,
		services: services as never,
		factories: {
			license: (p) => ({ __entity: 'license', ...p }),
			licensee: (p) => ({ __entity: 'licensee', ...p }),
			product: (p) => ({ __entity: 'product', ...p }),
		},
	};
}

describe('OPERATIONS catalogue', () => {
	it('covers 11 resources and 52 library methods', () => {
		expect(Object.keys(OPERATIONS)).toHaveLength(11);
		const total = Object.values(OPERATIONS).reduce((sum, ops) => sum + ops.length, 0);
		expect(total).toBe(52);
	});
});

describe('executeOperation mapping', () => {
	it('maps license create with parent, template and transaction numbers', async () => {
		const create = vi.fn(async () => ({ number: 'L1', serialize: () => ({ number: 'L1' }) }));
		const client = mockClient({ license: { create } });
		const result = await executeOperation(client, 'license', 'create', {
			parentNumber: 'CUST-1',
			licenseTemplateNumber: 'T1',
			properties: { name: 'Pro' },
		});
		expect(create).toHaveBeenCalledWith(
			expect.anything(),
			'CUST-1',
			'T1',
			null,
			expect.objectContaining({ __entity: 'license', name: 'Pro' }),
		);
		expect(result).toEqual({ number: 'L1' });
	});

	it('maps licensee create with product number and rejects missing parent', async () => {
		const create = vi.fn(async () => ({ number: 'CUST-1' }));
		const client = mockClient({ licensee: { create } });
		await executeOperation(client, 'licensee', 'create', {
			parentNumber: 'P001',
			properties: { number: 'CUST-1' },
		});
		expect(create).toHaveBeenCalledWith(
			expect.anything(),
			'P001',
			expect.objectContaining({ __entity: 'licensee', number: 'CUST-1' }),
		);
		await expect(
			executeOperation(client, 'licensee', 'create', { properties: {} }),
		).rejects.toThrow('productNumber');
	});

	it('rejects unknown resource and unsupported operation', async () => {
		const client = mockClient({});
		await expect(executeOperation(client, 'nope', 'list', {})).rejects.toThrow('Unknown resource');
		await expect(executeOperation(client, 'token', 'update', {})).rejects.toThrow(
			'not supported',
		);
	});

	it('passes filter to list and normalizes page results', async () => {
		const list = vi.fn(async () => ({
			getContent: () => [{ number: 'P001', name: 'Demo' }],
			getPagination: () => ({ pageNumber: 0, totalItems: 1 }),
		}));
		const client = mockClient({ product: { list } });
		const result = (await executeOperation(client, 'product', 'list', {
			filter: { page: '0' },
		})) as { items: unknown[]; pagination: unknown };
		expect(list).toHaveBeenCalledWith(expect.anything(), { page: '0' });
		expect(result.items).toEqual([{ number: 'P001', name: 'Demo' }]);
		expect(result.pagination).toEqual({ pageNumber: 0, totalItems: 1 });
	});
});

describe('normalizeResult and mapError', () => {
	it('normalizes validation results with ttl', () => {
		const result = normalizeResult({
			getValidators: () => ({ M001: { productModuleNumber: 'M001', valid: 'true' } }),
			getTtl: () => new Date('2026-12-12T00:00:00Z'),
		}) as { validations: Record<string, { valid: string }>; ttl: string };
		expect(result.validations.M001.valid).toBe('true');
		expect(result.ttl).toBe('2026-12-12T00:00:00.000Z');
	});

	it('extracts NetLicensing infos error message and status', () => {
		const mapped = mapError({
			message: 'Request failed with status code 400',
			response: {
				status: 400,
				data: { infos: { info: [{ type: 'ERROR', value: 'Licensee not found' }] } },
			},
		});
		expect(mapped).toEqual({
			message: 'Licensee not found',
			status: 400,
			infos: [{ type: 'ERROR', value: 'Licensee not found' }],
		});
	});
});

describe('parameter helpers', () => {
	it('merges typed fields with custom properties, typed fields win', () => {
		expect(
			buildProperties('create', 'product', {
				name: 'Demo',
				licenseeAutoCreate: false,
				customProperties: { property: [{ name: 'tier', value: 'gold' }, { name: 'name', value: 'x' }] },
			}),
		).toEqual({ active: true, name: 'Demo', licenseeAutoCreate: false, tier: 'gold' });
	});

	it('does not force active on update and splits bundle template numbers', () => {
		expect(buildProperties('update', 'bundle', { licenseTemplateNumbers: 'T1, T2' })).toEqual({
			licenseTemplateNumbers: ['T1', 'T2'],
		});
	});

	it('groups module validation parameters by module', () => {
		expect(
			groupModuleParameters([
				{ moduleNumber: 'M1', name: 'action', value: 'checkOut' },
				{ moduleNumber: 'M1', name: 'sessionId', value: 's1' },
			]),
		).toEqual({ M1: { action: 'checkOut', sessionId: 's1' } });
	});
});

describe('listItems', () => {
	const paged = () =>
		vi.fn(async (_ctx: unknown, filter: { page: number }) => ({
			getContent: () => [{ n: filter.page * 2 }, { n: filter.page * 2 + 1 }],
			getPagination: () => ({ pageNumber: filter.page, totalPages: '3' }),
		}));

	it('follows every page when no limit is given', async () => {
		const list = paged();
		const result = await listItems(mockClient({ product: { list } }), 'product', 'list', {});
		expect(result).toHaveLength(6);
		expect(list).toHaveBeenCalledTimes(3);
	});

	it('stops at the limit and keeps user filters', async () => {
		const list = paged();
		const result = await listItems(
			mockClient({ product: { list } }),
			'product',
			'list',
			{ active: 'true' },
			3,
		);
		expect(result).toHaveLength(3);
		expect(list).toHaveBeenCalledTimes(2);
		expect(list.mock.calls[0][1]).toMatchObject({ active: 'true', page: 0 });
	});
});

describe('transaction serialization', () => {
	it('omits unset dates instead of sending them empty', () => {
		const client = createClient({ apiKey: 'k' });
		const entity = client.factories.transaction({ status: 'CLOSED' }) as {
			serialize: () => Record<string, string>;
		};
		expect(entity.serialize()).toEqual({ status: 'CLOSED' });
	});
});
