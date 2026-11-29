export type AuthApplication = "web" | "admin";

export type AccessTokenClaims = {
  sub: string;
  sid: string;
  app: AuthApplication;
  roles: string[];
};

export type AuthContext = {
  userId: string;
  sessionId: string;
  application: AuthApplication;
  roles: string[];
};

export type RefreshTokenClaims = {
  sub: string;
  sid: string;
  app: AuthApplication;
  jti: string;
};

export type SessionContext = {
  userId: string;
  sessionId: string;
  app: AuthApplication;
  roles: string[];
  expiresAtMs: number;
};

export type LoginUserRecord = {
  userId: string;
  emailId: string;
  email: string;
  userStatus: "active" | "suspended" | "deleted";
  passwordHash: string;
  passwordAlgo: "argon2id" | "bcrypt";
};

export type RefreshTokenRecord = {
  tokenId: string;
  sessionId: string;
  userId: string;
  applicationCode: string;
  expiresAtMs: number;
  usedAtMs: number | null;
  revokedAtMs: number | null;
  sessionRevokedAtMs: number | null;
};
