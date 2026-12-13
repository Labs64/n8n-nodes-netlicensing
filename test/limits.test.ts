import { describe, expect, it, vi } from 'vitest';
import { listItems, type Send } from '../nodes/NetLicensing/api';
import { NetLicensing } from '../nodes/NetLicensing/NetLicensing.node';

/** A server with `totalPages` pages of one product each, named Item <page>. */
function server(totalPages: number) {
	const pages: number[] = [];
	const body = (filter: string) => {
		const page = Number(/page=(\d+)/.exec(filter)?.[1] ?? 0);
		pages.push(page);
		const property = [
			{ name: 'number', value: `P${page}` },
			{ name: 'name', value: `Item ${page}` },
		];
		return { items: { item: [{ type: 'Product', property }], totalpages: String(totalPages) } };
	};
	return { pages, body };
}

describe('Return All', () => {
	const send = (totalPages: number) => {
		const { pages, body } = server(totalPages);
		const fn: Send = async ({ params }) => ({ status: 200, body: body(String(params.filter)) });
		return { pages, fn };
	};

	it('stops with advice instead of collecting more than 100 pages', async () => {
		const { pages, fn } = send(101);
		await expect(listItems(fn, 'product', 'list', {})).rejects.toThrow(/10,000.*Filters.*Limit/);
		// the first answer already tells, so nothing further is read
		expect(pages).toEqual([0]);
	});

	it('still returns everything up to that size, and obeys an explicit Limit beyond it', async () => {
		expect(await listItems(send(100).fn, 'product', 'list', {})).toHaveLength(100);
		expect(await listItems(send(101).fn, 'product', 'list', {}, 2)).toHaveLength(2);
	});
});

describe('list search', () => {
	async function search(totalPages: number, query?: string, token?: string) {
		const { pages, body } = server(totalPages);
		const context = {
			getCredentials: async () => ({ baseUrl: 'https://api.example/rest', apiKey: 'test' }),
			getNode: () => ({ name: 'NetLicensing' }),
			helpers: {
				httpRequestWithAuthentication: vi.fn(
					async (_credential: string, options: { qs: { filter: string } }) => ({
						statusCode: 200,
						body: body(options.qs.filter),
					}),
				),
			},
		};
		const found = await new NetLicensing().methods.listSearch.searchProducts.call(
			context as never,
			query,
			token,
		);
		return { found, pages };
	}

	it('reads one page and hands out a token for the next', async () => {
		const first = await search(3);
		expect(first.pages).toEqual([0]);
		expect(first.found).toEqual({
			results: [{ name: 'Item 0 (P0)', value: 'P0' }],
			paginationToken: '1',
		});
		const last = await search(3, undefined, '2');
		expect(last.pages).toEqual([2]);
		expect(last.found.paginationToken).toBeUndefined();
	});

	it('reads on until a page matches', async () => {
		const { found, pages } = await search(30, 'item 4');
		expect(pages).toEqual([0, 1, 2, 3, 4]);
		expect(found).toMatchObject({ results: [{ value: 'P4' }], paginationToken: '5' });
	});

	it('finds an entry past the first 1,000 in one request', async () => {
		// n8n asks for no further page when a search comes back empty.
		const { found } = await search(30, 'item 24');
		expect(found.results).toEqual([{ name: 'Item 24 (P24)', value: 'P24' }]);
	});

	it('gives up after 100 pages without a match, keeping the place', async () => {
		const { found, pages } = await search(130, 'nothing');
		expect(pages).toHaveLength(100);
		expect(found).toEqual({ results: [], paginationToken: '100' });
	});
});

describe('Return All on a saved version 1 workflow', () => {
	async function getMany(typeVersion: number) {
		const { pages, body } = server(101);
		const params: Record<string, unknown> = {
			resource: 'product',
			operation: 'list',
			returnAll: true,
		};
		const [output] = await new NetLicensing().execute.call({
			getInputData: () => [{ json: {} }],
			getCredentials: async () => ({ baseUrl: 'https://api.example/rest', apiKey: 'test' }),
			getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
				name in params ? params[name] : fallback,
			continueOnFail: () => false,
			getNode: () => ({ name: 'NetLicensing', typeVersion }),
			helpers: {
				httpRequestWithAuthentication: async (
					_credential: string,
					options: { qs: { filter: string } },
				) => ({ statusCode: 200, body: body(options.qs.filter) }),
			},
		} as never);
		return { output, pages };
	}

	it('still returns everything', async () => {
		expect((await getMany(1)).output).toHaveLength(101);
	});

	it('is capped on version 2', async () => {
		await expect(getMany(2)).rejects.toThrow(/10,000/);
	});
});
