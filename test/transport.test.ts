import { describe, expect, it, vi } from 'vitest';
import { redactSecret, toParams } from '../nodes/NetLicensing/api';
import { NetLicensingApi } from '../credentials/NetLicensingApi.credentials';
import { createSend, retryAfterSeconds } from '../nodes/NetLicensing/transport';

async function setup(statuses: number[], credentials: object = {}) {
	const request = vi.fn(async () => ({
		statusCode: statuses.shift() ?? 200,
		headers: { 'retry-after': '0' },
	}));
	const send = await createSend({
		getNode: () => ({ name: 'NetLicensing' }),
		getCredentials: async () => ({ baseUrl: 'https://api.example', ...credentials }),
		helpers: { httpRequestWithAuthentication: request },
	} as never);
	return { send, request };
}

describe('retries', () => {
	it.each([
		['GET', 429, 2],
		['POST', 429, 2],
		['GET', 503, 2],
		['POST', 503, 1],
		['DELETE', 503, 1],
		['GET', 400, 1],
	] as const)('%s after HTTP %i sends %i request(s)', async (method, status, calls) => {
		const { send, request } = await setup([status]);
		await send({ method, path: 'product', params: {} });
		expect(request).toHaveBeenCalledTimes(calls);
	});

	it('gives up after three attempts', async () => {
		const { send, request } = await setup([429, 429, 429, 429]);
		expect((await send({ method: 'GET', path: 'product', params: {} })).status).toBe(429);
		expect(request).toHaveBeenCalledTimes(3);
	});
});

describe('Retry-After', () => {
	const now = Date.parse('2026-10-21T07:00:00Z');
	it.each([
		['7', 7],
		[' 30 ', 30],
		['0', 0],
		[new Date(now + 5000).toUTCString(), 5],
		[new Date(now - 60_000).toUTCString(), 0],
		['soon', undefined],
		['', undefined],
		['1.5', undefined],
		['12 Oct', undefined],
		[undefined, undefined],
	])('reads %j as %j seconds', (header, seconds) => {
		expect(retryAfterSeconds(header, now)).toBe(seconds);
	});

	it('rounds the wait up to a whole second', () => {
		expect(retryAfterSeconds(new Date(now + 5000).toUTCString(), now + 500)).toBe(5);
	});

	it('reports the seconds until a date that is far away, and does not wait for it', async () => {
		const date = new Date(Date.now() + 3_600_000).toUTCString();
		const request = vi.fn(async () => ({ statusCode: 429, headers: { 'retry-after': date } }));
		const send = await createSend({
			getNode: () => ({ name: 'NetLicensing' }),
			getCredentials: async () => ({ baseUrl: 'https://api.example' }),
			helpers: { httpRequestWithAuthentication: request },
		} as never);
		const answer = await send({ method: 'GET', path: 'product', params: {} });
		expect(request).toHaveBeenCalledTimes(1);
		expect(Number(answer.retryAfter)).toBeGreaterThan(3590);
	});
});

describe('safety', () => {
	it('refuses http unless the credential allows it', async () => {
		await expect(setup([], { baseUrl: 'http://agent:8080' })).rejects.toThrow('unencrypted');
		await expect(
			setup([], { baseUrl: 'http://agent:8080', allowHttp: true }),
		).resolves.toBeDefined();
	});

	it('hides the secret of webhooks registered by the trigger only', () => {
		const endpoint = 'https://n8n.example/h?secret=abc&x=1';
		expect(redactSecret({ name: 'n8n w1', endpoint }).endpoint).toBe(
			'https://n8n.example/h?secret=***&x=1',
		);
		expect(redactSecret({ name: 'CRM', endpoint }).endpoint).toBe(endpoint);
	});

	it('sends an object value as JSON', () => {
		expect(toParams({ meta: { a: 1 } })).toEqual({ meta: '{"a":1}' });
	});
});

describe('one-time requests', () => {
	const confirm = { method: 'GET', path: 'x', params: {}, once: true } as const;

	it.each([
		[503, 1],
		[429, 2],
	])('after HTTP %i sends %i request(s)', async (status, calls) => {
		const { send, request } = await setup([status]);
		await send(confirm);
		expect(request).toHaveBeenCalledTimes(calls);
	});

	it('is not repeated after a network failure', async () => {
		const { send, request } = await setup([]);
		request.mockRejectedValue({ message: 'socket hang up' });
		await expect(send(confirm)).rejects.toThrow();
		expect(request).toHaveBeenCalledTimes(1);
	});
});

describe('Base URL with surrounding spaces', () => {
	it('is still refused when it uses http', async () => {
		await expect(setup([], { baseUrl: '  http://agent:8080 ' })).rejects.toThrow('unencrypted');
	});

	it('is trimmed before the request', async () => {
		const { send, request } = await setup([], { baseUrl: ' https://api.example/ ' });
		await send({ method: 'GET', path: 'product', params: {} });
		expect(request.mock.calls[0]).toMatchObject([
			'netLicensingApi',
			{ url: 'https://api.example/product' },
		]);
	});

	it('fails the credential test for an http address that no node would use', () => {
		const { baseURL } = new NetLicensingApi().test.request;
		expect(baseURL).toContain(
			'$credentials.allowHttp || !/^http:/i.test($credentials.baseUrl.trim()) ?',
		);
		// Otherwise the address is a sentence, which no request can be sent to.
		const refused = / : "([^"]+)" }}$/.exec(baseURL!)?.[1];
		expect(refused).toContain('Allow Unencrypted HTTP');
		expect(() => new URL(`${refused}/product`)).toThrow();
	});

	it('is trimmed in both branches of the credential test', () => {
		const { baseURL } = new NetLicensingApi().test.request;
		expect(baseURL!.match(/\$credentials\.baseUrl\.trim\(\)/g)).toHaveLength(2);
		expect(baseURL).not.toMatch(/\$credentials\.baseUrl(?!\.trim\(\))/);
	});
});
