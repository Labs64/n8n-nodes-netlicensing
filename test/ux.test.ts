import { NodeHelpers, type INodeProperties } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import codex from '../nodes/NetLicensing/NetLicensing.node.json';
import { NetLicensing } from '../nodes/NetLicensing/NetLicensing.node';

const node = new NetLicensing();
const { description } = node;

/** The parameters n8n itself would show and fill for a node. */
function shown(values: Record<string, unknown>, typeVersion: number, tool = false) {
	return NodeHelpers.getNodeParameters(
		description.properties,
		values as never,
		true,
		false,
		{ typeVersion } as never,
		{
			...description,
			name: tool ? 'netLicensingTool' : 'netLicensing',
		} as never,
	) as Record<string, unknown>;
}

/** Every property, nested ones included, that a node of this version can show. */
function properties(typeVersion: number): INodeProperties[] {
	const out: INodeProperties[] = [];
	const walk = (list: INodeProperties[]) => {
		for (const p of list) {
			const versions = p.displayOptions?.show?.['@version'];
			if (versions && !versions.includes(typeVersion)) continue;
			out.push(p);
			for (const option of (p.options ?? []) as Array<Record<string, unknown>>) {
				if ('type' in option) walk([option as unknown as INodeProperties]);
				if ('values' in option) walk(option.values as INodeProperties[]);
			}
		}
	};
	walk(description.properties);
	return out;
}

const entity = (fields: Record<string, string>) => ({
	type: 'Licensee',
	property: Object.entries(fields).map(([name, value]) => ({ name, value })),
});

const LICENSEE = Object.fromEntries(
	[
		'number',
		'name',
		'active',
		'productNumber',
		'aliases',
		'markedForTransfer',
		'inUse',
		'warningLevelSummary',
		'city',
		'zip',
		'country',
		'phone',
	].map((name) => [name, `v-${name}`]),
);

async function run(
	params: Record<string, unknown>,
	typeVersion: number,
	items = [entity(LICENSEE)],
) {
	const request = vi.fn<(credential: string, options: Record<string, unknown>) => Promise<object>>(
		async () => ({
			statusCode: 200,
			body: { items: { item: items, totalpages: '1' } },
		}),
	);
	const context = {
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({
			baseUrl: 'https://api.example/rest',
			apiKey: 'test',
		}),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => false,
		getNode: () => ({ name: 'NetLicensing', typeVersion }),
		helpers: { httpRequestWithAuthentication: request },
	};
	const [output] = await node.execute.call(context as never);
	return { output: output.map((o) => o.json), request, context };
}

const rl = (value: string) => ({ __rl: true, mode: 'list', value });

describe('node versions', () => {
	it('names the default version in the codex file', () => {
		expect(codex.nodeVersion).toBe(String(description.defaultVersion));
	});

	it('offers version 2.1 to new nodes and keeps the earlier ones', () => {
		expect(description.version).toEqual([1, 2, 2.1]);
		expect(description.defaultVersion).toBe(2.1);
	});

	it('leaves a version 1 node without the new parameters', () => {
		const values = shown({ resource: 'licensee', operation: 'list' }, 1);
		expect(values).not.toHaveProperty('simplify');
		expect(values).not.toHaveProperty('sort');
	});
});

describe('resource locators', () => {
	it('has a plain dropdown of entities only in version 1', () => {
		const loaded = (v: number) =>
			properties(v).filter((p) => p.typeOptions?.loadOptionsMethod).length;
		expect(loaded(1)).toBeGreaterThan(0);
		expect(loaded(2)).toBe(0);
		const locators = properties(2).filter((p) => p.type === 'resourceLocator');
		expect(new Set(locators.map((p) => p.name))).toEqual(
			new Set([
				'parentNumber',
				'licenseTemplateNumber',
				'productNumber',
				'productModuleNumber',
				'licenseeNumber',
				'licensingModel',
			]),
		);
		for (const p of locators) {
			expect(p.modes?.map((m) => m.name)).toEqual(['list', 'id']);
			const method = p.modes![0].typeOptions!.searchListMethod as string;
			expect(node.methods.listSearch).toHaveProperty(method);
		}
	});

	it('searches the list by name or number', async () => {
		const { context } = await run({ resource: 'licensee', operation: 'get', number: 'C1' }, 2);
		const items = [
			entity({ number: 'P1', name: 'Alpha' }),
			entity({ number: 'P2', name: 'Beta' }),
		].map((item) => ({ ...item, type: 'Product' }));
		context.helpers.httpRequestWithAuthentication = vi.fn(async () => ({
			statusCode: 200,
			body: { items: { item: items, totalpages: '1' } },
		}));
		const found = await node.methods.listSearch.searchProducts.call(context as never, 'bet');
		expect(found).toEqual({ results: [{ name: 'Beta (P2)', value: 'P2' }] });
	});

	it('sends the number a locator holds, also from a collection', async () => {
		const created = await run(
			{
				resource: 'license',
				operation: 'create',
				parentNumber: rl('C1'),
				licenseTemplateNumber: rl('T1'),
			},
			2,
		);
		const body = new URLSearchParams(created.request.mock.calls[0][1].body as string);
		expect([body.get('licenseeNumber'), body.get('licenseTemplateNumber')]).toEqual(['C1', 'T1']);

		const listed = await run(
			{
				resource: 'licensee',
				operation: 'list',
				filters: { productNumber: rl('P1') },
			},
			2,
		);
		expect(listed.request.mock.calls[0][1].qs).toEqual({
			filter: 'productNumber=P1;page=0;items=100',
		});

		const module = await run(
			{
				resource: 'productModule',
				operation: 'update',
				number: 'M1',
				updateFields: { licensingModel: rl('Rental') },
			},
			2,
		);
		expect(module.request.mock.calls[0][1].body).toBe('licensingModel=Rental');
	});
});

describe('simplify', () => {
	const get = { resource: 'licensee', operation: 'get', number: 'C1' };

	it('is on by default in version 2, as Output for AI tools', () => {
		expect(shown(get, 2)).toMatchObject({ simplify: true });
		expect(shown(get, 2)).not.toHaveProperty('output');
		expect(shown(get, 2, true)).toMatchObject({ output: 'simplified' });
		expect(shown(get, 2, true)).not.toHaveProperty('simplify');
	});

	it('returns at most 10 fields, or all of them when off', async () => {
		const { output } = await run({ ...get, simplify: true }, 2);
		expect(Object.keys(output[0]).length).toBeLessThanOrEqual(10);
		expect(output[0]).toHaveProperty('number', 'v-number');
		expect(output[0]).not.toHaveProperty('phone');
		expect((await run({ ...get, simplify: false }, 2)).output[0]).toHaveProperty('phone');
		expect((await run(get, 1)).output[0]).toHaveProperty('phone');
	});

	it('applies to Get Many', async () => {
		const { output } = await run({ resource: 'licensee', operation: 'list', simplify: true }, 2);
		expect(output[0]).not.toHaveProperty('phone');
	});

	it('gives AI tools Raw, or the selected fields with the number', async () => {
		const tool = { ...get, simplify: undefined };
		expect((await run({ ...tool, output: 'raw' }, 2)).output[0]).toHaveProperty('phone');
		const selected = await run({ ...tool, output: 'selected', outputFields: ['name'] }, 2);
		expect(selected.output[0]).toEqual({ number: 'v-number', name: 'v-name' });
	});
});

describe('sorting', () => {
	it('moves into its own collection in version 2', async () => {
		const filters = properties(2).filter((p) => p.name === 'filters');
		const names = filters.flatMap((p) => (p.options as INodeProperties[]).map((o) => o.name));
		expect(names).not.toContain('sortorder');
		const list = { resource: 'licensee', operation: 'list', sort: { sortorder: 'name' } };
		expect(shown(list, 2)).toMatchObject({ sort: { sortorder: 'name' } });
		const { request } = await run(
			{
				resource: 'licensee',
				operation: 'list',
				sort: { sortorder: 'name', sortdirection: 'DESC' },
			},
			2,
		);
		expect((request.mock.calls[0][1].qs as { filter: string }).filter).toContain(
			'sortorder=name;sortdirection=DESC',
		);
	});
});

describe('placeholders', () => {
	it('start with "e.g." or "Add"', () => {
		const texts = [...properties(1), ...properties(2)].map((p) => p.placeholder).filter(Boolean);
		for (const placeholder of texts) expect(placeholder).toMatch(/^(e\.g\. |Add )/);
	});
});

describe('simplified promo code result', () => {
	const template = Object.fromEntries(
		[
			'number',
			'name',
			'active',
			'licenseType',
			'price',
			'currency',
			'productModuleNumber',
			'automatic',
			'hidden',
			'promoCode',
			'discountType',
			'discountAmount',
			'discountCurrency',
			'minCartTotal',
			'startDate',
			'endDate',
		].map((name) => [name, `v-${name}`]),
	);
	const resolve = {
		resource: 'product',
		operation: 'resolveDiscount',
		number: 'P1',
		promoCode: 'X',
	};
	const items = [{ ...entity(template), type: 'LicenseTemplate' }];

	it('keeps the discount, in at most ten fields', async () => {
		const [result] = (await run({ ...resolve, simplify: true }, 2.1, items)).output;
		expect(result).toMatchObject({
			discountType: 'v-discountType',
			discountAmount: 'v-discountAmount',
			discountCurrency: 'v-discountCurrency',
		});
		expect(Object.keys(result).length).toBeLessThanOrEqual(10);
	});

	it('keeps returning on a version 2 node what 0.3.2 returned', async () => {
		const [result] = (await run({ ...resolve, simplify: true }, 2, items)).output;
		expect(Object.keys(result)).toEqual([
			'number',
			'name',
			'active',
			'licenseType',
			'price',
			'currency',
			'productModuleNumber',
			'automatic',
		]);
	});

	it('lets an AI tool select the remaining discount fields', async () => {
		const picked = { ...resolve, output: 'selected', outputFields: ['startDate', 'endDate'] };
		const [result] = (await run(picked, 2, items)).output;
		expect(result).toEqual({ number: 'v-number', startDate: 'v-startDate', endDate: 'v-endDate' });
		const offered = properties(2)
			.filter((p) => p.name === 'outputFields')
			.flatMap((p) => (p.options ?? []).map((o) => (o as { value: string }).value));
		expect(offered).toEqual(expect.arrayContaining(['promoCode', 'minCartTotal', 'usedQuantity']));
	});
});

describe('fields a type requires', () => {
	const CONDITIONAL = [
		'maxCheckoutValidity',
		'nodeSecretMode',
		'timeVolume',
		'timeVolumePeriod',
		'maxSessions',
		'quantity',
	];
	const module = { resource: 'productModule', operation: 'create' };
	const template = { resource: 'licenseTemplate', operation: 'create' };
	const visible = (values: Record<string, unknown>, version: number) =>
		Object.keys(shown(values, version))
			.filter((name) => CONDITIONAL.includes(name))
			.sort();
	const inAdditionalFields = (resource: string, version: number) =>
		properties(version)
			.filter(
				(p) =>
					p.name === 'additionalFields' && p.displayOptions?.show?.resource?.includes(resource),
			)
			.flatMap((p) => (p.options as INodeProperties[]).map((o) => o.name))
			.filter((name) => CONDITIONAL.includes(name));

	it.each([
		[{ ...module, licensingModel: rl('Floating') }, ['maxCheckoutValidity']],
		[{ ...module, licensingModel: rl('NodeLocked') }, ['nodeSecretMode']],
		[{ ...module, licensingModel: rl('Subscription') }, []],
		[{ ...template, licenseType: 'TIMEVOLUME' }, ['timeVolume', 'timeVolumePeriod']],
		[{ ...template, licenseType: 'FLOATING' }, ['maxSessions']],
		[{ ...template, licenseType: 'QUANTITY' }, ['quantity']],
		[{ ...template, licenseType: 'FEATURE' }, []],
	])('shows them for %o', (values, expected) => {
		expect(visible(values, 2.1)).toEqual(expected);
		expect(visible(values, 2)).toEqual([]);
		expect(visible(values, 1)).toEqual([]);
	});

	it('moves them out of Additional Fields in version 2.1 only', () => {
		for (const resource of ['productModule', 'licenseTemplate']) {
			expect(inAdditionalFields(resource, 2.1)).toEqual([]);
			expect(inAdditionalFields(resource, 2).length).toBeGreaterThan(0);
			expect(inAdditionalFields(resource, 1)).toEqual(inAdditionalFields(resource, 2));
		}
	});

	async function sent(values: Record<string, unknown>, version: number) {
		const { request } = await run(values, version);
		return new URLSearchParams(request.mock.calls[0][1].body as string);
	}
	const create = {
		...template,
		name: 'T',
		parentNumber: 'M1',
		licenseType: 'TIMEVOLUME',
		timeVolume: 7,
		timeVolumePeriod: 'WEEK',
		maxSessions: 9,
	};

	it('sends only those of the chosen type', async () => {
		const body = await sent(create, 2.1);
		expect(body.get('timeVolume')).toBe('7');
		expect(body.get('timeVolumePeriod')).toBe('WEEK');
		expect(body.has('maxSessions')).toBe(false);
	});

	it('keeps reading Additional Fields on a version 2 node', async () => {
		const body = await sent({ ...create, additionalFields: { timeVolume: 3 } }, 2);
		expect(body.get('timeVolume')).toBe('3');
		expect(body.has('timeVolumePeriod')).toBe(false);
	});
});

describe('wording', () => {
	const named = (name: string) => properties(2.1).filter((p) => p.name === name);

	it('says that simplified results leave out Custom Properties', () => {
		for (const p of [...named('simplify'), ...named('output')]) {
			expect(p.hint).toMatch(/Custom Properties/);
		}
	});

	it('does not offer an ID for the fixed lists', () => {
		const labels = properties(2.1)
			.filter((p) => p.type === 'options' && p.options?.length)
			.map((p) => p.displayName);
		expect(labels.filter((label) => label.endsWith('Name or ID'))).toEqual([]);
	});

	it('warns that a cascading delete cannot be undone', () => {
		const [cascade] = named('forceCascade');
		expect(cascade.description).toMatch(/cannot be undone/);
	});
});

describe('descriptions of the fields a type requires', () => {
	const direct = (name: string) =>
		properties(2.1).find((p) => p.name === name && p.displayOptions?.show?.['@version'])!;

	it.each([
		['maxSessions', 'Number of concurrent sessions'],
		['quantity', 'Number of uses (Pay-per-Use), quota (Quota) or nodes (Node-Locked)'],
		['nodeSecretMode', 'Who provides the node secret: the validation call, or you in advance'],
	])('%s reads on its own', (name, description) => {
		expect(direct(name).description).toBe(description);
	});
});

describe('pickers for the item an operation acts on', () => {
	const targets = (version: number) =>
		properties(version).filter(
			(p) =>
				['number', 'sourceLicenseeNumber', 'licenseeNumber'].includes(p.name) &&
				// The list filters have a picker of the same name, without a resource of its own.
				p.displayOptions?.show?.resource !== undefined,
		);
	const pickers = (version: number) =>
		targets(version)
			.filter((p) => p.type === 'resourceLocator')
			.map((p) => `${p.displayOptions!.show!.resource![0]}.${p.name}`)
			.sort();

	it('offers them from version 2.1, for the core entities only', () => {
		expect(pickers(1)).toEqual([]);
		expect(pickers(2)).toEqual([]);
		expect(pickers(2.1)).toEqual([
			'bundle.licenseeNumber',
			'license.number',
			'licenseTemplate.number',
			'licensee.number',
			'licensee.sourceLicenseeNumber',
			'product.number',
			'productModule.number',
		]);
	});

	it('takes a number by default, and offers a searchable list', () => {
		for (const p of targets(2.1).filter((t) => t.type === 'resourceLocator')) {
			expect(p.default).toEqual({ mode: 'id', value: '' });
			expect(p.modes!.map((m) => m.name)).toEqual(['list', 'id']);
			expect(p.required).toBe(true);
			const method = p.modes![0].typeOptions!.searchListMethod as string;
			expect(node.methods.listSearch).toHaveProperty(method);
		}
	});

	it('sends the picked number', async () => {
		const { request } = await run(
			{ resource: 'licensee', operation: 'get', number: rl('C9') },
			2.1,
		);
		expect(request.mock.calls[0][1].url).toContain('/licensee/C9');
	});

	it('tells licenses with one name apart by number and customer', async () => {
		const { context } = await run({ resource: 'licensee', operation: 'get', number: 'C1' }, 2.1);
		const license = entity({ number: 'L1', name: 'Pro', licenseeNumber: 'C1' });
		context.helpers.httpRequestWithAuthentication = vi.fn(async () => ({
			statusCode: 200,
			body: { items: { item: [{ ...license, type: 'License' }], totalpages: '1' } },
		}));
		const search = (node.methods.listSearch as Record<string, unknown>).searchLicenses as (
			this: unknown,
		) => Promise<{ results: unknown }>;
		expect((await search.call(context)).results).toEqual([{ name: 'Pro (L1, C1)', value: 'L1' }]);
	});
});
