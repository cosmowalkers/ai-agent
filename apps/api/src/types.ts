export type ApiDatabase = {
  prepare(query: string): {
    first<T>(): Promise<T | null>;
  };
};

export type ApiBindings = {
  APP_ENV: "development" | "test" | "production";
  DB: D1Database;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  ACCESS_TOKEN_TTL_SEC: string;
  REFRESH_TOKEN_TTL_SEC: string;
  AVATAR_BUCKET: R2Bucket;
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  CUSTOM_MODEL_ALLOWED_HOSTS?: string;
  WEB_ORIGIN?: string;
  WEB_ADDITIONAL_ORIGINS?: string;
  ADMIN_ORIGIN?: string;
};
