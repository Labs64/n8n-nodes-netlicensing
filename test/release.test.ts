import { describe, expect, it } from 'vitest';
import workflow from '../.github/workflows/n8n-netlicensing-release.yml?raw';

describe('release workflow', () => {
	it('checks that master did not move before publishing', () => {
		const check = workflow.indexOf('git merge-base --is-ancestor origin/master HEAD');
		expect(check).toBeGreaterThan(-1);
		expect(check).toBeLessThan(workflow.indexOf('npm publish'));
	});

	it('pushes the branch and the tag together or not at all', () => {
		expect(workflow).toContain('git push --atomic origin HEAD "$NEW_VERSION"');
	});

	it('publishes a prerelease under the next tag', () => {
		expect(workflow).toContain('--tag next');
	});
});
