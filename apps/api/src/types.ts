export type ApiDatabase = {
  prepare(query: string): {
    first<T>(): Promise<T | null>;
  };
};

export type ApiBindings = {
  APP_ENV: "development" | "test" | "production";
  ai_agent_local_auth: ApiDatabase;
};
