import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';

/** Session expirée : avec cet en-tête, Cloudflare Access répond 401 au lieu de rediriger vers sa page de connexion. */
export const askForPlainRefusal: HttpInterceptorFn = (req, next) =>
  next(req.clone({ setHeaders: { 'X-Requested-With': 'XMLHttpRequest' } }));

export const sessionEnded = (error: unknown): boolean => error instanceof HttpErrorResponse && error.status === 401;
