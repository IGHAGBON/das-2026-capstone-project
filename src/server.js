import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { PORT } from './config.js';

export const MAINTENANCE_INTERVAL_MS = 60 * 1000;

export function startServer(port = PORT) {
  const server = createAppServer();
  const maintenanceTimer = setInterval(() => {
    server.runMaintenance().catch((error) => {
      console.error('Scheduled maintenance failed:', error);
    });
  }, MAINTENANCE_INTERVAL_MS);
  maintenanceTimer.unref();
  server.once('close', () => clearInterval(maintenanceTimer));
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
