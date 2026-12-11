export function serverAddress(env: Record<string, string | undefined>): { port: number; hostname: string } {
  return { port: Number(env.PORT) || 3100, hostname: env.HOSTNAME || "127.0.0.1" };
}
