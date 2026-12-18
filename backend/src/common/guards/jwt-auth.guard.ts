import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { IS_OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import type { AuthTokenPayload } from '../types/auth-token-payload';
import { PrismaService } from '../../prisma/prisma.service';

// Applied globally (see app.module.ts APP_GUARD provider).
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // @Public() keeps its existing behavior: skip authentication entirely.
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const isOptionalAuth = this.reflector.getAllAndOverride<boolean>(
      IS_OPTIONAL_AUTH_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;
    const token = extractBearerToken(authorization);

    if (!token) {
      // A guest is allowed only when no Authorization header was supplied.
      if (isOptionalAuth && !authorization) return true;
      if (isOptionalAuth && authorization) {
        throw new UnauthorizedException('Invalid Authorization header');
      }
      throw new UnauthorizedException('Not authenticated');
    }

    try {
      const payload = this.jwtService.verify<AuthTokenPayload>(token);
      if (payload.purpose !== 'access') {
        throw new UnauthorizedException('Wrong token type');
      }

      // Never authorize from a stale role claim: read current account state.
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          emailVerified: true,
        },
      });

      if (!user || !user.emailVerified) {
        throw new UnauthorizedException('Account is unavailable');
      }

      request.user = {
        ...payload,
        email: user.email,
        name: user.name,
        role: user.role,
      };
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Session expired or invalid');
    }
  }
}

function extractBearerToken(header: string | undefined): string | undefined {
  if (!header?.startsWith('Bearer ')) return undefined;
  const token = header.slice('Bearer '.length).trim();
  return token || undefined;
}
