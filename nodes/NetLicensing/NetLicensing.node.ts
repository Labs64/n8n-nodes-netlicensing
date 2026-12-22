import {
	NodeApiError,
	NodeConnectionTypes,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeListSearchResult,
	type INodeExecutionData,
	type INodePropertyOptions,
	type INodeType,
	type IDataObject,
	type INodeProperties,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';
import {
	buildFilter,
	buildProperties,
	CASCADING,
	executeOperation,
	groupModuleParameters,
	listItems,
	listPage,
	moneyAsNumbers,
	NetLicensingError,
	OPERATIONS,
	redactSecret,
	type OperationParams,
} from './api';
import { entityFields, REQUIRED_FIELDS, TYPE_FIELDS } from './fields';
import { createSend } from './transport';
import {
	bySpec,
	byTarget,
	byType,
	byVersion,
	keptFields,
	outputProperties,
	pick,
	SEARCH_METHODS,
	sortProperties,
	unwrap,
	unwrapAll,
} from './versions';

const RESOURCE_LABELS: Record<string, string> = {
	product: 'Product',
	productModule: 'Product Module',
	licenseTemplate: 'License Template',
	licensee: 'Licensee',
	license: 'License',
	bundle: 'Bundle',
	token: 'Token (Shop / API Key / Action)',
	transaction: 'Transaction',
	notification: 'Notification (Webhook)',
	paymentMethod: 'Payment Method',
	report: 'Report',
	utility: 'Utility',
};

const OPERATION_LABELS: Record<string, string> = {
	activate: 'Activate',
	create: 'Create',
	deactivate: 'Deactivate',
	delete: 'Delete',
	get: 'Get',
	list: 'Get Many',
	update: 'Update',
	validate: 'Validate',
	transfer: 'Transfer Licenses',
	obtain: 'Obtain',
	renderPricingTable: 'Render Pricing Table',
	resolveDiscount: 'Resolve Promo Code',
	sendOrderConfirmation: 'Send Order Confirmation',
	listCountries: 'Get Countries',
	listCurrencies: 'Get Currencies',
	listLicenseTypes: 'Get License Types',
	listLicensingModels: 'Get Licensing Models',
};

const LIST_OPERATIONS = [
	'list',
	'listCountries',
	'listCurrencies',
	'listLicenseTypes',
	'listLicensingModels',
];

const singular = (resource: string) =>
	resource === 'token'
		? 'token'
		: (RESOURCE_LABELS[resource] ?? resource).toLowerCase().replace(/ \(.*\)/, '');

function actionLabel(resource: string, operation: string): string {
	const object = singular(resource);
	if (operation === 'list') return `Get many ${object}s`;
	if (operation === 'transfer') return 'Transfer licenses';
	if (operation === 'renderPricingTable') return 'Render pricing table';
	if (operation === 'resolveDiscount') return 'Resolve promo code';
	if (operation === 'sendOrderConfirmation') return 'Send order confirmation';
	if (operation.startsWith('list')) {
		const label = OPERATION_LABELS[operation].toLowerCase();
		return label.charAt(0).toUpperCase() + label.slice(1);
	}
	return `${OPERATION_LABELS[operation]} ${object}`;
}

/** Lowest API key role per endpoint, as the REST API reference lists it. */
function requiredRole(resource: string, operation: string): string | undefined {
	const read = ['get', 'list'].includes(operation);
	switch (resource) {
		case 'product':
			return read || operation === 'resolveDiscount' ? 'Licensee' : 'Maintenance';
		case 'productModule':
		case 'licenseTemplate':
			return read || operation === 'renderPricingTable' ? 'Analytics' : 'Maintenance';
		case 'licensee':
			if (operation === 'list') return 'Analytics';
			return ['get', 'validate', 'transfer'].includes(operation) ? 'Licensee' : 'Operation';
		case 'license':
			return read ? 'Licensee' : 'Operation';
		case 'bundle':
			if (read) return 'Analytics';
			return ['create', 'update'].includes(operation) ? 'Maintenance' : 'Operation';
		case 'token':
			return operation === 'create' ? 'Licensee' : 'Admin';
		case 'transaction':
			return read || operation === 'sendOrderConfirmation' ? 'Analytics' : 'Admin';
		case 'notification':
		case 'paymentMethod':
			return 'Admin';
		case 'utility':
		case 'report':
			return 'Analytics';
		default:
			return undefined;
	}
}

/** Shown under each operation, and read by AI agents picking one. */
function describeOperation(resource: string, operation: string): string {
	const object = singular(resource);
	const special: Record<string, string> = {
		'license:activate': 'Count a deactivated license in validation again',
		'license:deactivate': 'Revoke a license without deleting it',
		'licensee:activate': 'Unblock a customer',
		'licensee:deactivate': 'Block a customer: no validation and no new licenses',
		'licensee:validate': 'Check what a customer is allowed to use',
		'licensee:transfer':
			'Move the licenses of another licensee to this one. NetLicensing then deletes that other licensee',
		'bundle:obtain': 'Create the licenses of a bundle for a licensee',
		'token:create': 'Create a shop link, an API key or another token',
		'product:resolveDiscount': 'Find the discount a promo code gives',
		'productModule:renderPricingTable': 'Get the HTML pricing table of a PricingTable module',
		'transaction:sendOrderConfirmation': 'E-mail the order confirmation of a transaction',
		'report:get': 'Get the data of a chart report',
	};
	const generic: Record<string, string> = {
		create: `Create a new ${object}`,
		delete: `Delete a ${object} permanently`,
		get: `Get one ${object} by its number`,
		list: `List ${object}s, with optional filters`,
		update: `Change fields of a ${object}`,
		listCountries: 'List countries with their VAT rates',
		listCurrencies: 'List the supported currencies',
		listLicenseTypes: 'List the license types NetLicensing supports',
		listLicensingModels: 'List the licensing models NetLicensing supports',
	};
	const text = special[`${resource}:${operation}`] ?? generic[operation];
	const role = requiredRole(resource, operation);
	if (resource !== 'token') return role ? `${text}. API key role: ${role} or higher.` : text;
	const roles =
		operation === 'create'
			? 'Licensee or higher for Shop and Action tokens, Admin for the others'
			: `${role} or higher`;
	const key =
		operation === 'delete'
			? ''
			: ' The number of an API Key token is the key, and the execution data keeps it.';
	return `${text}. API key role: ${roles}.${key}`;
}

const resourceOptions: INodePropertyOptions[] = Object.keys(OPERATIONS)
	.map((resource) => ({
		name: RESOURCE_LABELS[resource] ?? resource,
		value: resource,
	}))
	.sort((a, b) => a.name.localeCompare(b.name));

const defaultOperation = (operations: string[]) =>
	operations.includes('list') ? 'list' : operations[0];

const operationProperties: INodeProperties[] = Object.entries(OPERATIONS).map(
	([resource, operations]) => ({
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: [resource] } },
		options: operations
			.map((operation) => ({
				name: OPERATION_LABELS[operation],
				value: operation,
				action: actionLabel(resource, operation),
				description: describeOperation(resource, operation),
			}))
			.sort((a, b) => a.name.localeCompare(b.name)),
		default: defaultOperation(operations),
	}),
);

// One "Number" field per resource, so each is labelled after what it identifies.
const numberProperties: INodeProperties[] = Object.keys(OPERATIONS)
	.filter((resource) => resource !== 'utility' && resource !== 'report')
	.map((resource) => {
		const label = resource === 'token' ? 'Token' : RESOURCE_LABELS[resource].replace(/ \(.*\)/, '');
		return {
			displayName: `${label} Number`,
			name: 'number',
			type: 'string',
			default: '',
			required: true,
			displayOptions: {
				show: {
					resource: [resource],
					operation: [
						'activate',
						'deactivate',
						'delete',
						'get',
						'obtain',
						'renderPricingTable',
						'resolveDiscount',
						'sendOrderConfirmation',
						'transfer',
						'update',
						'validate',
					],
				},
			},
		};
	});

const parentProperties: INodeProperties[] = (
	[
		['licensee', 'Product', 'getProducts'],
		['productModule', 'Product', 'getProducts'],
		['licenseTemplate', 'Product Module', 'getProductModules'],
		['license', 'Licensee', 'getLicensees'],
	] as const
).map(([resource, label, method]) => ({
	displayName: `${label} Name or ID`,
	name: 'parentNumber',
	type: 'options',
	typeOptions: { loadOptionsMethod: method },
	default: '',
	required: true,
	description:
		'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
	displayOptions: { show: { resource: [resource], operation: ['create'] } },
}));

const nameValueValues: INodeProperties[] = [
	{ displayName: 'Name', name: 'name', type: 'string', default: '' },
	{ displayName: 'Value', name: 'value', type: 'string', default: '' },
];

const fromList = (displayName: string, name: string, method: string): INodeProperties => ({
	displayName,
	name,
	type: 'options',
	typeOptions: { loadOptionsMethod: method },
	default: '',
	description:
		'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
});

/** Filters the API supports besides paging and sorting. */
const SCOPE_FILTERS: Record<string, INodeProperties> = {
	licensee: fromList('Product Name or ID', 'productNumber', 'getProducts'),
	productModule: fromList('Product Name or ID', 'productNumber', 'getProducts'),
	licenseTemplate: fromList(
		'Product Module Name or ID',
		'productModuleNumber',
		'getProductModules',
	),
	license: fromList('Licensee Name or ID', 'licenseeNumber', 'getLicensees'),
	transaction: fromList('Licensee Name or ID', 'licenseeNumber', 'getLicensees'),
	token: {
		displayName: 'Token Type',
		name: 'tokenType',
		type: 'options',
		options: [
			{ name: 'Action', value: 'ACTION' },
			{ name: 'API Key', value: 'APIKEY' },
			{ name: 'Default', value: 'DEFAULT' },
			{ name: 'Shop', value: 'SHOP' },
		],
		default: 'SHOP',
	},
};

const customFilters: INodeProperties = {
	displayName: 'Custom Filters',
	name: 'customFilters',
	type: 'fixedCollection',
	typeOptions: { multipleValues: true },
	placeholder: 'Add Filter',
	default: {},
	options: [{ displayName: 'Filter', name: 'filter', values: nameValueValues }],
};

const sortFields: INodeProperties[] = [
	{
		displayName: 'Sort By',
		name: 'sortorder',
		type: 'string',
		default: 'number',
		description:
			'Property to sort by, such as number. NetLicensing rejects a property it cannot sort by.',
	},
	{
		displayName: 'Sort Direction',
		name: 'sortdirection',
		type: 'options',
		options: [
			{ name: 'Ascending', value: 'ASC' },
			{ name: 'Descending', value: 'DESC' },
		],
		default: 'ASC',
	},
];

const shopOnly: INodeProperties = {
	displayName: 'Shop Only',
	name: 'shopOnly',
	type: 'boolean',
	default: false,
	description: 'Whether to return only transactions made in the NetLicensing Shop',
};

const filterProperties: INodeProperties[] = Object.keys(OPERATIONS)
	.filter((resource) => OPERATIONS[resource].includes('list'))
	.map((resource) => ({
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: { show: { resource: [resource], operation: ['list'] } },
		options: [
			customFilters,
			...(SCOPE_FILTERS[resource] ? [SCOPE_FILTERS[resource]] : []),
			// Transactions are always sorted newest first.
			...(resource === 'transaction' ? [shopOnly] : sortFields),
		].sort((a, b) => a.displayName.localeCompare(b.displayName)),
	}));

async function loadOptionsFor(
	this: ILoadOptionsFunctions,
	resource: string,
	operation = 'list',
): Promise<INodePropertyOptions[]> {
	const send = await createSend(this);
	const items = await listItems(send, resource, operation, {}, 1000);
	return items.map(toOption);
}

function toOption(item: Record<string, unknown>) {
	const value = String(item.number ?? item.name);
	// Licenses often share a name, so their customer helps to tell them apart.
	const detail = [item.number, item.licenseeNumber].filter(Boolean).join(', ');
	return { name: item.name && item.number ? `${item.name} (${detail})` : value, value };
}

/**
 * How many pages one search request reads while nothing matches: 10,000 entries, as far as Return
 * All goes. n8n asks for no further page when a search comes back empty.
 */
const SEARCH_PAGES = 100;

/**
 * The list of a resource locator, loaded a page at a time. The API cannot search
 * by name, so pages are read until one has a match.
 */
async function searchList(
	this: ILoadOptionsFunctions,
	resource: string,
	operation = 'list',
	query = '',
	token?: string,
): Promise<INodeListSearchResult> {
	const send = await createSend(this);
	const wanted = query.toLowerCase();
	let page = Number(token ?? 0);
	for (let read = 1; ; read++, page++) {
		const { items, totalPages } = await listPage(send, resource, operation, page);
		const results = items.map(toOption).filter((o) => o.name.toLowerCase().includes(wanted));
		if (items.length === 0 || page + 1 >= totalPages) return { results };
		if (results.length > 0 || read === SEARCH_PAGES) {
			return { results, paginationToken: String(page + 1) };
		}
	}
}

/** The list searches behind the resource locators of version 2. */
const parentSearches = Object.fromEntries(
	Object.entries(SEARCH_METHODS).map(([loader, search]) => {
		const [resource, operation] =
			loader === 'getLicensingModels'
				? ['utility', 'listLicensingModels']
				: {
						getProducts: ['product'],
						getProductModules: ['productModule'],
						getLicensees: ['licensee'],
						getLicenseTemplates: ['licenseTemplate'],
					}[loader as 'getProducts']!;
		return [
			search,
			async function (this: ILoadOptionsFunctions, query?: string, token?: string) {
				return await searchList.call(this, resource, operation, query, token);
			},
		];
	}),
);

/** Every list search: the parents of version 2, and the licenses of version 2.1. */
const listSearch = {
	...parentSearches,
	async searchLicenses(this: ILoadOptionsFunctions, query?: string, token?: string) {
		return await searchList.call(this, 'license', 'list', query, token);
	},
};

export class NetLicensing implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'NetLicensing',
		name: 'netLicensing',
		icon: {
			light: 'file:netlicensing.svg',
			dark: 'file:netlicensing.dark.svg',
		},
		group: ['transform'],
		version: [1, 2, 2.1, 2.2],
		defaultVersion: 2.2,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage NetLicensing products, licensees, licenses and validation',
		documentationUrl: 'https://netlicensing.io/wiki/n8n',
		defaults: { name: 'NetLicensing' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'netLicensingApi', required: true }],
		usableAsTool: true,
		properties: bySpec(byTarget(
			byType(
				byVersion([
					{
						displayName: 'Resource',
						name: 'resource',
						type: 'options',
						noDataExpression: true,
						options: resourceOptions,
						default: 'licensee',
					},
					...operationProperties,
					...numberProperties,
					...parentProperties,
					{
						displayName: 'License Template Name or ID',
						name: 'licenseTemplateNumber',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getLicenseTemplates' },
						default: '',
						required: true,
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
						displayOptions: {
							show: { resource: ['license'], operation: ['create'] },
						},
					},
					...entityFields,
					{
						displayName: 'Report',
						name: 'reportName',
						type: 'options',
						options: [
							{
								name: 'Licenses and Revenue per Day',
								value: 'licenses-revenue-day',
							},
							{ name: 'Requests per Day', value: 'requests-day' },
							{ name: 'Revenue per License Type', value: 'revenue-license-type' },
						],
						default: 'requests-day',
						required: true,
						displayOptions: { show: { resource: ['report'], operation: ['get'] } },
					},
					{
						displayName: 'Report Filters',
						name: 'reportFilters',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						placeholder: 'Add Filter',
						default: {},
						description: 'Such as start, end and unit',
						displayOptions: { show: { resource: ['report'], operation: ['get'] } },
						options: [{ displayName: 'Filter', name: 'filter', values: nameValueValues }],
					},
					{
						displayName: 'Promo Code',
						name: 'promoCode',
						type: 'string',
						default: '',
						required: true,
						displayOptions: {
							show: { resource: ['product'], operation: ['resolveDiscount'] },
						},
					},
					{
						displayName: 'Options',
						name: 'resolveOptions',
						type: 'collection',
						placeholder: 'Add Option',
						default: {},
						displayOptions: {
							show: { resource: ['product'], operation: ['resolveDiscount'] },
						},
						options: [
							{
								displayName: 'Cart Total',
								name: 'cartTotal',
								type: 'string',
								default: '',
								placeholder: 'e.g. 49.90',
								description: 'Some discounts apply only from a minimum cart total',
							},
						],
					},
					{
						displayName: 'Options',
						name: 'obtainOptions',
						type: 'collection',
						placeholder: 'Add Option',
						default: {},
						displayOptions: {
							show: { resource: ['bundle'], operation: ['obtain'] },
						},
						options: [
							{
								displayName: 'Transaction Number',
								name: 'transactionNumber',
								type: 'string',
								default: '',
								description: 'Existing transaction to link the licenses to',
							},
						],
					},
					{
						displayName: 'Source Licensee Number',
						name: 'sourceLicenseeNumber',
						type: 'string',
						default: '',
						required: true,
						description:
							'Licensee whose licenses move to the one above. It must be marked for transfer and belong to the same product. NetLicensing then deletes that licensee.',
						displayOptions: {
							show: { resource: ['licensee'], operation: ['transfer'] },
						},
					},
					{
						displayName: 'Licensee Number',
						name: 'licenseeNumber',
						type: 'string',
						default: '',
						required: true,
						description: 'Licensee obtaining the bundle',
						displayOptions: {
							show: { resource: ['bundle'], operation: ['obtain'] },
						},
					},
					{
						displayName: 'Options',
						name: 'deleteOptions',
						type: 'collection',
						placeholder: 'Add Option',
						default: {},
						displayOptions: {
							show: { resource: CASCADING, operation: ['delete'] },
						},
						options: [
							{
								displayName: 'Force Cascade',
								name: 'forceCascade',
								type: 'boolean',
								default: false,
								description:
									'Whether to also delete what depends on it, for example the licenses of a licensee. This cannot be undone.',
							},
						],
					},
					{
						displayName: 'Return All',
						name: 'returnAll',
						type: 'boolean',
						default: false,
						description: 'Whether to return all results or only up to a given limit',
						displayOptions: { show: { operation: LIST_OPERATIONS } },
					},
					{
						displayName: 'Limit',
						name: 'limit',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 50,
						description: 'Max number of results to return',
						displayOptions: {
							show: { operation: LIST_OPERATIONS, returnAll: [false] },
						},
					},
					...filterProperties,
					...sortProperties(filterProperties),
					...outputProperties,
					{
						displayName: 'Options',
						name: 'validateOptions',
						type: 'collection',
						placeholder: 'Add Option',
						default: {},
						displayOptions: {
							show: { resource: ['licensee'], operation: ['validate'] },
						},
						options: [
							{
								displayName: 'Custom Properties',
								name: 'customProperties',
								type: 'fixedCollection',
								typeOptions: { multipleValues: true },
								placeholder: 'Add Property',
								default: {},
								description: 'Stored as properties of the licensee',
								options: [
									{
										displayName: 'Property',
										name: 'property',
										values: nameValueValues,
									},
								],
							},
							{
								displayName: 'Dry Run',
								name: 'dryRun',
								type: 'boolean',
								default: false,
								description:
									'Whether to check without starting trials or using sessions or quota. An unknown licensee is still created if Product allows it.',
							},
							{
								displayName: 'For Offline Use',
								name: 'forOfflineUse',
								type: 'boolean',
								default: false,
								description:
									'Whether to prepare the response for offline validation. NetLicensing signs only XML, so this output has no signature to verify.',
							},
							{
								displayName: 'Licensee Name',
								name: 'licenseeName',
								type: 'string',
								default: '',
							},
							{
								displayName: 'Licensee Secret',
								name: 'licenseeSecret',
								type: 'string',
								typeOptions: { password: true },
								default: '',
								description:
									'Deprecated by NetLicensing, which stores it as a property of the licensee',
							},
							{
								displayName: 'Product Name or ID',
								name: 'productNumber',
								type: 'options',
								typeOptions: { loadOptionsMethod: 'getProducts' },
								default: '',
								description:
									'Required only when licensee auto-create is enabled for the product. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
							},
						],
					},
					{
						displayName: 'Module Parameters',
						name: 'moduleParameters',
						type: 'fixedCollection',
						typeOptions: { multipleValues: true },
						placeholder: 'Add Parameter',
						default: {},
						description:
							'Input some licensing models need. Floating: Session ID and Action. Node-Locked: Node Secret. Pay-per-Use: Used or Reserve Quantity.',
						displayOptions: {
							show: { resource: ['licensee'], operation: ['validate'] },
						},
						options: [
							{
								displayName: 'Parameter',
								name: 'parameter',
								values: [
									{
										displayName: 'Module Number',
										name: 'moduleNumber',
										type: 'string',
										default: '',
									},
									{
										displayName: 'Parameter Name',
										name: 'name',
										type: 'options',
										options: [
											{
												name: 'Action (Floating: checkOut or checkIn)',
												value: 'action',
											},
											{
												name: 'Max Checkout Validity (Floating, Seconds)',
												value: 'maxCheckoutValidity',
											},
											{ name: 'Node Secret (Node-Locked)', value: 'nodeSecret' },
											{
												name: 'Reserve Quantity (Pay-per-Use)',
												value: 'reserveQuantity',
											},
											{ name: 'Session ID (Floating)', value: 'sessionId' },
											{
												name: 'Used Quantity (Pay-per-Use)',
												value: 'usedQuantity',
											},
										],
										default: 'sessionId',
									},
									{
										displayName: 'Value',
										name: 'value',
										type: 'string',
										default: '',
									},
								],
							},
						],
					},
				]),
			),
		)),
	};

	methods = {
		listSearch,
		loadOptions: {
			async getProducts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return loadOptionsFor.call(this, 'product');
			},
			async getProductModules(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return loadOptionsFor.call(this, 'productModule');
			},
			async getLicensees(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return loadOptionsFor.call(this, 'licensee');
			},
			async getLicenseTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return loadOptionsFor.call(this, 'licenseTemplate');
			},
			async getLicensingModels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return loadOptionsFor.call(this, 'utility', 'listLicensingModels');
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const send = await createSend(this);
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const returnData: INodeExecutionData[] = [];
		const version2 = this.getNode().typeVersion >= 2;
		const latest = this.getNode().typeVersion >= 2.2;

		for (let i = 0; i < items.length; i++) {
			try {
				const str = (name: string) =>
					(unwrap(this.getNodeParameter(name, i, '')) as string) || undefined;
				const fields = version2
					? keptFields(
							resource,
							operation,
							(this.getNodeParameter('output', i, '') as string) || '',
							this.getNodeParameter('simplify', i, false) === true,
							this.getNodeParameter('outputFields', i, []) as string[],
							this.getNode().typeVersion,
						)
					: undefined;
				const push = (entry: unknown) => {
					let json = entry as Record<string, unknown>;
					if (latest) json = moneyAsNumbers(json) as Record<string, unknown>;
					if (resource === 'notification') json = redactSecret(json);
					if (fields) json = pick(json, fields);
					returnData.push({
						json: json as IDataObject,
						pairedItem: { item: i },
					});
				};
				const entries = <T>(name: string, key: string) =>
					((this.getNodeParameter(name, i, {}) as Record<string, T[]>)[key] ?? []) as T[];

				if (LIST_OPERATIONS.includes(operation)) {
					const filter = buildFilter({
						...unwrapAll(this.getNodeParameter('filters', i, {}) as Record<string, unknown>),
						...(this.getNodeParameter('sort', i, {}) as Record<string, unknown>),
					});
					const limit = (this.getNodeParameter('returnAll', i, false) as boolean)
						? Infinity
						: (this.getNodeParameter('limit', i, 50) as number);
					(await listItems(send, resource, operation, filter, limit, version2)).forEach(push);
					continue;
				}

				let properties: Record<string, unknown> | undefined;
				if (operation === 'create' || operation === 'update') {
					const entered = unwrapAll(
						this.getNodeParameter(
							operation === 'create' ? 'additionalFields' : 'updateFields',
							i,
							{},
						) as Record<string, unknown>,
					);
					const top: Record<string, unknown> = {};
					if (operation === 'create') {
						for (const field of REQUIRED_FIELDS[resource] ?? []) {
							const value = unwrap(this.getNodeParameter(field, i, ''));
							if (value !== '') top[field] = value;
						}
						const rule = TYPE_FIELDS[resource];
						if (rule && this.getNode().typeVersion >= 2.1) {
							for (const { name } of rule.fields[top[rule.by] as string] ?? []) {
								top[name] = this.getNodeParameter(name, i);
							}
						}
					}
					properties = buildProperties(operation, resource, {
						...entered,
						...top,
					});
				}

				const options = (name: string) =>
					this.getNodeParameter(name, i, {}) as Record<string, unknown>;
				const validate = options('validateOptions');
				const custom = buildProperties('validate', resource, {
					customProperties: validate.customProperties,
				});
				if (operation === 'validate') properties = custom;
				const params: OperationParams = {
					number: str('number'),
					parentNumber: str('parentNumber'),
					licenseTemplateNumber: str('licenseTemplateNumber'),
					sourceLicenseeNumber: str('sourceLicenseeNumber'),
					licenseeNumber: str('licenseeNumber'),
					forceCascade: options('deleteOptions').forceCascade as boolean | undefined,
					properties,
					validationDetails: latest,
					productNumber: unwrap(validate.productNumber) as string | undefined,
					licenseeName: validate.licenseeName as string | undefined,
					licenseeSecret: validate.licenseeSecret as string | undefined,
					dryRun: validate.dryRun as boolean | undefined,
					forOfflineUse: validate.forOfflineUse as boolean | undefined,
					transactionNumber: options('obtainOptions').transactionNumber as string | undefined,
					promoCode: str('promoCode'),
					cartTotal: options('resolveOptions').cartTotal as string | undefined,
					reportName: str('reportName'),
					filter: Object.fromEntries(
						entries<{ name: string; value: string }>('reportFilters', 'filter')
							.filter((entry) => entry.name)
							.map((entry) => [entry.name, entry.value]),
					),
					moduleParameters: groupModuleParameters(entries('moduleParameters', 'parameter')),
				};
				const result = await executeOperation(send, resource, operation, params);
				for (const entry of Array.isArray(result) ? result : [result]) push(entry);
			} catch (error) {
				const known = error instanceof NetLicensingError ? error : undefined;
				const message = (error as Error).message;
				if (this.continueOnFail()) {
					returnData.push({
						json: {
							error: message,
							status: known?.status,
							infos: known?.infos,
						} as IDataObject,
						pairedItem: { item: i },
					});
					continue;
				}
				// A request that failed before an answer already carries its description and cause.
				if (error instanceof NodeApiError) {
					error.context = { ...error.context, itemIndex: i };
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				throw new NodeApiError(this.getNode(), { message } as JsonObject, {
					message,
					// A status of 0 is an error found before anything was sent.
					httpCode: known?.status ? String(known.status) : undefined,
					itemIndex: i,
				});
			}
		}
		return [returnData];
	}
}
