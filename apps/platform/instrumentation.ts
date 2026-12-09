// configureAccess(@ventora/access) cannot be called here: Next.js 16 Turbopack
// compiles instrumentation.ts for both edge and nodejs runtimes; Prisma-generated
// clients (CJS, local path) cannot be bundled by Turbopack regardless of
// serverExternalPackages. Workaround: configureAccess is called at module load time
// in modules/booking/src/contract.ts until the access package is extracted to a
// compiled package or split into a Prisma-free entry point.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { assertJobsEnv } = await import('@ventora/config');
      // Lotul 4.11: platform servește job-urile (/api/inngest), deci cere cheile Inngest în production
      assertJobsEnv();
    } catch (error) {
      console.error(
        '\n[platform] Pornire refuzata:',
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
    // Lotul Inngest (13.11): o scriere în outbox trezește dispecerul (evenimentul
    // platform/outbox.written); fără serviciul de evenimente, cron-ul de siguranță livrează.
    // Pe un preview Vercel fără INNGEST_ENV nu se trimite (Inngest: „Branch environment does not exist”).
    const { createJobsClient, outboxWakeEnabled, wakeDispatcherOnOutboxWrite } =
      await import('@ventora/integrations');
    if (outboxWakeEnabled()) {
      const client = createJobsClient();
      wakeDispatcherOnOutboxWrite((event) => client.send(event));
    }
  }
}
