import { describe, expect, it, vi } from 'vitest';

const created: Array<{ endpoint: string }> = [];
const deleted: string[] = [];

import { NetLicensingTrigger } from '../nodes/NetLicensingTrigger/NetLicensingTrigger.node';

const trigger = new NetLicensingTrigger();
const hooks = trigger.webhookMethods.default;

function hookContext(staticData: Record<string, unknown>) {
	return {
		getCredentials: async () => ({ baseUrl: 'https://api.example', apiKey: 'test' }),
		helpers: {
			httpRequestWithAuthentication: async (
				_credential: string,
				options: { method: string; url: string; body?: string },
			) => {
				if (options.method === 'DELETE') deleted.push(options.url.split('/').pop()!);
				else created.push(Object.fromEntries(new URLSearchParams(options.body)) as never);
				const property = [{ name: 'number', value: 'N1' }];
				return { statusCode: 200, body: { items: { item: [{ type: 'Notification', property }] } } };
			},
		},
		getNodeParameter: () => ['LICENSE_CREATED'],
		getNodeWebhookUrl: () => 'https://n8n.example/webhook/abc',
		getWorkflow: () => ({ id: 'w1' }),
		getWorkflowStaticData: () => staticData,
	} as never;
}

async function receive(secret: unknown, staticData: Record<string, unknown>) {
	const status = vi.fn(() => ({ send: vi.fn() }));
	const response = await trigger.webhook.call({
		getBodyData: () => ({ event: 'LICENSE_CREATED' }),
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
