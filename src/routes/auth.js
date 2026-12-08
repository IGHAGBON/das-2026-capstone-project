import { requireUser } from '../http/guards.js';

export function registerAuthRoutes(router, { authService }) {
  router.post('/api/auth/signup', async ({ body }) => ({
    status: 201,
    body: await authService.signup(body),
  }));

  router.post('/api/auth/login', async ({ body }) => ({
    body: await authService.login(body),
  }));

  router.get('/api/auth/me', async ({ request }) => ({
    body: { user: await authService.getCurrentUser(requireUser(request).id) },
  }));
}
