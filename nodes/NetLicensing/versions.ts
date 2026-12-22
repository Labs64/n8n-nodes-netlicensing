/**
 * What versions 2 and 2.1 of the node change. Saved nodes keep their version, so
 * the parameters and output of a released version must not change.
 */
import type { INodeProperties, INodePropertyOptions } from 'n8n-workflow';
import { active, number, TYPE_FIELDS } from './fields';

/** Names of the list searches behind the resource locators, per list loader. */
export const SEARCH_METHODS: Record<string, string> = {
	getProducts: 'searchProducts',
	getProductModules: 'searchProductModules',
	getLicensees: 'searchLicensees',
	getLicenseTemplates: 'searchLicenseTemplates',
	getLicensingModels: 'searchLicensingModels',
};

/** A resource locator holds its value in an object; everything else is returned as it is. */
export const unwrap = (value: unknown): unknown =>
	value !== null && typeof value === 'object' && '__rl' in value
		? (value as { value?: unknown }).value
		: value;

export const unwrapAll = (values: Record<string, unknown>): Record<string, unknown> =>
	Object.fromEntries(Object.entries(values).map(([name, value]) => [name, unwrap(value)]));

const SORT = ['sortorder', 'sortdirection'];

function toLocator(property: INodeProperties): INodeProperties {
	const rest: INodeProperties = { ...property };
	delete rest.typeOptions;
	delete rest.options;
	delete rest.description;
	const loader = property.typeOptions!.loadOptionsMethod!;
	const label = property.displayName.replace(/ Name or ID$/, '');
	const byName = loader === 'getLicensingModels';
	return {
		...rest,
		displayName: label,
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: {
					searchListMethod: SEARCH_METHODS[loader],
					searchable: true,
				},
			},
			{
				displayName: byName ? 'By Name' : 'By Number',
				name: 'id',
				type: 'string',
				placeholder: byName ? 'e.g. Subscription' : 'e.g. P4F7L2',
			},
		],
	};
}

/** The version 2 form of a property; the same object when nothing changes. */
function upgrade(property: INodeProperties): INodeProperties {
	if (property.typeOptions?.loadOptionsMethod) return toLocator(property);
	if (property.type !== 'collection' || property.name === 'sort') return property;
	const before = property.options as INodeProperties[];
	const after = before.filter((option) => !SORT.includes(option.name)).map(upgrade);
	const same = after.length === before.length && after.every((option, i) => option === before[i]);
	return same ? property : { ...property, options: after };
}

/** Every version that has the version 2 form. */
const SINCE_2 = [2, 2.1, 2.2];

/** Every version with the pickers and required fields that 2.1 introduced. */
const SINCE_2_1 = [2.1, 2.2];

/** The versions released before 2.2, which keep their parameters. */
const BEFORE_2_2 = [1, 2, 2.1];

const onVersion = (property: INodeProperties, versions: number[]): INodeProperties => ({
	...property,
	displayOptions: {
		...property.displayOptions,
		show: { ...property.displayOptions?.show, '@version': versions },
	},
});

/** Splits each property that differs between the versions into one per version. */
export const byVersion = (properties: INodeProperties[]): INodeProperties[] =>
	properties.flatMap((property) => {
		const next = upgrade(property);
		return next === property ? [property] : [onVersion(property, [1]), onVersion(next, SINCE_2)];
	});

/**
 * From version 2.1, the fields a type requires are shown on create when that type is chosen,
 * instead of being listed under Additional Fields.
 */
export const byType = (properties: INodeProperties[]): INodeProperties[] =>
	properties.flatMap((property) => {
		const resource = property.displayOptions?.show?.resource?.[0] as string;
		const rule = TYPE_FIELDS[resource];
		if (!rule || property.name !== 'additionalFields') return [property];
		const show = { '@version': SINCE_2_1, resource: [resource], operation: ['create'] };
		const direct = Object.entries(rule.fields).flatMap(([type, fields]) =>
			fields.map(
				(field): INodeProperties => ({
					...field,
					required: true,
					displayOptions: { show: { ...show, [rule.by]: [type] } },
				}),
			),
		);
		const moved = direct.map((field) => field.name);
		const rest = (property.options as INodeProperties[]).filter((o) => !moved.includes(o.name));
		return [
			...direct,
			onVersion(property, [1, 2]),
			onVersion({ ...property, options: rest }, SINCE_2_1),
		];
	});

/** The fields that name an existing item, with the list each can be picked from. */
const TARGETS: Array<[field: string, resource: string, search: string, example: string]> = [
	['number', 'product', 'searchProducts', 'P4F7L2'],
	['number', 'productModule', 'searchProductModules', 'M001'],
	['number', 'licenseTemplate', 'searchLicenseTemplates', 'E001'],
	['number', 'licensee', 'searchLicensees', 'I001'],
	['number', 'license', 'searchLicenses', 'L001'],
	['sourceLicenseeNumber', 'licensee', 'searchLicensees', 'I001'],
	['licenseeNumber', 'bundle', 'searchLicensees', 'I001'],
];

/**
 * From version 2.1, the item an operation acts on can be picked from a list. It takes a number by
 * default: that is what an earlier step or the user's own system usually provides.
 */
export const byTarget = (properties: INodeProperties[]): INodeProperties[] =>
	properties.flatMap((property) => {
		const resource = property.displayOptions?.show?.resource?.[0];
		const target = TARGETS.find(([field, r]) => field === property.name && r === resource);
		if (!target || property.type !== 'string') return [property];
		const [, , search, example] = target;
		const picker: INodeProperties = {
			...property,
			type: 'resourceLocator',
			default: { mode: 'id', value: '' },
			modes: [
				{
					displayName: 'From List',
					name: 'list',
					type: 'list',
					typeOptions: { searchListMethod: search, searchable: true },
				},
				{ displayName: 'By Number', name: 'id', type: 'string', placeholder: `e.g. ${example}` },
			],
		};
		return [onVersion(property, [1, 2]), onVersion(picker, SINCE_2_1)];
	});

type Change = (property: INodeProperties) => INodeProperties | INodeProperties[] | undefined;

const byName = (a: INodeProperties, b: INodeProperties) =>
	a.displayName.localeCompare(b.displayName);

const choices = (property: INodeProperties, values: string[]): INodeProperties => ({
	...property,
	options: (property.options as INodePropertyOptions[]).filter((o) =>
		values.includes(o.value as string),
	),
});

/** Transaction fields as the OpenAPI description has them: the rest NetLicensing sets itself. */
const documented = (property: INodeProperties): INodeProperties => {
	if (property.name === 'status') return choices(property, ['CANCELLED', 'CLOSED', 'PENDING']);
	if (property.name === 'source') return choices(property, ['SHOP']);
	return property;
};
const UNDOCUMENTED = ['dateClosed', 'dateCreated', 'paymentMethod'];

/** Required until 2.2, though the API does not require them. */
const OPTIONAL_SINCE_2_2: Record<string, string> = {
	product: 'version',
	bundle: 'licenseTemplateNumbers',
};

/** Fields the API has for every entity, which these forms lacked. */
const ADDED_IN_2_2: Record<string, Record<string, INodeProperties[]>> = {
	token: { additionalFields: [active, number] },
	notification: {
		updateFields: [{ ...number, description: 'A new number for this notification' }],
	},
};

/**
 * What version 2.2 changes, per property. Apply it last: it narrows the versions
 * the earlier steps chose.
 */
export function bySpec(properties: INodeProperties[]): INodeProperties[] {
	const moved: Record<string, INodeProperties> = {};
	const change: Change = (property) => {
		const resource = property.displayOptions?.show?.resource?.[0] as string;
		if (resource === 'transaction') {
			if (property.type !== 'collection') {
				const next = documented(property);
				return next === property ? property : next;
			}
			const fields = property.options as INodeProperties[];
			return {
				...property,
				options: fields.filter((f) => !UNDOCUMENTED.includes(f.name)).map(documented),
			};
		}
		const added = ADDED_IN_2_2[resource]?.[property.name];
		if (added) {
			const fields = property.options as INodeProperties[];
			return { ...property, options: [...fields, ...added].sort(byName) };
		}
		if (!(resource in OPTIONAL_SINCE_2_2)) return property;
		if (property.name === OPTIONAL_SINCE_2_2[resource] && property.required) {
			const optional = { ...property };
			delete optional.required;
			delete optional.displayOptions;
			moved[resource] = optional;
			return undefined;
		}
		if (property.name !== 'additionalFields') return property;
		const fields = property.options as INodeProperties[];
		return { ...property, options: [...fields, moved[resource]].sort(byName) };
	};
	return properties.flatMap((property) => {
		const versions = property.displayOptions?.show?.['@version'] as number[] | undefined;
		if (versions && !versions.includes(2.2)) return [property];
		const next = change(property);
		if (next === property) return [property];
		const before = onVersion(
			property,
			BEFORE_2_2.filter((version) => versions?.includes(version) ?? true),
		);
		if (next === undefined) return [before];
		return [before, onVersion(next as INodeProperties, [2.2])];
	});
}

/** The sort collection of version 2, for each resource whose filters had one. */
export const sortProperties = (filters: INodeProperties[]): INodeProperties[] =>
	filters.flatMap((property) => {
		const options = (property.options as INodeProperties[]).filter((o) => SORT.includes(o.name));
		if (options.length === 0) return [];
		return [
			onVersion(
				{
					...property,
					displayName: 'Sort',
					name: 'sort',
					placeholder: 'Add Sort Option',
					options,
				},
				SINCE_2,
			),
		];
	});

/** The fields "Simplify" keeps: at most ten, the number first. */
const SIMPLE_FIELDS: Record<string, string[]> = {
	product: [
		'number',
		'name',
		'version',
		'active',
		'description',
		'licenseeAutoCreate',
		'licensingInfo',
		'vatMode',
		'discount',
		'inUse',
	],
	licenseTemplate: [
		'number',
		'name',
		'active',
		'licenseType',
		'price',
		'currency',
		'productModuleNumber',
		'timeVolume',
		'timeVolumePeriod',
		'automatic',
	],
	discount: [
		'number',
		'name',
		'promoCode',
		'discountType',
		'discountAmount',
		'discountCurrency',
		'minCartTotal',
		'price',
		'currency',
		'productModuleNumber',
	],
	licensee: [
		'number',
		'name',
		'active',
		'productNumber',
		'aliases',
		'markedForTransfer',
		'warningLevelSummary',
		'inUse',
	],
	license: [
		'number',
		'name',
		'active',
		'licenseeNumber',
		'licenseTemplateNumber',
		'startDate',
		'timeVolume',
		'timeVolumePeriod',
		'price',
		'currency',
	],
	transaction: [
		'number',
		'status',
		'source',
		'active',
		'dateCreated',
		'dateClosed',
		'grandTotal',
		'currency',
		'paymentMethod',
		'licenseeNumber',
	],
	token: [
		'number',
		'tokenType',
		'active',
		'expirationTime',
		'licenseeNumber',
		'productNumber',
		'shopURL',
		'apiKeyRole',
		'vendorNumber',
	],
};

/** Further fields the API returns, offered by "Selected Fields" next to the ones above. */
const MORE_FIELDS: Record<string, string[]> = {
	product: ['downloadLink', 'logo'],
	licenseTemplate: [
		'gracePeriod',
		'hidden',
		'hideLicenses',
		'inUse',
		'maxSessions',
		'productModuleName',
		'quantity',
		'discountAmount',
		'discountCurrency',
		'discountType',
		'endDate',
		'minCartTotal',
		'promoCode',
		'startDate',
	],
	discount: ['active', 'endDate', 'licenseType', 'startDate'],
	licensee: [],
	license: [
		'gracePeriod',
		'hidden',
		'maxSessions',
		'parentFeature',
		'productModuleNumber',
		'quantity',
		'usedQuantity',
	],
	transaction: [
		'discount',
		'inUse',
		'isReverseCharge',
		'isSubjectToVat',
		'subTotal',
		'totalExcludingVat',
		'vatAmount',
		'vatMode',
		'vatPercent',
	],
	token: [
		'bundleNumber',
		'cancelURL',
		'licenseTemplateNumber',
		'predefinedShoppingItem',
		'successURL',
	],
};

const ENTITY_OPERATIONS = ['get', 'list', 'create', 'update', 'activate', 'deactivate'];

/** Where an operation returns entities with more than ten fields, and of which kind. */
const RETURNS: Array<[kind: string, resource: string, operations: string[], versions?: number[]]> =
	[
		...Object.keys(SIMPLE_FIELDS)
			.filter((kind) => kind !== 'discount')
			.map((kind): [string, string, string[]] => [kind, kind, ENTITY_OPERATIONS]),
		// Version 2 keeps the template fields it was released with.
		['licenseTemplate', 'product', ['resolveDiscount'], [2]],
		['discount', 'product', ['resolveDiscount'], SINCE_2_1],
		['license', 'bundle', ['obtain']],
	];

const label = (field: string) =>
	(field.charAt(0).toUpperCase() + field.slice(1).replace(/([a-z])([A-Z])/g, '$1 $2')).replace(
		'Url',
		'URL',
	);

const fieldOptions = (kind: string): INodePropertyOptions[] =>
	[...SIMPLE_FIELDS[kind], ...MORE_FIELDS[kind]]
		.filter((field) => field !== 'number')
		.map((value) => ({ name: label(value), value }))
		.sort((a, b) => a.name.localeCompare(b.name));

/** "Simplify" for the node on the canvas, "Output" when an AI agent uses it. */
export const outputProperties: INodeProperties[] = RETURNS.flatMap(
	([kind, resource, operations, versions = SINCE_2]): INodeProperties[] => {
		const show = {
			'@version': versions,
			resource: [resource],
			operation: operations,
		};
		return [
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description:
					'Whether to return a simplified version of the response instead of the raw data',
				hint: 'Simplified results leave out Custom Properties. Turn this off to get them.',
				displayOptions: { show: { ...show, '@tool': [false] } },
			},
			{
				displayName: 'Output',
				name: 'output',
				type: 'options',
				options: [
					{ name: 'Raw', value: 'raw' },
					{ name: 'Selected Fields', value: 'selected' },
					{ name: 'Simplified', value: 'simplified' },
				],
				default: 'simplified',
				hint: 'Custom Properties are returned only with Raw',
				displayOptions: { show: { ...show, '@tool': [true] } },
			},
			{
				displayName: 'Fields',
				name: 'outputFields',
				type: 'multiOptions',
				options: fieldOptions(kind),
				default: [],
				description: 'Fields to return. The number is always included.',
				displayOptions: {
					show: { ...show, '@tool': [true], output: ['selected'] },
				},
			},
		];
	},
);

/** The fields to keep for this call, or undefined to keep them all. */
export function keptFields(
	resource: string,
	operation: string,
	output: string,
	simplify: boolean,
	selected: string[],
	version = 2.1,
): string[] | undefined {
	const kind = RETURNS.find(
		([, r, ops, versions = SINCE_2]) =>
			r === resource && ops.includes(operation) && versions.includes(version),
	)?.[0];
	if (!kind || output === 'raw') return undefined;
	if (output === 'selected') return ['number', ...selected];
	return output === 'simplified' || simplify ? SIMPLE_FIELDS[kind] : undefined;
}

export const pick = (entity: Record<string, unknown>, fields: string[]): Record<string, unknown> =>
	Object.fromEntries(fields.filter((f) => f in entity).map((f) => [f, entity[f]]));
