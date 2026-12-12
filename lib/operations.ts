import {
	Bundle,
	BundleService,
	Context,
	License,
	LicenseService,
	LicenseTemplate,
	LicenseTemplateService,
	Licensee,
	LicenseeService,
	Notification,
	NotificationService,
	PaymentMethod,
	PaymentMethodService,
	Product,
	ProductModule,
	ProductModuleService,
	ProductService,
	SecurityMode,
	Token,
	TokenService,
	Transaction,
	TransactionService,
	UtilityService,
	ValidationParameters,
} from 'netlicensing-client';
import type { ContextInstance } from 'netlicensing-client';

export const DEFAULT_BASE_URL = 'https://go.netlicensing.io/core/v2/rest';

export interface NetLicensingCredentials {
	baseUrl?: string;
	apiKey: string;
}

export interface NetLicensingClient {
	context: ContextInstance;
	services: Record<string, Record<string, (...args: never[]) => Promise<unknown>>>;
	factories: Record<string, (props: Record<string, unknown>) => unknown>;
}

export function createClient(credentials: NetLicensingCredentials): NetLicensingClient {
	const context = Context({
		baseUrl: credentials.baseUrl || DEFAULT_BASE_URL,
		securityMode: SecurityMode.APIKEY_IDENTIFICATION,
		apiKey: credentials.apiKey,
	});
	return {
		context,
		services: {
			bundle: BundleService as never,
			license: LicenseService as never,
			licenseTemplate: LicenseTemplateService as never,
			licensee: LicenseeService as never,
			notification: NotificationService as never,
			paymentMethod: PaymentMethodService as never,
			product: ProductService as never,
			productModule: ProductModuleService as never,
			token: TokenService as never,
			transaction: TransactionService as never,
			utility: UtilityService as never,
		},
		factories: {
			bundle: (p) => Bundle(p),
			license: (p) => License(p),
			licenseTemplate: (p) => LicenseTemplate(p),
			licensee: (p) => Licensee(p),
			notification: (p) => Notification(p),
			paymentMethod: (p) => PaymentMethod(p),
			product: (p) => Product(p),
			productModule: (p) => ProductModule(p),
			token: (p) => Token(p),
			transaction: (p) => {
				const entity = Transaction(p);
				// netlicensing-client 2.0.7 sends unset dates as empty strings; drop them.
				// The services only call serialize(); the entity is a proxy and cannot be patched.
				return {
					serialize: () =>
						Object.fromEntries(
							Object.entries(entity.serialize()).filter(
								([key, value]) => value !== '' || !/^date(created|closed)$/.test(key),
							),
						),
				};
			},
		},
	};
}

/** Every operation maps 1:1 to a method of netlicensing-client 2.0.7. */
export const OPERATIONS: Record<string, string[]> = {
	product: ['create', 'delete', 'get', 'list', 'update'],
	productModule: ['create', 'delete', 'get', 'list', 'update'],
	licenseTemplate: ['create', 'delete', 'get', 'list', 'update'],
	licensee: ['create', 'delete', 'get', 'list', 'transfer', 'update', 'validate'],
	license: ['create', 'delete', 'get', 'list', 'update'],
	bundle: ['create', 'delete', 'get', 'list', 'obtain', 'update'],
	token: ['create', 'delete', 'get', 'list'],
	transaction: ['create', 'get', 'list', 'update'],
	notification: ['create', 'delete', 'get', 'list', 'update'],
	paymentMethod: ['get', 'list', 'update'],
	utility: ['listCountries', 'listLicenseTypes', 'listLicensingModels'],
};

export interface OperationParams {
	number?: string;
	/** Parent entity number: product, product module or licensee, per resource. */
	parentNumber?: string;
	licenseTemplateNumber?: string;
	transactionNumber?: string;
	sourceLicenseeNumber?: string;
	licenseeNumber?: string;
	forceCascade?: boolean;
	filter?: Record<string, string | boolean | number> | string;
	properties?: Record<string, unknown>;
	// validate
	productNumber?: string;
	licenseeName?: string;
	licenseeSecret?: string;
	dryRun?: boolean;
	moduleParameters?: Record<string, Record<string, string>>;
}

function plain(value: unknown): unknown {
	if (value === null || value === undefined) return value;
	if (value instanceof Date) return value.toISOString();
	if (Array.isArray(value)) return value.map(plain);
	if (typeof value !== 'object') return value;
	const obj = value as Record<string, unknown>;
	// Page instance from list calls
	if (typeof obj.getContent === 'function' && typeof obj.getPagination === 'function') {
		return {
			items: plain((obj.getContent as () => unknown)()),
			pagination: plain((obj.getPagination as () => unknown)()),
		};
	}
	// ValidationResults instance
	if (typeof obj.getValidators === 'function') {
		const ttl = typeof obj.getTtl === 'function' ? (obj.getTtl as () => unknown)() : undefined;
		return { validations: plain((obj.getValidators as () => unknown)()), ttl: plain(ttl) };
	}
	// Axios response from delete / transfer
	if ('status' in obj && 'data' in obj && 'headers' in obj) {
		return { success: true, status: obj.status, data: plain(obj.data) };
	}
	const out: Record<string, unknown> = {};
	if (typeof obj.serialize === 'function') {
		try {
			Object.assign(out, (obj.serialize as () => Record<string, unknown>)());
		} catch {
			// fall through to own properties
		}
	}
	for (const [key, val] of Object.entries(obj)) {
		if (typeof val !== 'function') out[key] = plain(val);
	}
	return out;
}

export function normalizeResult(value: unknown): unknown {
	return plain(value);
}

export interface MappedError {
	message: string;
	status?: number;
	infos?: unknown;
}

export function mapError(error: unknown): MappedError {
	const err = error as {
		message?: string;
		response?: { status?: number; data?: { infos?: { info?: unknown } } };
	};
	const infos = err?.response?.data?.infos?.info;
	let message = err?.message || 'NetLicensing request failed';
	if (Array.isArray(infos) && infos.length > 0) {
		const first = infos[0] as { value?: string };
		if (first?.value) message = first.value;
	} else if (infos && typeof infos === 'object') {
		const value = (infos as { value?: string }).value;
		if (value) message = value;
	}
	return { message, status: err?.response?.status, infos };
}

function requireParam(value: string | undefined, name: string): string {
	if (!value) throw new Error(`Parameter "${name}" is required for this operation`);
	return value;
}

export async function executeOperation(
	client: NetLicensingClient,
	resource: string,
	operation: string,
	params: OperationParams,
): Promise<unknown> {
	if (!OPERATIONS[resource]) throw new Error(`Unknown resource "${resource}"`);
	if (!OPERATIONS[resource].includes(operation)) {
		throw new Error(`Operation "${operation}" is not supported for resource "${resource}"`);
	}
	const service = client.services[resource];
	if (!service) throw new Error(`Unknown resource "${resource}"`);
	const ctx = client.context;
	const call = service[operation] as (...args: unknown[]) => Promise<unknown>;
	const entity = () => {
		const factory = client.factories[resource];
		if (!factory) throw new Error(`Resource "${resource}" has no entity factory`);
		return factory({ ...(params.properties ?? {}) });
	};
	const filter = params.filter && Object.keys(params.filter as object).length > 0 ? params.filter : undefined;

	let result: unknown;
	switch (operation) {
		case 'get':
			result = await call(ctx, requireParam(params.number, 'number'));
			break;
		case 'list':
		case 'listCountries':
			result = await call(ctx, filter);
			break;
		case 'listLicenseTypes':
		case 'listLicensingModels':
			result = await call(ctx);
			break;
		case 'delete':
			result = await call(ctx, requireParam(params.number, 'number'), params.forceCascade ?? false);
			break;
		case 'create':
			if (resource === 'licensee') {
				result = await call(ctx, requireParam(params.parentNumber, 'productNumber'), entity());
			} else if (resource === 'productModule' || resource === 'licenseTemplate') {
				result = await call(ctx, params.parentNumber || null, entity());
			} else if (resource === 'license') {
				result = await call(
					ctx,
					params.parentNumber || null,
					params.licenseTemplateNumber || null,
					params.transactionNumber || null,
					entity(),
				);
			} else {
				result = await call(ctx, entity());
			}
			break;
		case 'update':
			if (resource === 'license') {
				result = await call(
					ctx,
					requireParam(params.number, 'number'),
					params.transactionNumber || null,
					entity(),
				);
			} else {
				result = await call(ctx, requireParam(params.number, 'number'), entity());
			}
			break;
		case 'validate': {
			const vp = ValidationParameters();
			if (params.productNumber) vp.setProductNumber(params.productNumber);
			if (params.licenseeName) vp.setLicenseeName(params.licenseeName);
			if (params.licenseeSecret) vp.setLicenseeSecret(params.licenseeSecret);
			if (params.dryRun) vp.setDryRun(true);
			for (const [moduleNumber, moduleParams] of Object.entries(params.moduleParameters ?? {})) {
				vp.setProductModuleValidationParameters(moduleNumber, moduleParams);
			}
			result = await call(ctx, requireParam(params.number, 'licenseeNumber'), vp);
			break;
		}
		case 'transfer':
			result = await call(
				ctx,
				requireParam(params.number, 'licenseeNumber'),
				requireParam(params.sourceLicenseeNumber, 'sourceLicenseeNumber'),
			);
			break;
		case 'obtain':
			result = await call(
				ctx,
				requireParam(params.number, 'bundleNumber'),
				requireParam(params.licenseeNumber, 'licenseeNumber'),
			);
			break;
		default:
			throw new Error(`Operation "${operation}" is not implemented`);
	}
	return normalizeResult(result);
}

type NameValue = { name: string; value: string };

/** Turns the values of an n8n field collection into entity properties. */
export function buildProperties(
	operation: string,
	resource: string,
	fields: Record<string, unknown>,
): Record<string, unknown> {
	const { customProperties, ...typed } = fields;
	const custom = (customProperties as { property?: NameValue[] } | undefined)?.property ?? [];
	const out: Record<string, unknown> = {};
	// The API requires "active" when these entities are created.
	const needsActive = [
		'product',
		'productModule',
		'licenseTemplate',
		'licensee',
		'license',
		'transaction',
		'bundle',
	];
	if (operation === 'create' && needsActive.includes(resource)) out.active = true;
	for (const { name, value } of custom) {
		if (name) out[name] = value;
	}
	Object.assign(out, typed);
	if (typeof out.licenseTemplateNumbers === 'string') {
		out.licenseTemplateNumbers = out.licenseTemplateNumbers
			.split(',')
			.map((n) => n.trim())
			.filter(Boolean);
	}
	return out;
}

export function groupModuleParameters(
	entries: Array<NameValue & { moduleNumber: string }>,
): Record<string, Record<string, string>> {
	const out: Record<string, Record<string, string>> = {};
	for (const { moduleNumber, name, value } of entries) {
		if (!moduleNumber || !name) continue;
		(out[moduleNumber] ??= {})[name] = value;
	}
	return out;
}

const PAGE_SIZE = 100;

/** Reads list pages until the server has no more or the limit is reached. */
export async function listItems(
	client: NetLicensingClient,
	resource: string,
	operation: string,
	filter: Record<string, string>,
	limit = Infinity,
): Promise<unknown[]> {
	const all: unknown[] = [];
	for (let page = 0; all.length < limit; page++) {
		const result = (await executeOperation(client, resource, operation, {
			filter: { ...filter, page, items: PAGE_SIZE },
		})) as { items?: unknown[]; pagination?: { totalPages?: number | string } } | unknown[];
		if (Array.isArray(result)) return result.slice(0, limit);
		const items = result.items ?? [];
		all.push(...items);
		if (items.length === 0 || page + 1 >= Number(result.pagination?.totalPages ?? 1)) break;
	}
	return all.slice(0, limit);
}
