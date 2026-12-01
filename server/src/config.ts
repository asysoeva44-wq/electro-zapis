export interface Config {
  port: number;
  databaseUrl: string | null;
  botToken: string | null;
  publicUrl: string | null;
  dataDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT) || 3000,
    databaseUrl: env.DATABASE_URL || null,
    botToken: env.BOT_TOKEN || null,
    publicUrl: env.PUBLIC_URL || null,
    dataDir: env.DATA_DIR || '.data',
  };
}

export const config: Config = loadConfig();
