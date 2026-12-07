// Replaced with the release tag (e.g. 1.2.0) by the GitHub release workflow.
const STAMP = '__VERSION__';
export const VERSION = STAMP.startsWith('__') ? 'dev' : STAMP;
