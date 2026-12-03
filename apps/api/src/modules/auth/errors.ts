import { BizCode } from "@repo/contracts";

export class AuthError extends Error {
  constructor(
    readonly code: BizCode,
    message: string,
    readonly status: 401 | 403 | 404 | 409 | 429 = 401,
  ) {
    super(message);
  }
}

export const authMethodDisabledError = () =>
  new AuthError(
    BizCode.AUTH_METHOD_DISABLED,
    "Authentication method disabled",
    403,
  );

export const invalidCredentialsError = () =>
  new AuthError(BizCode.AUTH_INVALID_CREDENTIALS, "Invalid credentials");

export const authRateLimitedError = () =>
  new AuthError(BizCode.AUTH_RATE_LIMITED, "Too many login attempts", 429);

export const adminRoleRequiredError = () =>
  new AuthError(BizCode.AUTH_FORBIDDEN_APP, "Admin role required", 403);

export const webRoleRequiredError = () =>
  new AuthError(BizCode.AUTH_FORBIDDEN_APP, "Web role required", 403);

export const accessTokenInvalidError = () =>
  new AuthError(BizCode.AUTH_UNAUTHORIZED, "Access token is invalid");

export const refreshTokenInvalidError = () =>
  new AuthError(BizCode.AUTH_REFRESH_EXPIRED, "Invalid refresh token");

export const refreshTokenReplayedError = () =>
  new AuthError(BizCode.AUTH_REFRESH_REUSED, "Refresh token replay detected");

export const sessionRevokedError = () =>
  new AuthError(BizCode.AUTH_SESSION_REVOKED, "Session has been revoked");

export const roleManagementForbiddenError = () =>
  new AuthError(BizCode.AUTH_FORBIDDEN, "Admin owner role required", 403);

export const roleNotFoundError = () =>
  new AuthError(BizCode.COMMON_NOT_FOUND, "Role not found", 404);

export const protectedRoleError = () =>
  new AuthError(
    BizCode.BIZ_RULE_VIOLATION,
    "Protected role cannot be changed",
    409,
  );

export const roleConflictError = () =>
  new AuthError(BizCode.BIZ_CONFLICT, "Role code already exists", 409);
