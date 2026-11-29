import { compare } from "bcryptjs";

export async function verifyPasswordHash(params: {
  password: string;
  passwordHash: string;
  passwordAlgo: "argon2id" | "bcrypt";
}): Promise<boolean> {
  if (params.passwordAlgo !== "bcrypt") {
    return false;
  }

  return compare(params.password, params.passwordHash);
}
