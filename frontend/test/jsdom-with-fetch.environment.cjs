const { TestEnvironment } = require('jest-environment-jsdom');

/**
 * jsdom has no fetch, and its AbortController is not the one Node's Request expects.
 * Exposes Node's own implementations (and WebCrypto) so the app runs exactly as in a browser.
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
      structuredClone,
      // Node's WebCrypto (jsdom has no crypto.subtle): needed to encrypt card data
      crypto
    });
  }
}

module.exports = JsdomWithFetchEnvironment;
