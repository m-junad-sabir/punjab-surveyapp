import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { RbacGuard } from './rbac.guard';

describe('RbacGuard effective permissions', () => {
  function setup(required: string[]) {
    const request: { headers: Record<string, string>; user?: { permissions: string[] } } = {
      headers: { authorization: 'Bearer token' },
    };
    const jwtService = { verify: jest.fn().mockReturnValue({
      sub: 'user-1',
      tv: 2,
      permissions: ['SURVEY_CONFIRM'],
    }) };
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(required) };
    const dataSource = {
      query: jest.fn()
        .mockResolvedValueOnce([{ is_active: true, token_version: 2 }])
        .mockResolvedValueOnce([
          { code: 'SURVEY_CONFIRM', effect: 'ALLOW' },
          { code: 'surveys.reject', effect: 'DENY' },
        ]),
    };
    const guard = new RbacGuard(
      jwtService as unknown as JwtService,
      reflector as unknown as Reflector,
      dataSource as unknown as DataSource,
    );
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => ({}),
      getClass: () => ({}),
    };
    return { guard, context, request };
  }

  it('applies user DENY overrides to server-side authorization', async () => {
    const { guard, context } = setup(['surveys.reject']);

    await expect(guard.canActivate(context as never)).rejects.toThrow(ForbiddenException);
  });

  it('does not satisfy a combined legacy requirement with partial canonical access', async () => {
    const { guard, context } = setup(['SURVEY_CONFIRM']);

    await expect(guard.canActivate(context as never)).rejects.toThrow(ForbiddenException);
  });

  it('attaches refreshed effective permissions to the request user', async () => {
    const { guard, context, request } = setup(['surveys.approve']);

    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.user.permissions).toEqual(['surveys.approve']);
  });

  it('accepts an access_token query parameter only on SSE stream paths', async () => {
    const stream = setup([]);
    Object.assign(stream.request, { headers: {}, path: '/notifications/stream', query: { access_token: 'token' } });
    await expect(stream.guard.canActivate(stream.context as never)).resolves.toBe(true);

    const other = setup([]);
    Object.assign(other.request, { headers: {}, path: '/notifications', query: { access_token: 'token' } });
    await expect(other.guard.canActivate(other.context as never)).rejects.toThrow();
  });
});
