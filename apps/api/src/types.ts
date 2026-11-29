export type ApiDatabase = {
  prepare(query: string): {
    first<T>(): Promise<T | null>;
  };
};

export type ApiBindings = {
  APP_ENV: "development" | "test" | "production";
  ai_agent_local_auth: D1Database;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  ACCESS_TOKEN_TTL_SEC: string;
  REFRESH_TOKEN_TTL_SEC: string;
  AVATAR_BUCKET: R2Bucket;
};
