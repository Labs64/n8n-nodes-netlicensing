/**
 * Behaviour that follows from the OpenAPI description, the wiki, or what the
 * service was seen to do on the demo account (list filters, December 2026).
 */
import { NodeHelpers, type INodeProperties } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { listItems, type Send } from '../nodes/NetLicensing/api';
import { NetLicensing } from '../nodes/NetLicensing/NetLicensing.node';
import { NetLicensingTrigger } from '../nodes/NetLicensingTrigger/NetLicensingTrigger.node';

const node = new NetLicensing();
const { description } = node;
const RELEASED = [1, 2, 2.1];

/** The parameters n8n itself would show for a node of this version. */
const shown = (values: Record<string, unknown>, typeVersion: number) =>
	NodeHelpers.getNodeParameters(
		description.properties,
		values as never,
		true,
		false,
		{ typeVersion } as never,
		description as never,
	) as Record<string, unknown>;

/** The one property of this name that a version shows for an operation. */
function property(version: number, resource: string, operation: string, name: string) {
	const found = description.properties.filter(
		(p) =>
			p.name === name &&
			(p.displayOptions?.show?.['@version']?.includes(version) ?? true) &&
			(p.displayOptions?.show?.resource?.includes(resource) ?? true) &&
			(p.displayOptions?.show?.operation?.includes(operation) ?? true),
	);
	expect(found, `${resource} ${operation} ${name} on ${version}`).toHaveLength(1);
	return found[0];
}

const fieldsOf = (p: INodeProperties) => (p.options as INodeProperties[]).map((o) => o.name);
const valuesOf = (p: INodeProperties) =>
	(p.options as Array<{ value: string }>).map((o) => o.value);

const item = (type: string, values: Record<string, string>) => ({
	type,
	property: Object.entries(values).map(([name, value]) => ({ name, value })),
});

async function run(
	params: Record<string, unknown>,
	typeVersion: number,
	body: unknown = { infos: { info: [] } },
) {
	const request = vi.fn<(credential: string, options: Record<string, unknown>) => Promise<object>>(
		async () => ({ statusCode: 200, body }),
	);
	const [output] = await node.execute.call({
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({ baseUrl: 'https://api.example/rest', apiKey: 'test' }),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => false,
		getNode: () => ({ name: 'NetLicensing', typeVersion }),
		helpers: { httpRequestWithAuthentication: request },
	} as never);
	return { output: output.map((o) => o.json), request };
}

describe('node version 2.2', () => {
	it('is what new nodes get, next to the released ones', () => {
		expect(description.version).toEqual([...RELEASED, 2.2]);
		expect(description.defaultVersion).toBe(2.2);
	});

	it('keeps the pickers, Simplify and sorting of version 2.1', () => {
		const list = { resource: 'licensee', operation: 'list' };
		expect(Object.keys(shown(list, 2.2)).sort()).toEqual(Object.keys(shown(list, 2.1)).sort());
		const get = { resource: 'licensee', operation: 'get' };
		expect(shown(get, 2.2).number).toEqual(shown(get, 2.1).number);
		expect(property(2.2, 'licensee', 'get', 'number').type).toBe('resourceLocator');
		expect(shown({ resource: 'licenseTemplate', operation: 'create', licenseType: 'QUANTITY' }, 2.2))
			.toHaveProperty('quantity');
		expect(property(2.2, 'product', 'resolveDiscount', 'outputFields')).toBeTruthy();
	});
});

describe('transaction fields', () => {
	it.each([
		['create', 'additionalFields'],
		['update', 'updateFields'],
	])('offers what the API describes on %s', (operation, collection) => {
		const fields = property(2.2, 'transaction', operation, collection);
		const names = fieldsOf(fields);
		expect(names).not.toContain('dateCreated');
		expect(names).not.toContain('dateClosed');
		expect(names).not.toContain('paymentMethod');
		// The wiki's "Create transaction" example sends the licensee.
		expect(names).toContain('licenseeNumber');
		const status =
			operation === 'create'
				? property(2.2, 'transaction', operation, 'status')
				: (fields.options as INodeProperties[]).find((o) => o.name === 'status')!;
		const source =
			operation === 'create'
				? property(2.2, 'transaction', operation, 'source')
				: (fields.options as INodeProperties[]).find((o) => o.name === 'source')!;
		expect(valuesOf(status)).toEqual(['CANCELLED', 'CLOSED', 'PENDING']);
		expect(status.default).toBe('PENDING');
		expect(valuesOf(source)).toEqual(['SHOP']);
	});

	it.each(RELEASED)('stays as released on version %s', (version) => {
		expect(valuesOf(property(version, 'transaction', 'create', 'status'))).toContain('CANCELLED');
		expect(valuesOf(property(version, 'transaction', 'create', 'source'))).toContain(
			'OBTAIN_BUNDLE',
		);
		expect(fieldsOf(property(version, 'transaction', 'update', 'updateFields'))).toEqual(
			expect.arrayContaining(['dateCreated', 'dateClosed', 'paymentMethod']),
		);
	});
});

describe.each([
	['token', 'create', 'additionalFields', ['active', 'number']],
	['notification', 'update', 'updateFields', ['number']],
])('%s %s', (resource, operation, collection, added) => {
	it('offers the fields every entity has from version 2.2', () => {
		expect(fieldsOf(property(2.2, resource, operation, collection))).toEqual(
			expect.arrayContaining(added),
		);
	});

	it.each(RELEASED)('stays as released on version %s', (version) => {
		const names = fieldsOf(property(version, resource, operation, collection));
		expect(names.filter((name) => added.includes(name))).toEqual([]);
	});
});

describe.each([
	['product', 'version'],
	['bundle', 'licenseTemplateNumbers'],
])('%s %s', (resource, field) => {
	it('is optional from version 2.2', () => {
		expect(shown({ resource, operation: 'create' }, 2.2)).not.toHaveProperty(field);
		expect(fieldsOf(property(2.2, resource, 'create', 'additionalFields'))).toContain(field);
	});

	it.each(RELEASED)('stays required on version %s', (version) => {
		expect(property(version, resource, 'create', field).required).toBe(true);
		expect(fieldsOf(property(version, resource, 'create', 'additionalFields'))).not.toContain(field);
	});
});

describe('money', () => {
	const body = {
		infos: { info: [] },
		items: {
			item: [
				{
					...item('Transaction', { number: 'T', grandTotal: '12.00', subTotal: '10.50' }),
					list: [{ name: 'discounts', ...item('', { totalPrice: '1.00', amountFix: '0.50' }) }],
				},
			],
		},
	};
	const get = { resource: 'transaction', operation: 'get', number: 'T', output: 'raw' };

	it('is a number from version 2.2', async () => {
		const { output } = await run(get, 2.2, body);
		expect(output[0]).toMatchObject({
			grandTotal: 12,
			subTotal: 10.5,
			discounts: [{ totalPrice: 1, amountFix: 0.5 }],
		});
	});

	it.each(RELEASED)('stays as released on version %s', async (version) => {
		const { output } = await run(get, version, body);
		expect(output[0]).toMatchObject({
			grandTotal: 12,
			subTotal: '10.50',
			discounts: [{ totalPrice: '1.00', amountFix: '0.50' }],
		});
	});
});

describe('validation', () => {
	const body = {
		ttl: '2030-01-01T00:00:00Z',
		infos: { info: [{ type: 'WARNING', id: 'w', value: 'Careful' }] },
		items: {
			item: [
				item('Licensee', { number: 'I1', active: 'true' }),
				item('ProductModuleValidation', { productModuleNumber: 'M1', valid: 'true' }),
			],
		},
	};
	const validate = { resource: 'licensee', operation: 'validate', number: 'I1' };

	it('returns the licensee and the messages from version 2.2', async () => {
		const { output } = await run(validate, 2.2, body);
		expect(output[0]).toMatchObject({
			licensee: { number: 'I1', active: true },
			infos: [{ type: 'WARNING', id: 'w', value: 'Careful' }],
		});
	});

	it.each(RELEASED)('stays as released on version %s', async (version) => {
		const { output } = await run(validate, version, body);
		expect(Object.keys(output[0])).toEqual(['validations', 'ttl']);
	});
});

describe('custom filters', () => {
	const licensees = {
		items: { item: [item('Licensee', { number: 'A', name: 'Ann' }), item('Licensee', { number: 'B' })] },
	};
	const filtered = (custom: Array<{ name: string; value: string }>) => ({
		resource: 'licensee',
		operation: 'list',
		filters: { customFilters: { filter: custom } },
		returnAll: true,
	});

	it.each([...RELEASED, 2.2])(
		'are matched by the node where NetLicensing ignores them, on version %s',
		async (version) => {
			const { output, request } = await run(
				filtered([
					{ name: 'active', value: 'true' },
					{ name: 'name', value: 'Ann' },
				]),
				version,
				{ items: { item: [item('Licensee', { number: 'A', name: 'Ann', active: 'true' }), item('Licensee', { number: 'B', active: 'true' })] } },
			);
			expect(request.mock.calls[0][1].qs).toEqual({ filter: 'active=true;page=0;items=100' });
			expect(output).toEqual([{ number: 'A', name: 'Ann', active: true }]);
		},
	);

	it('do not let a list return everything', async () => {
		const { output } = await run(filtered([{ name: 'number', value: 'Z' }]), 2.2, licensees);
		expect(output).toEqual([]);
	});

	const pages =
		(total: number): Send =>
		async ({ params }) => {
			const page = Number(/page=(\d+)/.exec(String(params.filter))![1]);
			const found = item('Licensee', { number: `L${page}`, name: page === 1 ? 'Ann' : 'x' });
			return { status: 200, body: { items: { item: [found], totalpages: String(total) } } };
		};

	it('read further pages until the limit is filled', async () => {
		expect(await listItems(pages(3), 'licensee', 'list', { name: 'Ann' }, 1)).toEqual([
			{ number: 'L1', name: 'Ann' },
		]);
	});

	it('give up after 10,000 entries rather than answering with part of them', async () => {
		await expect(listItems(pages(101), 'licensee', 'list', { name: 'Bob' }, 5)).rejects.toThrow(
			'10,000',
		);
		// Version 1 reads every page, as it was released.
		expect(await listItems(pages(101), 'licensee', 'list', { name: 'Bob' }, 5, false)).toEqual([]);
	});
});

describe('countries', () => {
	it('asks the list without paging, which it does not have', async () => {
		const { request } = await run({ resource: 'utility', operation: 'listCountries' }, 2.2);
		expect(request.mock.calls[0][1].qs).toEqual({});
	});
});

describe('tokens', () => {
	it.each([...RELEASED, 2.2])('come without the private key on version %s', async (version) => {
		const { output } = await run(
			{ resource: 'token', operation: 'get', number: 'K', output: 'raw' },
			version,
			{ items: { item: [item('Token', { number: 'K', privateKey: 'secret-key' })] } },
		);
		expect(output[0]).toEqual({ number: 'K' });
	});
});

const describes = (resource: string, operation: string) => {
	const list = description.properties.find(
		(p) => p.name === 'operation' && p.displayOptions?.show?.resource?.includes(resource),
	)!;
	return (list.options as Array<{ value: string; description: string }>).find(
		(o) => o.value === operation,
	)!.description;
};

describe('texts', () => {
	// x-netlicensing-roles of the OpenAPI description.
	it.each([
		['product', 'resolveDiscount', 'Licensee or higher'],
		['productModule', 'renderPricingTable', 'Analytics or higher'],
		['transaction', 'sendOrderConfirmation', 'Analytics or higher'],
		['report', 'get', 'Analytics or higher'],
		['notification', 'create', 'Admin or higher'],
		['token', 'create', 'Licensee or higher for Shop and Action tokens, Admin for the others'],
		['token', 'get', 'The number of an API Key token is the key'],
	])('%s %s says %s', (resource, operation, text) => {
		expect(describes(resource, operation)).toContain(text);
	});

	const caveat = 'may not send Licensee Created';

	it('warns about Licensee Created where events are chosen', () => {
		const trigger = new NetLicensingTrigger().description.properties[0];
		expect(trigger.description).toContain(caveat);
		const collection = property(2.2, 'notification', 'update', 'updateFields');
		const events = (collection.options as INodeProperties[]).find((o) => o.name === 'events')!;
		expect(events.description).toContain(caveat);
		expect(property(2.2, 'notification', 'create', 'events').description).toContain(caveat);
	});

	it('does not promise offline validation', () => {
		const options = property(2.2, 'licensee', 'validate', 'validateOptions')
			.options as INodeProperties[];
		const of = (name: string) => options.find((o) => o.name === name)!.description;
		expect(of('forOfflineUse')).toContain('no signature');
		expect(of('licenseeSecret')).toContain('Deprecated');
	});
});

describe('dry run', () => {
	// Seen on the demo account: an unknown licensee is created all the same.
	it('does not promise that nothing is saved', () => {
		const options = property(2.2, 'licensee', 'validate', 'validateOptions')
			.options as INodeProperties[];
		expect(options.find((o) => o.name === 'dryRun')!.description).toContain(
			'unknown licensee is still created',
		);
	});
});
