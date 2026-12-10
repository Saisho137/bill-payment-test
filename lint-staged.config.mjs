/**
 * Pre-commit: format what is staged. Each app adds its own ESLint entry (run from the app
 * folder so its flat config and tsconfig are picked up) when it is scaffolded.
 */
const config = {
  '*.{js,mjs,cjs,ts,tsx,json,md,css,yml,yaml}': 'prettier --write --ignore-unknown'
};

export default config;
