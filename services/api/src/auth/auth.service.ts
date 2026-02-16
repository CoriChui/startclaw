import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import type { User } from '@prisma/client';
import type { JwtPayload } from '@startclaw/shared';
import { ErrorCodes } from '@startclaw/shared';
import type { AppConfig } from '../config/configuration.js';
import { UsersService } from '../users/users.service.js';

interface AuthResult {
  token: string;
  user: {
    id: string;
    email: string;
    name: string | null;
    avatarUrl: string | null;
    plan: User['plan'];
  };
}

@Injectable()
export class AuthService {
  private readonly googleClient: OAuth2Client;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    this.googleClient = new OAuth2Client(
      this.configService.get('google.clientId', { infer: true }),
    );
  }

  /** Verify a Google ID token, find or create the user, and return a JWT. */
  async validateGoogleToken(idToken: string): Promise<AuthResult> {
    const ticket = await this.googleClient.verifyIdToken({
      idToken,
      audience: this.configService.get('google.clientId', { infer: true }),
    }).catch(() => {
      throw new UnauthorizedException(ErrorCodes.AUTH.GOOGLE_AUTH_FAILED);
    });

    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email) {
      throw new UnauthorizedException(ErrorCodes.AUTH.GOOGLE_AUTH_FAILED);
    }

    let user = await this.usersService.findByGoogleId(payload.sub);

    if (!user) {
      user = await this.usersService.create({
        email: payload.email,
        name: payload.name ?? null,
        avatarUrl: payload.picture ?? null,
        googleId: payload.sub,
      });
    }

    const jwtPayload: JwtPayload = { sub: user.id, email: user.email };
    const token = await this.jwtService.signAsync(jwtPayload);

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        plan: user.plan,
      },
    };
  }

  /** Validate a JWT payload by looking up the user. */
  async validateJwtUser(payload: JwtPayload): Promise<User | null> {
    return this.usersService.findById(payload.sub);
  }
}
