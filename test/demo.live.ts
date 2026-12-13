/**
 * Runs the nodes against the public NetLicensing demo account (demo/demo).
 * Creates entities numbered N8N-DEMO-* and deletes them again. `npm run demo`.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { NetLicensingApi } from '../credentials/NetLicensingApi.credentials';
import { NetLicensing } from '../nodes/NetLicensing/NetLicensing.node';
import { NetLicensingTrigger } from '../nodes/NetLicensingTrigger/NetLicensingTrigger.node';

const BASE_URL = 'https://go.netlicensing.io/core/v2/rest';
const run = Math.random().toString(36).slice(2, 8).toUpperCase();
const id = (kind: string) => `N8N-DEMO-${kind}-${run}`;

interface Options {
	method: string;
	url: string;
	headers: Record<string, string>;
	body?: string;
	qs?: Record<string, string>;
}

/** Set by the first HTTP 401: repeating a wrong password could lock the shared account. */
let rejected = false;

/** Stands in for n8n's HTTP helper. */
async function httpRequestWithAuthentication(_credential: string, options: Options) {
	if (rejected) throw new Error('The demo login was rejected. No further requests are sent.');
	const query = options.qs ? `?${new URLSearchParams(options.qs)}` : '';
	const response = await fetch(options.url + query, {
		method: options.method,
		body: options.body,
		headers: { ...options.headers, Authorization: `Basic ${btoa('demo:demo')}` },
	});
	rejected = response.status === 401;
	const text = await response.text();
	const json = response.headers.get('content-type')?.includes('json');
	return { statusCode: response.status, body: text && json ? JSON.parse(text) : text };
}

const context = {
	getCredentials: async () => ({ baseUrl: BASE_URL, apiKey: 'unused' }),
	helpers: { httpRequestWithAuthentication },
};

type Json = Record<string, unknown>;

async function node(params: Record<string, unknown>): Promise<Json[]> {
	const [output] = await new NetLicensing().execute.call({
		...context,
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => false,
		getNode: () => ({ name: 'NetLicensing' }),
	} as never);
	return output.map((item) => item.json as Json);
}

const valid = async () => {
	const [result] = await node({ resource: 'licensee', operation: 'validate', number: id('C') });
	const validations = result.validations as Record<string, { valid?: boolean }>;
	return validations[id('M')]?.valid;
};

const toggle = (resource: string, operation: string, number: string) =>
	node({ resource, operation, number });

describe('demo account', () => {
	const webhookData: Json = {};
	const trigger = new NetLicensingTrigger();
	const hook = {
		...context,
		getNode: () => ({ name: 'NetLicensing Trigger' }),
		getNodeParameter: () => ['LICENSE_CREATED'],
		getNodeWebhookUrl: () => 'https://example.invalid/webhook/n8n-demo',
		getWorkflow: () => ({ id: id('WF') }),
		getWorkflowStaticData: () => webhookData,
	} as never;
	let tokenNumber: string | undefined;
	let bundleNumber: string | undefined;

	afterAll(async () => {
		const failures: unknown[] = [];
		const cleanUp = async (action: () => Promise<unknown>) =>
			await action().catch((error) => failures.push(error));
		await cleanUp(() => trigger.webhookMethods.default.delete.call(hook));
		if (tokenNumber) {
			await cleanUp(() => node({ resource: 'token', operation: 'delete', number: tokenNumber }));
		}
		if (bundleNumber) {
			await cleanUp(() => node({ resource: 'bundle', operation: 'delete', number: bundleNumber }));
		}
		await cleanUp(() =>
			node({
				resource: 'product',
				operation: 'delete',
				number: id('P'),
				deleteOptions: { forceCascade: true },
			}),
		);
		expect(failures).toEqual([]);
	});

	it('creates a product, module, template, licensee and license', async () => {
		await node({
			resource: 'product',
			operation: 'create',
			name: id('P'),
			version: '1.0',
			additionalFields: { number: id('P') },
		});
		await node({
			resource: 'productModule',
			operation: 'create',
			parentNumber: id('P'),
			name: id('M'),
			licensingModel: 'Subscription',
			additionalFields: { number: id('M') },
		});
		await node({
			resource: 'licenseTemplate',
			operation: 'create',
			parentNumber: id('M'),
			name: id('T'),
			licenseType: 'TIMEVOLUME',
			additionalFields: {
				number: id('T'),
				timeVolume: 30,
				timeVolumePeriod: 'DAY',
				price: 10,
				currency: 'EUR',
			},
		});
		await node({
			resource: 'licensee',
			operation: 'create',
			parentNumber: id('P'),
			additionalFields: { number: id('C') },
		});
		const [license] = await node({
			resource: 'license',
			operation: 'create',
			parentNumber: id('C'),
			licenseTemplateNumber: id('T'),
			additionalFields: { number: id('L'), startDate: 'now' },
		});
		expect(license.number).toBe(id('L'));
	});

	it('validates, and follows Deactivate and Activate', async () => {
		expect(await valid()).toBe(true);
		await toggle('license', 'deactivate', id('L'));
		expect(await valid()).toBe(false);
		await toggle('license', 'activate', id('L'));
		expect(await valid()).toBe(true);
		await toggle('licensee', 'deactivate', id('C'));
		expect(await valid().catch(() => false)).not.toBe(true);
		await toggle('licensee', 'activate', id('C'));
	});

	it('limits Get Many to the chosen parent', async () => {
		const numbers = async (resource: string, filters: Json) =>
			(await node({ resource, operation: 'list', filters, returnAll: true })).map((e) => e.number);
		expect(await numbers('licensee', { productNumber: id('P') })).toEqual([id('C')]);
		expect(await numbers('productModule', { productNumber: id('P') })).toEqual([id('M')]);
		expect(await numbers('licenseTemplate', { productModuleNumber: id('M') })).toEqual([id('T')]);
		expect(await numbers('license', { licenseeNumber: id('C') })).toEqual([id('L')]);
		const transactions = await node({
			resource: 'transaction',
			operation: 'list',
			filters: { licenseeNumber: id('C') },
			returnAll: true,
		});
		for (const t of transactions) expect(t.licenseeNumber ?? id('C')).toBe(id('C'));
	});

	it('creates a shop link and filters tokens by type', async () => {
		const [token] = await node({
			resource: 'token',
			operation: 'create',
			tokenType: 'SHOP',
			licenseeNumber: id('C'),
		});
		tokenNumber = token.number as string;
		expect(token.shopURL).toMatch(/^https:\/\//);
		const shops = await node({
			resource: 'token',
			operation: 'list',
			filters: { tokenType: 'SHOP' },
			limit: 20,
		});
		expect(shops.length).toBeGreaterThan(0);
		expect(new Set(shops.map((t) => t.tokenType))).toEqual(new Set(['SHOP']));
	});

	it('registers a webhook, verifies it and notices its removal', async () => {
		await trigger.webhookMethods.default.create.call(hook);
		expect(await trigger.webhookMethods.default.checkExists.call(hook)).toBe(true);
		const number = webhookData.notificationNumber;
		const [notification] = await node({ resource: 'notification', operation: 'get', number });
		expect(notification.endpoint).toContain('secret=***');
		await node({ resource: 'notification', operation: 'delete', number });
		expect(await trigger.webhookMethods.default.checkExists.call(hook)).toBe(false);
	});

	it('refuses a second license with the same number', async () => {
		await expect(
			node({
				resource: 'license',
				operation: 'create',
				parentNumber: id('C'),
				licenseTemplateNumber: id('T'),
				additionalFields: { number: id('L'), startDate: 'now' },
			}),
		).rejects.toThrow();
	});

	it('covers discounts, aliases and custom properties', async () => {
		await node({
			resource: 'product',
			operation: 'update',
			number: id('P'),
			updateFields: { discount: ['100.00;EUR;10%', '200.00;EUR;25.00'] },
		});
		const [product] = await node({ resource: 'product', operation: 'get', number: id('P') });
		expect(product.discount).toHaveLength(2);

		// an unrelated update keeps the discounts, an empty list clears them
		const update = (updateFields: Json) =>
			node({ resource: 'product', operation: 'update', number: id('P'), updateFields });
		const [kept] = await update({ version: '1.1' });
		expect(kept.discount).toHaveLength(2);
		const [cleared] = await update({ discount: [] });
		expect(cleared.discount).toBeUndefined();
		await update({ discount: ['100.00;EUR;10%'] });

		await node({
			resource: 'productModule',
			operation: 'create',
			parentNumber: id('P'),
			name: id('D'),
			licensingModel: 'Discount',
			additionalFields: { number: id('D') },
		});
		await node({
			resource: 'licenseTemplate',
			operation: 'create',
			parentNumber: id('D'),
			name: id('DT'),
			licenseType: 'FEATURE',
			additionalFields: {
				number: id('DT'),
				hidden: true,
				promoCode: `P${run}`,
				discountType: 'PERCENT',
				discountAmount: 15,
			},
		});
		const [discount] = await node({
			resource: 'product',
			operation: 'resolveDiscount',
			number: id('P'),
			promoCode: `P${run}`,
			resolveOptions: { cartTotal: '50.00' },
		});
		expect(discount.number).toBe(id('DT'));
	});

	it('transfers licenses and obtains a bundle', async () => {
		await node({
			resource: 'licensee',
			operation: 'create',
			parentNumber: id('P'),
			additionalFields: { number: id('C2'), aliases: id('ALIAS') },
		});
		await node({
			resource: 'bundle',
			operation: 'create',
			name: id('B'),
			licenseTemplateNumbers: id('T'),
			additionalFields: { number: id('B') },
		});
		bundleNumber = id('B');
		const licenses = await node({
			resource: 'bundle',
			operation: 'obtain',
			number: id('B'),
			licenseeNumber: id('C2'),
		});
		expect(licenses).toHaveLength(1);
		await node({
			resource: 'licensee',
			operation: 'update',
			number: id('C2'),
			updateFields: { markedForTransfer: true },
		});
		const [transfer] = await node({
			resource: 'licensee',
			operation: 'transfer',
			number: id('C'),
			sourceLicenseeNumber: id('C2'),
		});
		expect(transfer.success).toBe(true);
	});

	it('sorts, and reads currencies, a report and a pricing table', async () => {
		const sorted = await node({
			resource: 'licensee',
			operation: 'list',
			filters: { productNumber: id('P'), sortorder: 'number', sortdirection: 'DESC' },
			returnAll: true,
		});
		const numbers = sorted.map((l) => String(l.number));
		expect(numbers).toEqual([...numbers].sort().reverse());

		const currencies = await node({ resource: 'utility', operation: 'listCurrencies', limit: 10 });
		expect(currencies.map((c) => c.name)).toEqual(['EUR', 'USD']);

		const [report] = await node({ resource: 'report', operation: 'get', reportName: 'requests-day' });
		expect(Object.keys(report.series as Json).length).toBeGreaterThan(0);

		const [table] = await node({
			resource: 'productModule',
			operation: 'renderPricingTable',
			number: 'G36QQNFV-DEMO',
		});
		expect(table.html).toContain('nlic-pricing-table');
	});

	it('lets a Licensee role key pass the credential test', async () => {
		const [token] = await node({
			resource: 'token',
			operation: 'create',
			tokenType: 'APIKEY',
			apiKeyRole: 'ROLE_APIKEY_LICENSEE',
		});
		const { request } = new NetLicensingApi().test;
		const query = new URLSearchParams(request.qs as Record<string, string>);
		expect(rejected).toBe(false);
		const response = await fetch(`${BASE_URL}${request.url}?${query}`, {
			headers: { Accept: 'application/json', Authorization: `Basic ${btoa(`apiKey:${token.number}`)}` },
		});
		await node({ resource: 'token', operation: 'delete', number: token.number });
		expect(response.status).toBe(200);
	});

	it('reports a missing entity with the server message', async () => {
		await expect(
			node({ resource: 'product', operation: 'get', number: id('NONE') }),
		).rejects.toThrow('does not exist');
	});
});
