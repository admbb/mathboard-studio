const names = ['INVALID_URL','UNSUPPORTED_PLATFORM','SHORT_URL_EXPIRED','REDIRECT_LIMIT_EXCEEDED','REDIRECT_BLOCKED','NETWORK_TIMEOUT','PLATFORM_ACCESS_DENIED','CAPTCHA_REQUIRED','LOGIN_REQUIRED','VIDEO_NOT_FOUND','METADATA_UNAVAILABLE','EMBED_NOT_SUPPORTED'];
const ERROR_CODES = Object.freeze(Object.fromEntries(names.map(x => [x, x])));
class VideoResolverError extends Error {
  constructor(code, message, opts = {}) { super(message || code); this.name = 'VideoResolverError'; this.code = code; this.httpStatus = opts.httpStatus || 400; this.retryable = !!opts.retryable; this.userAction = opts.userAction || null; this.details = opts.details || null; }
}
module.exports = { ERROR_CODES, VideoResolverError };
