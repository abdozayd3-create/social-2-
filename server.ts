import 'dotenv/config';
import app from './app';
import { connectDB } from './config/db';

const PORT = process.env.PORT ?? 5000;

async function start(): Promise<void> {
  try {
    await connectDB();
    console.log('MongoDB connected');
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
      console.log(`Health: http://localhost:${PORT}/health`);
    });
  } catch (err) {
    console.error('Failed to start server:', err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

// Entry point only: importing this module starts the server.
// (The JS version guarded this with `require.main === module`; there is no
// `require` in the TypeScript source, so the guard is not needed — nothing
// else in the codebase imports server.ts, tests import app.ts directly.)
void start();

export default app;
