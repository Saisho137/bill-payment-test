import { Controller, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse
} from '@nestjs/swagger';
import type { Request, Response } from 'express';

import { APP_CONFIG, type AppConfig } from '../../../config/app-config';
import { SessionTokenService } from '../../../shared/infrastructure/security/session-token.service';
import { ApiProblemResponse } from '../http/api-problem.response';
import { readCookie } from '../http/cookies';
import { SessionIssuance } from '../http/rate-limit';

import { SessionResponse } from './dto/session.response';

@ApiTags('sessions')
@Controller({ path: 'sessions', version: '1' })
export class SessionsController {
  constructor(
    private readonly sessions: SessionTokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  @Post()
  @SessionIssuance()
  @ApiOperation({
    summary: 'Start (or keep) an anonymous session',
    description:
      'Sets an HttpOnly, SameSite=Strict cookie that identifies the browser for rate limiting. ' +
      'Idempotent: a valid session is kept as is.'
  })
  @ApiCreatedResponse({ type: SessionResponse, description: 'New session, cookie set' })
  @ApiOkResponse({ type: SessionResponse, description: 'The current session is still valid' })
  @ApiTooManyRequestsResponse({ type: ApiProblemResponse })
  create(@Req() request: Request, @Res({ passthrough: true }) response: Response): SessionResponse {
    const { cookieName, secureCookie } = this.config.session;
    const current = this.sessions.verify(readCookie(request.headers.cookie, cookieName));
    if (current) {
      response.status(200);
      return { expiresAt: current.expiresAt.toISOString() };
    }
    const { token, session } = this.sessions.issue();
    response.cookie(cookieName, token, {
      httpOnly: true,
      secure: secureCookie,
      sameSite: 'strict',
      path: '/',
      expires: session.expiresAt
    });
    response.status(201);
    return { expiresAt: session.expiresAt.toISOString() };
  }
}
