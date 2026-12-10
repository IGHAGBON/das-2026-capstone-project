import { registerAuthRoutes } from '../routes/auth.js';
import { registerApiRoutes as registerBuildRoutes } from './apiRoutes.js';
import { openApiDocument } from './openapi.js';

export function registerApiRoutes(router, services) {
  registerAuthRoutes(router, { authService: services.authService });
  registerBuildRoutes(router, services);
  router.get('/openapi.json', () => ({ body: openApiDocument }));
  return router;
}
