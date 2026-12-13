// Viewer request, default behavior: client-side routes (no file extension) get the SPA shell.
// Only the S3 behavior runs it, so /api/* errors are never rewritten into index.html.
function handler(event) {
  var request = event.request;
  var lastSegment = request.uri.split('/').pop();
  if (lastSegment.indexOf('.') === -1) {
    request.uri = '/index.html';
  }
  return request;
}
