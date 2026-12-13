/** Error that maps directly to an HTTP response: { error: { code, message, details } }. */
export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, details) { return new HttpError(400, 'BAD_REQUEST', message, details); }

  static notFound(message = 'Not found') { return new HttpError(404, 'NOT_FOUND', message); }

  static unprocessable(code, message, details) { return new HttpError(422, code, message, details); }
}
