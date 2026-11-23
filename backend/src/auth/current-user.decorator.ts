import { createParamDecorator, ExecutionContext } from '@nestjs/common';

/** Lo que deja `JwtStrategy` en `request.user`. */
export interface AuthUser {
  userId: string;
}

/**
 * Entrega el `userId` del token. Solo en rutas protegidas por el guard JWT.
 *
 * @example getMe(@CurrentUser() userId: string)
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthUser }>();
    return request.user.userId;
  },
);
