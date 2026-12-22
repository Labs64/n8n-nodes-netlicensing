import { afterEach, describe, expect, it, vi } from 'vitest';
import payloads from './fixtures/notification-payloads.json';

const created: Array<{ endpoint: string }> = [];
const deleted: string[] = [];

import { NetLicensingTrigger } from '../nodes/NetLicensingTrigger/NetLicensingTrigger.node';

const trigger = new NetLicensingTrigger();
const hooks = trigger.webhookMethods.default;

/** What the fake server holds; a test edits or removes it. */
let stored: Record<string, string> | undefined;
let returnNumber = true;
/** A status that every request answers with, with a message that does not say "missing". */
let failWith: number | undefined;

function hookContext(staticData: Record<string, unknown>, events = ['LICENSE_CREATED']) {
	const reply = (statusCode: number, values?: Record<string, string>) => ({
		statusCode,
		body: values
			? {
					items: {
						item: [
							{
								type: 'Notification',
								property: Object.entries(values).map(([name, value]) => ({ name, value })),
							},
						],
					},
				}
			: statusCode === 400
				? // What the API answers for a notification that does not exist.
					{
						infos: {
							info: [
								{
									id: 'NotFoundException',
									type: 'ERROR',
									value: 'Requested notification does not exist.',
								},
							],
						},
					}
				: undefined,
	});
	return {
		getCredentials: async () => ({ baseUrl: 'https://api.example', apiKey: 'test' }),
		helpers: {
			httpRequestWithAuthentication: async (
				_credential: string,
				options: { method: string; url: string; body?: string },
			) => {
				if (failWith) {
					return {
						statusCode: failWith,
						body: { infos: { info: [{ type: 'ERROR', value: 'Something else' }] } },
					};
				}
				if (options.method === 'DELETE') {
					deleted.push(options.url.split('/').pop()!);
					return reply(204);
				}
				if (options.method === 'GET') return stored ? reply(200, stored) : reply(400);
				stored = Object.fromEntries(new URLSearchParams(options.body));
				created.push(stored as never);
				return reply(200, returnNumber ? { number: 'N1' } : {});
			},
		},
		getNode: () => ({ name: 'NetLicensing Trigger' }),
		getNodeParameter: () => events,
		getNodeWebhookUrl: () => 'https://n8n.example/webhook/abc',
		getWorkflow: () => ({ id: 'w1' }),
		getWorkflowStaticData: () => staticData,
	} as never;
}

async function receive(secret: unknown, staticData: Record<string, unknown>) {
	const status = vi.fn(() => ({ send: vi.fn() }));
	const response = await trigger.webhook.call({
		getBodyData: () => ({ entities: { Event: [{ name: 'LICENSE_CREATED' }] } }),
		getHeaderData: () => ({}),
		getQueryData: () => (secret === undefined ? {} : { secret, other: '1' }),
		getNodeParameter: () => ['LICENSE_CREATED'],
		getWorkflowStaticData: () => staticData,
		getResponseObject: () => ({ status }),
	} as never);
	return { response, status };
}

describe('NetLicensing Trigger secret', () => {
	it('registers the webhook URL with a random secret', async () => {
		const data: Record<string, unknown> = {};
		await hooks.create.call(hookContext(data));
		const secret = new URL(created.at(-1)!.endpoint).searchParams.get('secret');
		expect(secret).toMatch(/^[0-9a-f]{64}$/);
		expect(data.secret).toBe(secret);
		expect(await hooks.checkExists.call(hookContext(data))).toBe(true);
	});

	it('replaces a registration that has no secret', async () => {
		const data: Record<string, unknown> = { notificationNumber: 'OLD' };
		expect(await hooks.checkExists.call(hookContext(data))).toBe(false);
		await hooks.create.call(hookContext(data));
		expect(deleted).toContain('OLD');
	});

	it.each([undefined, 'wrong', ['s3cret']])('rejects secret %j', async (secret) => {
		const { response, status } = await receive(secret, { secret: 's3cret' });
		expect(status).toHaveBeenCalledWith(401);
		expect(response).toEqual({ noWebhookResponse: true });
	});

	it('rejects everything when no secret is stored', async () => {
		const { status } = await receive('', {});
		expect(status).toHaveBeenCalledWith(401);
	});

	it('accepts the right secret and keeps it out of the output', async () => {
		const { response } = await receive('s3cret', { secret: 's3cret' });
		expect(response.workflowData![0][0].json.query).toEqual({ other: '1' });
	});
});

describe('NetLicensing Trigger events', () => {
	const receiveEvent = async (body: object) =>
		await trigger.webhook.call({
			getBodyData: () => body,
			getHeaderData: () => ({}),
			getQueryData: () => ({ secret: 's' }),
			getNodeParameter: () => ['LICENSE_CREATED'],
			getWorkflowStaticData: () => ({ secret: 's' }),
		} as never);
	const deliver = async (body: object) => (await receiveEvent(body)).workflowData![0];
	const standard = (name: string) => ({ origin: 'Notification', entities: { Event: [{ name }] } });

	it('asks for the standard payload', async () => {
		await hooks.create.call(hookContext({}));
		expect(created.at(-1)).toMatchObject({ payload: '{$}' });
	});

	it('starts no execution for an event that was not chosen', async () => {
		// Without workflowData n8n answers the sender and runs nothing.
		expect(await receiveEvent(standard('LICENSEE_CREATED'))).toEqual({});
	});

	it('filters by the event of the standard payload', async () => {
		const [passed] = await deliver(standard('LICENSE_CREATED'));
		expect(passed.json.event).toBe('LICENSE_CREATED');
	});

	it.each([{}, { event: 'LICENSE_CREATED' }, { type: 'LICENSE_CREATED' }, { entities: { Event: [{}] } }])(
		'starts no execution for %j, which does not name an event where NetLicensing does',
		async (body) => {
			expect(await receiveEvent(body)).toEqual({});
		},
	);
});

describe('NetLicensing Trigger when the API fails for another reason', () => {
	afterEach(() => {
		failWith = undefined;
	});

	it.each([400, 401, 500])('keeps what it knows when HTTP %i is not a missing notification', async (status) => {
		failWith = status;
		const data: Record<string, unknown> = { notificationNumber: 'N1', secret: 's' };
		await expect(hooks.delete.call(hookContext(data))).rejects.toThrow('Something else');
		expect(data).toEqual({ notificationNumber: 'N1', secret: 's' });
		await expect(hooks.checkExists.call(hookContext(data))).rejects.toThrow('Something else');
	});

	it('still takes a missing notification for gone', async () => {
		stored = undefined;
		const data: Record<string, unknown> = { notificationNumber: 'N1', secret: 's' };
		expect(await hooks.checkExists.call(hookContext(data))).toBe(false);
		await hooks.delete.call(hookContext(data));
		expect(data).toEqual({});
	});
});

describe('NetLicensing Trigger registration', () => {
	const register = async () => {
		const data: Record<string, unknown> = {};
		await hooks.create.call(hookContext(data));
		return data;
	};

	it('fails activation when no notification number comes back', async () => {
		returnNumber = false;
		const data: Record<string, unknown> = {};
		await expect(hooks.create.call(hookContext(data))).rejects.toThrow('not registered');
		expect(data).toEqual({});
		returnNumber = true;
	});

	it.each([
		['was deleted', () => (stored = undefined)],
		['was deactivated', () => (stored!.active = 'false')],
		['points elsewhere', () => (stored!.endpoint = 'https://other.example')],
		['has another payload', () => (stored!.payload = 'x')],
	])('registers again when the notification %s', async (_what, change) => {
		const data = await register();
		change();
		expect(await hooks.checkExists.call(hookContext(data))).toBe(false);
	});

	it('registers again when the selected events change', async () => {
		const data = await register();
		const context = hookContext(data, ['LICENSEE_CREATED']);
		expect(await hooks.checkExists.call(context)).toBe(false);
	});

	it.each(Object.entries(payloads))('passes the documented %s payload', async (name, body) => {
		const response = await trigger.webhook.call({
			getBodyData: () => body,
			getHeaderData: () => ({}),
			getQueryData: () => ({ secret: 's' }),
			getNodeParameter: () => [name],
			getWorkflowStaticData: () => ({ secret: 's' }),
		} as never);
		expect(response.workflowData![0][0].json.event).toBe(name);
	});
});
