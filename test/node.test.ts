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

describe('fields', () => {
	it('has no parameter name with a dot, which n8n would read as nesting', () => {
		const names = new NetLicensing().description.properties.flatMap((p) =>
			(p.options ?? []).map((o) => ('type' in o && o.type !== 'hidden' ? o.name : '')),
		);
		expect(names.filter((name) => name.includes('.'))).toEqual([]);
	});

	it('still declares the old PayPal name, so n8n does not drop it', () => {
		const options = new NetLicensing().description.properties.flatMap((p) => p.options ?? []);
		expect(options).toContainEqual(
			expect.objectContaining({ name: 'paypal.subject', type: 'hidden' }),
		);
	});

	it('clears volume discounts when the field is added and left empty', async () => {
		const { request } = await run({
			resource: 'product',
			operation: 'update',
			number: 'P1',
			updateFields: { discount: [] },
		});
		expect(request.mock.calls[0][1].body).toBe('discount=');
	});

	it('describes the trigger as receiving events only', () => {
		expect(new NetLicensingTrigger().description.description).toBe(
			'Starts a workflow when NetLicensing sends an event',
		);
	});
});

describe('payment example', () => {
	it('stops a payment without a customer before anything is created', async () => {
		const { default: workflow } = await import('../examples/stripe-payment-to-license.json');
		const connections = workflow.connections as Record<string, { main: { node: string }[][] }>;
		const after = (name: string) => connections[name].main[0][0].node;
		const webhook = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.webhook')!.name;
		const filter = workflow.nodes.find((n) => n.type === 'n8n-nodes-base.filter')!;
		expect(after(webhook)).toBe(filter.name);
		expect(after(filter.name)).toBe('Create Licensee');
		expect(JSON.stringify(filter.parameters)).toContain('data.object.customer');
	});
});
