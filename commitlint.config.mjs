/** Conventional Commits: `type(scope): description`, description under 40 characters */
const config = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'subject-max-length': [2, 'always', 39],
    // Warn (not block) on unknown scopes so the history stays greppable by area
    'scope-enum': [
      1,
      'always',
      ['frontend', 'backend', 'infra', 'ci', 'deps', 'repo', 'docs', 'e2e']
    ]
  },
  // Dependabot writes its own subjects/bodies (long titles, release-note links): not ours to lint
  ignores: [(message) => message.includes('Signed-off-by: dependabot[bot]')]
};

export default config;
