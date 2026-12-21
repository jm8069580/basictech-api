import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    seed: 'npx tsx prisma/seed.ts',
  },
  datasource: {
    // Migraciones con conexión directa si se define DIRECT_URL (Neon);
    // si no, usa DATABASE_URL.
    url: (process.env.DIRECT_URL || process.env.DATABASE_URL)!,
  },
});
