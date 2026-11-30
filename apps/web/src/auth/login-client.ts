import { loginByPassword } from "@/auth/auth-api";

export type WebLoginInput = {
  email: string;
  password: string;
};

export async function loginByApi(input: WebLoginInput) {
  return loginByPassword(input.email, input.password);
}
