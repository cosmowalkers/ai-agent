export type AuthApplication = "web" | "admin";

export type AccessTokenClaims = {
  sub: string;
  sid: string;
  app: AuthApplication;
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
};
