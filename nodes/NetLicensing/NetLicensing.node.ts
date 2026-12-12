import {
	NodeApiError,
	NodeConnectionTypes,
	type IExecuteFunctions,
	type ILoadOptionsFunctions,
	type INodeExecutionData,
	type INodePropertyOptions,
	type INodeType,
	type IDataObject,
	type INodeProperties,
	type INodeTypeDescription,
} from 'n8n-workflow';
import {
	buildProperties,
	createClient,
	executeOperation,
	groupModuleParameters,
	listItems,
	mapError,
	OPERATIONS,
	type NetLicensingClient,
	type OperationParams,
} from '../../lib/operations';
import { entityFields, REQUIRED_FIELDS } from './fields';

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
	utility: 'Utility',
};

const OPERATION_LABELS: Record<string, string> = {
	create: 'Create',
	delete: 'Delete',
	get: 'Get',
	list: 'Get Many',
	update: 'Update',
	validate: 'Validate',
	transfer: 'Transfer Licenses',
	obtain: 'Obtain',
	listCountries: 'Get Countries',
	listLicenseTypes: 'Get License Types',
	listLicensingModels: 'Get Licensing Models',
};

const LIST_OPERATIONS = ['list', 'listCountries', 'listLicenseTypes', 'listLicensingModels'];

const singular = (resource: string) =>
	resource === 'token' ? 'token' : (RESOURCE_LABELS[resource] ?? resource).toLowerCase().replace(/ \(.*\)/, '');

function actionLabel(resource: string, operation: string): string {
	const object = singular(resource);
	if (operation === 'list') return `Get many ${object}s`;
	if (operation === 'transfer') return 'Transfer licenses';
	if (operation.startsWith('list')) {
		const label = OPERATION_LABELS[operation].toLowerCase();
		return label.charAt(0).toUpperCase() + label.slice(1);
	}
	return `${OPERATION_LABELS[operation]} ${object}`;
}

const resourceOptions: INodePropertyOptions[] = Object.keys(OPERATIONS)
	.map((resource) => ({ name: RESOURCE_LABELS[resource] ?? resource, value: resource }))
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
			}))
			.sort((a, b) => a.name.localeCompare(b.name)),
		default: defaultOperation(operations),
	}),
);

// One "Number" field per resource, so each is labelled after what it identifies.
const numberProperties: INodeProperties[] = Object.keys(OPERATIONS)
	.filter((resource) => resource !== 'utility')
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
					operation: ['get', 'update', 'delete', 'validate', 'transfer', 'obtain'],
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

async function loadOptionsFor(
	this: ILoadOptionsFunctions,
	resource: string,
	operation = 'list',
): Promise<INodePropertyOptions[]> {
	const credentials = await this.getCredentials('netLicensingApi');
	const client = createClient({
		baseUrl: credentials.baseUrl as string,
		apiKey: credentials.apiKey as string,
	});
	const items = (await listItems(client, resource, operation, {}, 1000)) as Array<
		Record<string, unknown>
	>;
	return items.map((item) => {
		const value = String(item.number ?? item.name);
		return {
			name: item.name && item.number ? `${item.name} (${item.number})` : value,
			value,
		};
	});
}

export class NetLicensing implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'NetLicensing',
		name: 'netLicensing',
		icon: { light: 'file:netlicensing.svg', dark: 'file:netlicensing.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage NetLicensing products, licensees, licenses and validation',
		defaults: { name: 'NetLicensing' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'netLicensingApi', required: true }],
		usableAsTool: true,
		properties: [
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
				displayOptions: { show: { resource: ['license'], operation: ['create'] } },
			},
			...entityFields,
			{
				displayName: 'Transaction Number',
				name: 'transactionNumber',
				type: 'string',
				default: '',
				displayOptions: { show: { resource: ['license'], operation: ['create', 'update'] } },
			},
			{
				displayName: 'Source Licensee Number',
				name: 'sourceLicenseeNumber',
				type: 'string',
				default: '',
				required: true,
				description: 'Licensee whose licenses are transferred to the licensee above',
				displayOptions: { show: { resource: ['licensee'], operation: ['transfer'] } },
			},
			{
				displayName: 'Licensee Number',
				name: 'licenseeNumber',
				type: 'string',
				default: '',
				required: true,
				description: 'Licensee obtaining the bundle',
				displayOptions: { show: { resource: ['bundle'], operation: ['obtain'] } },
			},
			{
				displayName: 'Force Cascade',
				name: 'forceCascade',
				type: 'boolean',
				default: false,
				description: 'Whether to also delete dependent entities',
				displayOptions: { show: { operation: ['delete'] } },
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
				displayOptions: { show: { operation: LIST_OPERATIONS, returnAll: [false] } },
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Filter',
				default: {},
				displayOptions: { show: { operation: ['list'] } },
				options: [{ displayName: 'Filter', name: 'filter', values: nameValueValues }],
			},
			{
				displayName: 'Product Name or ID',
				name: 'productNumber',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getProducts' },
				default: '',
				description:
					'Required only when licensee auto-create is enabled for the product. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: { show: { resource: ['licensee'], operation: ['validate'] } },
			},
			{
				displayName: 'Licensee Name',
				name: 'licenseeName',
				type: 'string',
				default: '',
				displayOptions: { show: { resource: ['licensee'], operation: ['validate'] } },
			},
			{
				displayName: 'Licensee Secret',
				name: 'licenseeSecret',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				displayOptions: { show: { resource: ['licensee'], operation: ['validate'] } },
			},
			{
				displayName: 'Dry Run',
				name: 'dryRun',
				type: 'boolean',
				default: false,
				description: 'Whether to validate without consuming quota, credits or sessions',
				displayOptions: { show: { resource: ['licensee'], operation: ['validate'] } },
			},
			{
				displayName: 'Module Parameters',
				name: 'moduleParameters',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Parameter',
				default: {},
				description: 'Per-module validation parameters, such as sessionId or usedQuantity',
				displayOptions: { show: { resource: ['licensee'], operation: ['validate'] } },
				options: [
					{
						displayName: 'Parameter',
						name: 'parameter',
						values: [
							{ displayName: 'Module Number', name: 'moduleNumber', type: 'string', default: '' },
							...nameValueValues,
						],
					},
				],
			},
		],
	};

	methods = {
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
		const credentials = await this.getCredentials('netLicensingApi');
		const client: NetLicensingClient = createClient({
			baseUrl: credentials.baseUrl as string,
			apiKey: credentials.apiKey as string,
		});
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const str = (name: string) => (this.getNodeParameter(name, i, '') as string) || undefined;
				const push = (entry: unknown) =>
					returnData.push({
						json: (entry && typeof entry === 'object' ? entry : { value: entry }) as IDataObject,
						pairedItem: { item: i },
					});
				const entries = <T>(name: string, key: string) =>
					((this.getNodeParameter(name, i, {}) as Record<string, T[]>)[key] ?? []) as T[];

				if (LIST_OPERATIONS.includes(operation)) {
					const filter = Object.fromEntries(
						entries<{ name: string; value: string }>('filters', 'filter')
							.filter((f) => f.name)
							.map((f) => [f.name, f.value]),
					);
					const limit = (this.getNodeParameter('returnAll', i, false) as boolean)
						? Infinity
						: (this.getNodeParameter('limit', i, 50) as number);
					(await listItems(client, resource, operation, filter, limit)).forEach(push);
					continue;
				}

				let properties: Record<string, unknown> | undefined;
				if (operation === 'create' || operation === 'update') {
					const fields = this.getNodeParameter(
						operation === 'create' ? 'additionalFields' : 'updateFields',
						i,
						{},
					) as Record<string, unknown>;
					const top: Record<string, unknown> = {};
					if (operation === 'create') {
						for (const field of REQUIRED_FIELDS[resource] ?? []) {
							const value = this.getNodeParameter(field, i, '');
							if (value !== '') top[field] = value;
						}
					}
					properties = buildProperties(operation, resource, { ...fields, ...top });
				}

				const params: OperationParams = {
					number: str('number'),
					parentNumber: str('parentNumber'),
					licenseTemplateNumber: str('licenseTemplateNumber'),
					transactionNumber: str('transactionNumber'),
					sourceLicenseeNumber: str('sourceLicenseeNumber'),
					licenseeNumber: str('licenseeNumber'),
					forceCascade: this.getNodeParameter('forceCascade', i, false) as boolean,
					properties,
					productNumber: str('productNumber'),
					licenseeName: str('licenseeName'),
					licenseeSecret: str('licenseeSecret'),
					dryRun: this.getNodeParameter('dryRun', i, false) as boolean,
					moduleParameters: groupModuleParameters(entries('moduleParameters', 'parameter')),
				};
				const result = await executeOperation(client, resource, operation, params);
				push(operation === 'delete' ? { deleted: true } : (result ?? {}));
			} catch (error) {
				if (this.continueOnFail()) {
					const mapped = mapError(error);
					returnData.push({
						json: { error: mapped.message, status: mapped.status, infos: mapped.infos } as IDataObject,
						pairedItem: { item: i },
					});
					continue;
				}
				const mapped = mapError(error);
				throw new NodeApiError(this.getNode(), error as never, {
					message: mapped.message,
					description: mapped.status ? `NetLicensing HTTP ${mapped.status}` : undefined,
					itemIndex: i,
				});
			}
		}
		return [returnData];
	}
}
