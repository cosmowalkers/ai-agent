import { SignJWT } from "jose";

export interface IssueAccessTokenParams {
  userId: string;
  sessionId: string;
  application: "web" | "admin";
  roles: string[];
}

export async function issueAccessToken(
  params: IssueAccessTokenParams,
  accessSecret: string,
) {
  const secret = new TextEncoder().encode(accessSecret);

  return new SignJWT({
    sid: params.sessionId,
    app: params.application,
    roles: params.roles,
  })
    .setProtectedHeader({
      alg: "HS256",
      typ: "JWT",
      kid: "access-hs256-v1",
    })
    .setSubject(params.userId)
    .setIssuer("keepzml-api")
    .setAudience(params.application)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(secret);
}
