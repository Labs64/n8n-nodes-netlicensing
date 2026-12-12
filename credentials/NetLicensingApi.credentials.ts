import type { ICredentialTestRequest, ICredentialType, INodeProperties } from 'n8n-workflow';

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
	// Cheap authenticated read via the utility endpoint the client library
	// uses for UtilityService.listLicensingModels. HTTP Basic with the
	// literal username "apiKey" and the key as password.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/utility/licensingModels',
			auth: { username: 'apiKey', password: '={{$credentials.apiKey}}' },
		},
	};
}
