import { describe, expect, it } from 'vitest';
import ci from '../.github/workflows/n8n-netlicensing-ci.yml?raw';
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

describe('CI workflow', () => {
	it('never cancels a demo run, which has to clean up what it created', () => {
		// A cancelled run stops every job of it, so only the build job may cancel.
		expect(ci).not.toMatch(/^concurrency:/m);
		const demo = ci.slice(ci.indexOf('\n  demo:'));
		expect(demo).toContain('group: netlicensing-n8n-demo');
		expect(demo).toContain('cancel-in-progress: false');
		expect(ci.slice(0, ci.indexOf('\n  demo:'))).toContain('cancel-in-progress: true');
	});
});
