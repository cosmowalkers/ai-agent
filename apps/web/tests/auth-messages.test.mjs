import assert from "node:assert/strict";
import test from "node:test";
import {
  getAuthErrorMessage,
  getLoginErrorMessage,
} from "../src/auth/auth-messages.ts";

test("maps authentication error codes to readable Chinese messages", () => {
  assert.equal(
    getAuthErrorMessage("AUTH.INVALID_CREDENTIALS"),
    "邮箱或密码不正确，请检查后重试。",
  );
  assert.equal(
    getAuthErrorMessage("AUTH.FORBIDDEN_APP"),
    "该账号暂无 Web 端访问权限。",
  );
  assert.equal(
    getAuthErrorMessage("COMMON.INVALID_REQUEST"),
    "登录信息格式不正确，请检查后重试。",
  );
  assert.equal(
    getAuthErrorMessage("AUTH.REFRESH_EXPIRED"),
    "登录状态已失效，请重新登录。",
  );
});

test("uses a safe generic message for unknown codes", () => {
  assert.equal(
    getAuthErrorMessage("SYSTEM.INTERNAL_ERROR"),
    "登录失败，请稍后重试。",
  );
  assert.equal(
    getAuthErrorMessage(undefined, "登录状态已失效，请重新登录。"),
    "登录状态已失效，请重新登录。",
  );
});

test("does not expose technical configuration errors on the login page", () => {
  const technicalError = new Error(
    '[{"code":"invalid_value","path":["NEXT_PUBLIC_APP_ENV"]},{"code":"invalid_type","path":["NEXT_PUBLIC_API_BASE_URL"]}]',
  );

  assert.equal(getLoginErrorMessage(technicalError), "登录失败，请稍后重试。");
  assert.doesNotMatch(getLoginErrorMessage(technicalError), /invalid_value|NEXT_PUBLIC_/);
});

test("keeps readable authentication errors on the login page", () => {
  assert.equal(
    getLoginErrorMessage(new Error("邮箱或密码不正确，请检查后重试。")),
    "邮箱或密码不正确，请检查后重试。",
  );
});
