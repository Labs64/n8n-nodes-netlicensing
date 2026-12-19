import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class NetLicensingApi implements ICredentialType {
	name = 'netLicensingApi';
	displayName = 'NetLicensing API';
	documentationUrl = 'https://netlicensing.io/wiki/security';
	icon = {
		light: 'file:../nodes/NetLicensing/netlicensing.svg',
		dark: 'file:../nodes/NetLicensing/netlicensing.dark.svg',
	} as const;
	properties: INodeProperties[] = [
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://go.netlicensing.io/core/v2/rest',
			description:
				'NetLicensing REST API base URL. Change only for a dedicated, Enterprise or Agent endpoint.',
		},
		{
			displayName: 'Allow Unencrypted HTTP',
			name: 'allowHttp',
			type: 'boolean',
			default: false,
			description:
				'Whether to send the API key over http, for example to a NetLicensing Agent in a trusted network. Without it, the connection test and every node fail for an http Base URL.',
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'API key from the NetLicensing Management Console. Use the least-privileged role that covers your workflow: ROLE_APIKEY_LICENSEE for validation only, OPERATION or MAINTENANCE for creating licensees and licenses, ADMIN only when required. Never use your account password.',
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			// HTTP Basic with the literal user name "apiKey" and the key as password.
			auth: { username: 'apiKey', password: '={{$credentials.apiKey}}' },
		},
	};

	test: ICredentialTestRequest = {
		request: {
			// The test never sends the key over plain http unless the user allowed it.
			// It fails for such an address, as every node does: the text is no URL.
			baseURL:
				'={{ $credentials.allowHttp || !/^http:/i.test($credentials.baseUrl.trim()) ? $credentials.baseUrl.trim() : "http is not allowed: use https, or turn on Allow Unencrypted HTTP" }}',
			// Every key role may list products, so validation-only keys pass too.
			url: '/product',
			qs: { filter: 'page=0;items=1' },
		},
	};
}
