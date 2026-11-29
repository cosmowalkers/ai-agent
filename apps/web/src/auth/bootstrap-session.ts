import { readClientSession } from "@/auth/client-session";

export const bootstrapSession = async () => {
  return readClientSession() !== null;
};
