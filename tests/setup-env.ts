import { loadDotEnv } from '../src/lib/env.ts';

loadDotEnv();

// Monitoring must be off in the test suite unless a test explicitly enables
// it: .env may carry a real MONITORING_DSN, and an enabled collector would
// try to send test events to the collector
delete process.env.MONITORING_DSN;
