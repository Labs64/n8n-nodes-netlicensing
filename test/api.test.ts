import { describe, expect, it, vi } from 'vitest';
import {
	buildFilter,
	buildProperties,
	executeOperation,
	groupModuleParameters,
	listItems,
	moneyAsNumbers,
	redactSecret,
	OPERATIONS,
	type ApiRequest,
	toEntity,
	toParams,
	type Send,
} from '../nodes/NetLicensing/api';

const item = (type: string, values: Record<string, string>) => ({
	type,
	property: Object.entries(values).map(([name, value]) => ({ name, value })),
});

/** An answer of the API with nothing in it. */
const EMPTY = { infos: { info: [] } };

const server = (body: unknown = EMPTY, status = 200) => vi.fn<Send>(async () => ({ status, body }));

describe('numbers in answers', () => {
	const entity = (values: Record<string, string>) =>
		toEntity({ type: 'License', property: Object.entries(values).map(([name, value]) => ({ name, value })) });

	it('turns plain numbers of the numeric fields into numbers', () => {
		expect(entity({ price: '12.50', quota: '-3', quantity: '0' })).toEqual({ price: 12.5, quota: -3, quantity: 0 });
		expect(moneyAsNumbers({ totalPrice: '9.90' })).toEqual({ totalPrice: 9.9 });
	});

	it.each([' ', '0x10', '1e3', '1,5', 'Infinity'])('leaves %j as text', (value) => {
		expect(entity({ price: value })).toEqual({ price: value });
		expect(moneyAsNumbers({ totalPrice: value })).toEqual({ totalPrice: value });
	});
});

describe('request format', () => {
	it.each([
		['licensee', 'productNumber'],
		['productModule', 'productNumber'],
		['licenseTemplate', 'productModuleNumber'],
		['license', 'licenseeNumber'],
	])('sends the parent of %s as %s', async (resource, param) => {
		const send = server();
		const template = resource === 'license' ? { licenseTemplateNumber: 'T1' } : {};
		await executeOperation(send, resource, 'create', { parentNumber: 'P1', ...template });
		expect(send.mock.calls[0][0].params).toEqual({ [param]: 'P1', ...template });
	});

	it.each([
		['licensee', {}, 'Product is empty'],
		['productModule', { parentNumber: '' }, 'Product is empty'],
		['licenseTemplate', {}, 'Product Module is empty'],
		['license', { licenseTemplateNumber: 'T1' }, 'Licensee Number is empty'],
		['license', { parentNumber: 'C1' }, 'License Template is empty'],
	])('names what %s needs when it is empty', async (resource, params, message) => {
		const send = server();
		await expect(executeOperation(send, resource, 'create', params)).rejects.toThrow(
			`${message}. Enter a value, and check that any expression returns one`,
		);
		expect(send).not.toHaveBeenCalled();
	});

	it.each([
		['license', 'activate', 'true'],
		['licensee', 'deactivate', 'false'],
	])('%s %s changes only the active flag', async (resource, operation, active) => {
		const send = server();
		await executeOperation(send, resource, operation, { number: 'N' });
		expect(send).toHaveBeenCalledWith({
			method: 'POST',
			path: `${resource}/N`,
			params: { active },
		});
	});

	it('posts an update to the escaped entity path', async () => {
		const send = server();
		await executeOperation(send, 'productModule', 'update', {
			number: 'a/b c',
			properties: { active: false, price: 5 },
		});
		expect(send).toHaveBeenCalledWith({
			method: 'POST',
			path: 'productmodule/a%2Fb%20c',
			params: { active: 'false', price: '5' },
		});
	});

	it('sends arrays comma-separated and transaction dates in lower case', async () => {
		const send = server();
		await executeOperation(send, 'transaction', 'create', {
			properties: { dateClosed: '2026-12-12', events: ['A', 'B'] },
		});
		expect(send.mock.calls[0][0].params).toEqual({ dateclosed: '2026-12-12', events: 'A,B' });
	});

	it('numbers module validation parameters and reads the results', async () => {
		const send = server({
			ttl: '2026-12-13T00:00:00Z',
			items: {
				item: [item('ProductModuleValidation', { productModuleNumber: 'M1', valid: 'true' })],
			},
		});
		const result = await executeOperation(send, 'licensee', 'validate', {
			number: 'C1',
			dryRun: true,
			licenseeName: 'Acme',
			moduleParameters: { M1: { sessionId: 's' }, M2: { usedQuantity: '10' } },
		});
		expect(send.mock.calls[0][0]).toEqual({
			method: 'POST',
			path: 'licensee/C1/validate',
			params: {
				licenseeName: 'Acme',
				dryRun: 'true',
				productModuleNumber0: 'M1',
				sessionId0: 's',
				productModuleNumber1: 'M2',
				usedQuantity1: '10',
			},
		});
		expect(result).toEqual({
			ttl: '2026-12-13T00:00:00Z',
			validations: { M1: { productModuleNumber: 'M1', valid: true } },
		});
	});

	it.each([
		['licensee', 'transfer', 'licensee/N/transfer', { sourceLicenseeNumber: 'S' }],
		['bundle', 'obtain', 'bundle/N/obtain', { licenseeNumber: 'S' }],
	])('%s %s', async (resource, operation, path, params) => {
		const send = server();
		await executeOperation(send, resource, operation, { number: 'N', ...params });
		expect(send).toHaveBeenCalledWith({ method: 'POST', path, params });
	});

	it('rejects unknown, unsupported and incomplete operations', async () => {
		const send = server();
		await expect(executeOperation(send, 'nope', 'get', {})).rejects.toThrow('Unknown resource');
		await expect(executeOperation(send, 'token', 'update', {})).rejects.toThrow('not supported');
		await expect(executeOperation(send, 'licensee', 'create', {})).rejects.toThrow(
			'Product is empty',
		);
		await expect(executeOperation(send, 'product', 'get', {})).rejects.toThrow(
			'Product Number is empty',
		);
		expect(send).not.toHaveBeenCalled();
	});

	it('covers 12 resources and 61 operations', () => {
		expect(Object.keys(OPERATIONS)).toHaveLength(12);
		expect(Object.values(OPERATIONS).flat()).toHaveLength(61);
	});
});

describe('responses', () => {
	it('converts known value types and keeps identifiers as text', async () => {
		const send = server({
			items: {
				item: [
					item('License', {
						number: '007',
						price: '9.50',
						hidden: 'false',
						datecreated: '2026-12-12',
					}),
				],
			},
		});
		expect(await executeOperation(send, 'license', 'get', { number: '007' })).toEqual({
			number: '007',
			price: 9.5,
			hidden: false,
			dateCreated: '2026-12-12',
		});
	});

	it('reports the NetLicensing message and status', async () => {
		const infos = [{ type: 'ERROR', value: 'Licensee not found' }];
		const send = server(JSON.stringify({ infos: { info: infos } }), 400);
		await expect(executeOperation(send, 'licensee', 'get', { number: 'x' })).rejects.toMatchObject({
			message: 'Licensee not found. Check that the number entered exists',
			status: 400,
			infos,
		});
	});

	it('fails on an HTTP status without a message', async () => {
		await expect(
			executeOperation(server('<html>', 502), 'product', 'get', { number: 'x' }),
		).rejects.toThrow('HTTP 502');
	});
});

describe('parameter helpers', () => {
	it('merges typed fields with custom properties, typed fields win', () => {
		expect(
			buildProperties('create', 'product', {
				name: 'Demo',
				licenseeAutoCreate: false,
				customProperties: {
					property: [
						{ name: 'tier', value: 'gold' },
						{ name: 'name', value: 'x' },
					],
				},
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
		vi.fn(async ({ params }: ApiRequest) => {
			const page = Number(/page=(\d+)/.exec(params.filter)![1]);
			return {
				status: 200,
				body: { items: { totalpages: '3', item: [item('Product', { number: `${page}` })] } },
			};
		});

	it('follows every page when no limit is given', async () => {
		const send = paged();
		expect(await listItems(send, 'product', 'list', {})).toHaveLength(3);
		expect(send).toHaveBeenCalledTimes(3);
	});

	it('stops at the limit and keeps user filters', async () => {
		const send = paged();
		expect(await listItems(send, 'product', 'list', { active: 'true' }, 2)).toHaveLength(2);
		expect(send.mock.calls[0][0].params.filter).toBe('active=true;page=0;items=100');
		expect(send).toHaveBeenCalledTimes(2);
	});

	it('refuses a filter value that would add another filter', async () => {
		const send = paged();
		await expect(
			listItems(send, 'license', 'list', { licenseeNumber: 'C1;licenseeNumber=C2' }),
		).rejects.toThrow('must not contain');
		expect(send).not.toHaveBeenCalled();
	});

	it('lets a chosen parent win over a custom filter', () => {
		expect(
			buildFilter({
				licenseeNumber: 'C1',
				customFilters: { filter: [{ name: 'licenseeNumber', value: 'C2' }] },
			}),
		).toEqual({ licenseeNumber: 'C1' });
	});

	it('reads utility lists without paging', async () => {
		const send = server({ items: { item: [item('LicenseType', { name: 'FEATURE' })] } });
		expect(await listItems(send, 'utility', 'listLicenseTypes', {})).toEqual([{ name: 'FEATURE' }]);
		expect(send).toHaveBeenCalledWith({ method: 'GET', path: 'utility/licenseTypes', params: {} });
	});
});

describe('documented endpoints', () => {
	it('repeats the discount parameter and joins other lists', async () => {
		const send = server();
		await executeOperation(send, 'product', 'update', {
			number: 'P',
			properties: { discount: ['10;EUR;1', '20;EUR;5%'] },
		});
		expect(send.mock.calls[0][0].params).toEqual({ discount: ['10;EUR;1', '20;EUR;5%'] });
	});

	it.each(['token', 'bundle', 'notification'])('deletes a %s without forceCascade', async (r) => {
		const send = server();
		await executeOperation(send, r, 'delete', { number: 'N', forceCascade: true });
		expect(send.mock.calls[0][0].params).toEqual({});
	});

	it('refuses used and reserve quantity together', async () => {
		const send = server();
		await expect(
			executeOperation(send, 'licensee', 'validate', {
				number: 'C',
				moduleParameters: { M: { usedQuantity: '1', reserveQuantity: '1' } },
			}),
		).rejects.toThrow('not both');
		expect(send).not.toHaveBeenCalled();
	});

	it('saves the parent feature under its documented name', () => {
		expect(buildProperties('update', 'license', { parentfeature: 'L1' })).toEqual({
			parentFeature: 'L1',
		});
	});

	it.each([
		[401, 'Check the API key'],
		[402, 'pricing plan'.replace('pricing ', '')],
		[403, 'role of the API key'],
	])('explains HTTP %i', async (status, hint) => {
		const send = server({ infos: { info: [{ type: 'ERROR', value: 'No' }] } }, status);
		await expect(executeOperation(send, 'product', 'get', { number: 'P' })).rejects.toThrow(hint);
	});

	it('does not blame the key role for a 403 without a message', async () => {
		const send = server(undefined, 403);
		await expect(executeOperation(send, 'product', 'get', { number: 'P' })).rejects.toThrow(
			'blocked before it reached the API',
		);
	});

	it('tells how long to wait after HTTP 429', async () => {
		const send = vi.fn<Send>(async () => ({ status: 429, retryAfter: '7' }));
		await expect(executeOperation(send, 'product', 'get', { number: 'P' })).rejects.toThrow(
			'Retry after 7 seconds',
		);
	});

	it('turns chart lists into named series', async () => {
		const send = server({
			items: {
				item: [
					{
						type: 'Chart',
						list: [
							{ name: 'Properties', property: [{ name: 'unit', value: 'month' }] },
							{ name: 'RequestsPerDay', property: [{ name: 'data', value: '[[1,2]]' }] },
						],
					},
				],
			},
		});
		expect(await executeOperation(send, 'report', 'get', { reportName: 'requests-day' })).toEqual({
			report: 'requests-day',
			unit: 'month',
			series: { RequestsPerDay: [[1, 2]] },
		});
	});
});

describe('volume discounts', () => {
	it.each([[[]], [['']], [['', '']]])(
		'sends an empty discount for %j, which clears them',
		(value) => {
			expect(toParams({ discount: value })).toEqual({ discount: '' });
		},
	);

	it('still sends one parameter per discount', () => {
		expect(toParams({ discount: ['1;EUR;10%', '', '2;EUR;5'] })).toEqual({
			discount: ['1;EUR;10%', '2;EUR;5'],
		});
	});
});

describe('module parameters', () => {
	it.each([
		[{ moduleNumber: '', name: 'usedQuantity', value: '5' }],
		[{ moduleNumber: 'M1', name: '', value: '5' }],
		[{ moduleNumber: '', name: 'usedQuantity', value: 0 as unknown as string }],
	])('refuses a value that would be dropped: %j', (entry) => {
		expect(() => groupModuleParameters([entry])).toThrow('Module Number');
	});

	it('ignores a row without a value', () => {
		expect(groupModuleParameters([{ moduleNumber: '', name: 'sessionId', value: '' }])).toEqual({});
	});
});

describe('text properties', () => {
	it.each([
		'number',
		'name',
		'licenseeNumber',
		'licenseeName',
		'aliases',
		'description',
		'version',
	])('keeps %s as text even when it reads like a boolean', (name) => {
		expect(toEntity(item('Licensee', { [name]: 'true' }))).toEqual({ [name]: 'true' });
	});

	it('still converts flags and custom boolean properties', () => {
		expect(toEntity(item('Licensee', { active: 'true', myFlag: 'false' }))).toEqual({
			active: true,
			myFlag: false,
		});
	});
});

describe('PayPal subject', () => {
	it.each(['paypalSubject', 'paypal.subject'])('sends %s as paypal.subject', (name) => {
		expect(buildProperties('update', 'paymentMethod', { [name]: 'x@y.z' })).toEqual({
			'paypal.subject': 'x@y.z',
		});
	});
});

describe('one-time requests', () => {
	it('marks Send Order Confirmation as not repeatable', async () => {
		const send = server();
		await executeOperation(send, 'transaction', 'sendOrderConfirmation', { number: 'T1' });
		expect(send.mock.calls[0][0]).toMatchObject({ method: 'GET', once: true });
	});
});

describe('pricing table answer', () => {
	const render = (body: string, status = 200) =>
		executeOperation(server(body, status), 'productModule', 'renderPricingTable', { number: 'M1' });

	it('returns the HTML of the table, whose container the wiki names nlic-pricing-table', async () => {
		const html = '<div class="nlic-pricing-table"><div class="nlic-column"></div></div>';
		expect(await render(html)).toEqual({ html });
	});

	it('refuses a page that is not the table, such as a sign-in page of a gateway', async () => {
		await expect(render('<html><body>Sign in</body></html>')).rejects.toThrow(
			'The answer (HTTP 200) is not a pricing table of NetLicensing. Check the Base URL of the credential',
		);
	});
});

describe('pricing table errors', () => {
	it.each([
		[401, 'Check the API key'],
		[403, 'role of the API key'],
		[429, 'Too many requests'],
		[400, 'must exist and use the PricingTable model'],
	])('explains HTTP %i', async (status, text) => {
		await expect(
			executeOperation(server('<html/>', status), 'productModule', 'renderPricingTable', {
				number: 'M1',
			}),
		).rejects.toThrow(text);
	});
});

describe('trigger secret in a renamed notification', () => {
	const ours = 'a1'.repeat(32);

	it('is masked whatever the notification is called', () => {
		const entity = {
			name: 'My CRM hook',
			endpoint: `https://n8n.example/webhook/x?secret=${ours}&v=1`,
		};
		expect(redactSecret(entity).endpoint).toBe('https://n8n.example/webhook/x?secret=***&v=1');
	});

	it('leaves the secret of a notification the user set up alone', () => {
		const entity = { name: 'My CRM hook', endpoint: 'https://crm.example/in?secret=their-own' };
		expect(redactSecret(entity)).toEqual(entity);
	});
});

describe('a masked secret', () => {
	const endpoint = 'https://crm.example/in?secret=***';

	it.each(['create', 'update'])('is never written back by %s', async (operation) => {
		const send = vi.fn();
		await expect(
			executeOperation(send, 'notification', operation, { number: 'N1', properties: { endpoint } }),
		).rejects.toThrow(/\*\*\*.*Endpoint/);
		expect(send).not.toHaveBeenCalled();
	});
});

describe('messages use the words of the form', () => {
	it.each([
		['licensee', 'validate', 'Licensee Number is empty'],
		['productModule', 'renderPricingTable', 'Product Module Number is empty'],
		['licensee', 'transfer', 'Licensee Number is empty'],
		['report', 'get', 'Report is empty'],
	])('%s %s says "%s"', async (resource, operation, message) => {
		await expect(executeOperation(vi.fn(), resource, operation, {})).rejects.toThrow(
			`${message}. Enter a value, and check that any expression returns one`,
		);
	});

	it.each([400, 404])('says what to check when something is missing, HTTP %i', async (status) => {
		const send: Send = async () => ({
			status,
			body: { infos: { info: [{ type: 'ERROR', value: 'Requested product does not exist' }] } },
		});
		await expect(executeOperation(send, 'product', 'get', { number: 'P' })).rejects.toThrow(
			'Requested product does not exist. Check that the number entered exists',
		);
	});
});

describe('advice on a refused request', () => {
	it('names the Base URL for a 404 without a message from NetLicensing', async () => {
		const send: Send = async () => ({ status: 404, body: '<html>Not Found</html>' });
		await expect(executeOperation(send, 'product', 'get', { number: 'P' })).rejects.toThrow(
			'NetLicensing request failed (HTTP 404). Check the Base URL of the credential',
		);
	});

	it('is not added to a 400 about something else', async () => {
		const send: Send = async () => ({
			status: 400,
			body: { infos: { info: [{ type: 'ERROR', value: 'Number already exists' }] } },
		});
		await expect(executeOperation(send, 'product', 'get', { number: 'P' })).rejects.toThrow(
			/^Number already exists$/,
		);
	});
});

const envelope = (type: string, property: Record<string, string>, list: unknown[] = []) => ({
	infos: { info: [] },
	items: {
		item: [{ type, property: Object.entries(property).map(([name, value]) => ({ name, value })), list }],
	},
});

describe('a payment method', () => {
	const sent = {
		number: 'STRIPE',
		active: 'true',
		'stripe.accessToken': 'sk_secret',
		'stripe.refreshToken': 'rt_secret',
		'stripe.publishableKey': 'pk_public',
		'stripe.userId': 'acct_1',
		'paypal.subject': 'shop@example.com',
		'some.other': 'x',
	};

	it.each(['get', 'update'])('gives no provider secrets to %s', async (operation) => {
		const send: Send = async () => ({ status: 200, body: envelope('PaymentMethod', sent) });
		const entity = await executeOperation(send, 'paymentMethod', operation, {
			number: 'STRIPE',
			properties: { active: true },
		});
		expect(entity).toEqual({
			number: 'STRIPE',
			active: true,
			'stripe.publishableKey': 'pk_public',
			'stripe.userId': 'acct_1',
			'paypal.subject': 'shop@example.com',
		});
	});
});

describe('a successful answer', () => {
	it.each([
		['a web page', '<html>Sign in</html>'],
		['other JSON', { ok: true }],
		['nothing', ''],
	])('that is %s is not a success', async (_what, body) => {
		const send: Send = async () => ({ status: 200, body });
		await expect(executeOperation(send, 'product', 'delete', { number: 'P' })).rejects.toThrow(
			'not from NetLicensing',
		);
	});

	it('may be the empty 204 of a delete', async () => {
		const send: Send = async () => ({ status: 204, body: '' });
		await expect(executeOperation(send, 'product', 'delete', { number: 'P' })).resolves.toEqual({ deleted: true });
	});
});

describe('a list named like a property', () => {
	it('keeps both, the list as <name>List', () => {
		expect(
			toEntity({
				property: [{ name: 'valid', value: 'true' }],
				list: [{ name: 'valid', property: [{ name: 'valid', value: 'false' }] }],
			}),
		).toEqual({ valid: true, validList: [{ valid: false }] });
	});
});
