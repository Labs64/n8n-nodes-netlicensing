import { describe, expect, it, vi } from 'vitest';
import { NetLicensing } from '../nodes/NetLicensing/NetLicensing.node';
import { NetLicensingTrigger } from '../nodes/NetLicensingTrigger/NetLicensingTrigger.node';

async function run(params: Record<string, unknown>, status = 200, continueOnFail = false) {
	const request = vi.fn<(credential: string, options: Record<string, unknown>) => Promise<object>>(
		async () => ({
			statusCode: status,
			body: status < 400 ? {} : { infos: { info: [{ type: 'ERROR', value: 'Nope' }] } },
		}),
	);
	const [output] = await new NetLicensing().execute.call({
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({ baseUrl: 'https://api.example/rest/', apiKey: 'test' }),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => continueOnFail,
		getNode: () => ({ name: 'NetLicensing' }),
		helpers: { httpRequestWithAuthentication: request },
	} as never);
	return { output: output.map((item) => item.json), request };
}

describe('NetLicensing node', () => {
	it('posts required, additional and custom fields as a form', async () => {
		const { request } = await run({
			resource: 'product',
			operation: 'create',
			name: 'Demo',
			version: '1.0',
			additionalFields: {
				licenseeAutoCreate: true,
				customProperties: { property: [{ name: 'tier', value: 'gold & more' }] },
			},
		});
		const [credential, options] = request.mock.calls[0];
		expect(credential).toBe('netLicensingApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: 'https://api.example/rest/product',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		});
		expect(Object.fromEntries(new URLSearchParams(options.body as string))).toEqual({
			active: 'true',
			name: 'Demo',
			version: '1.0',
			licenseeAutoCreate: 'true',
			tier: 'gold & more',
		});
	});

	it('limits Get Many to the chosen licensee', async () => {
		const { request } = await run({
			resource: 'license',
			operation: 'list',
			filters: { licenseeNumber: 'C1' },
		});
		expect(request.mock.calls[0][1].qs).toEqual({ filter: 'licenseeNumber=C1;page=0;items=100' });
	});

	it('returns deleted: true and passes Force Cascade', async () => {
		const { output, request } = await run({
			resource: 'product',
			operation: 'delete',
			number: 'P1',
			deleteOptions: { forceCascade: true },
		});
		expect(request.mock.calls[0][1].qs).toEqual({ forceCascade: 'true' });
		expect(output).toEqual([{ deleted: true }]);
	});

	it('throws the NetLicensing message, or returns it with Continue On Fail', async () => {
		const params = { resource: 'product', operation: 'get', number: 'P1' };
		await expect(run(params, 404)).rejects.toThrow('Nope');
		const { output } = await run(params, 404, true);
		expect(output[0]).toMatchObject({ error: 'Nope', status: 404 });
	});
});

describe('operation list', () => {
	it('describes every operation', () => {
		const lists = new NetLicensing().description.properties.filter((p) => p.name === 'operation');
		for (const option of lists.flatMap((p) => p.options ?? [])) {
			expect(option).toHaveProperty('description', expect.any(String));
		}
	});
});

describe('example workflows', () => {
	const types: Record<string, string[]> = {
		'@labs64/n8n-nodes-netlicensing.netLicensing': new NetLicensing().description.properties.map(
			(p) => p.name,
		),
		'@labs64/n8n-nodes-netlicensing.netLicensingTrigger':
			new NetLicensingTrigger().description.properties.map((p) => p.name),
	};

	type Workflow = { nodes: Array<{ type: string; parameters: Record<string, unknown> }> };
	const examples = import.meta.glob<Workflow>('../examples/*.json', {
		eager: true,
		import: 'default',
	});

	it.each(Object.entries(examples))('%s has no open webhook', (_file, { nodes }) => {
		for (const node of nodes.filter((n) => n.type === 'n8n-nodes-base.webhook')) {
			expect(node.parameters.authentication).toBe('headerAuth');
		}
	});

	it.each(Object.entries(examples))('%s uses only existing parameters', (_file, { nodes }) => {
		for (const node of nodes.filter((n) => n.type in types)) {
			for (const name of Object.keys(node.parameters)) expect(types[node.type]).toContain(name);
		}
	});
});
