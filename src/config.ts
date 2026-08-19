function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  return Number.isNaN(n) ? fallback : n;
}

export const config = {
  headless: process.env.HEADLESS !== "false",
  minDelayMs: intEnv("MIN_DELAY_MS", 2000),
  maxDelayMs: intEnv("MAX_DELAY_MS", 6000),
  contextRecycleAfter: intEnv("CONTEXT_RECYCLE_AFTER", 25),
};
