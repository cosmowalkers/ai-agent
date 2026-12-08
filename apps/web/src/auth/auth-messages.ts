const authErrorMessages: Record<string, string> = {
  "AUTH.INVALID_CREDENTIALS": "邮箱或密码不正确，请检查后重试。",
  "AUTH.METHOD_DISABLED": "当前登录方式暂不可用，请联系管理员。",
  "AUTH.FORBIDDEN_APP": "该账号暂无 Web 端访问权限。",
  "AUTH.USER_SUSPENDED": "账号已暂停使用，请联系管理员。",
  "COMMON.INVALID_REQUEST": "登录信息格式不正确，请检查后重试。",
  "AUTH.UNAUTHORIZED": "登录状态已失效，请重新登录。",
  "AUTH.REFRESH_MISSING": "登录状态已失效，请重新登录。",
  "AUTH.REFRESH_EXPIRED": "登录状态已失效，请重新登录。",
  "AUTH.SESSION_REVOKED": "登录状态已失效，请重新登录。",
  "AUTH.REFRESH_REUSED": "登录状态已失效，请重新登录。",
};

const loginErrorMessages = new Set([
  ...Object.values(authErrorMessages),
  "登录失败，请稍后重试。",
]);

export function getAuthErrorMessage(
  code: string | undefined,
  fallback = "登录失败，请稍后重试。",
) {
  return (code && authErrorMessages[code]) || fallback;
}

export function getLoginErrorMessage(
  error: unknown,
  fallback = "登录失败，请稍后重试。",
) {
  const message = error instanceof Error ? error.message.trim() : "";
  return loginErrorMessages.has(message) ? message : fallback;
}
