// Viewer request, /api/* while compute_enabled = false: answers before any origin is involved.
// Same problem+json shape as the API so the SPA shows the message instead of a generic error.
function handler(event) {
  return {
    statusCode: 503,
    statusDescription: 'Service Unavailable',
    headers: {
      'content-type': { value: 'application/problem+json' },
      'cache-control': { value: 'no-store' },
      'retry-after': { value: '3600' }
    },
    body: JSON.stringify({
      type: 'about:blank',
      title: 'Service Unavailable',
      status: 503,
      code: 'DEMO_OFFLINE',
      detail: 'La demo está apagada en este momento.'
    })
  };
}
