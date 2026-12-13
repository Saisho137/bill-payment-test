/**
 * Railway-oriented programming: every use case returns a Result instead of throwing.
 * Single seam for the library so the rest of the code never imports it directly.
 */
export { err, errAsync, ok, okAsync, Result, ResultAsync } from 'neverthrow';
