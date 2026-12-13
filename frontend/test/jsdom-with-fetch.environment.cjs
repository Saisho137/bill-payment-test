const { TestEnvironment } = require('jest-environment-jsdom');

/**
 * jsdom has no fetch, and its AbortController is not the one Node's Request expects.
 * Exposes Node's own implementations so RTK Query runs exactly as in the browser.
 */
class JsdomWithFetchEnvironment extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    Object.assign(this.global, {
      fetch,
      Request,
      Response,
      Headers,
      AbortController,
      AbortSignal,
      TextEncoder,
      TextDecoder,
      ReadableStream,
      structuredClone
    });
  }
}

module.exports = JsdomWithFetchEnvironment;
