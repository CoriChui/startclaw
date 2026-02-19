import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../common/dto/api-response.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { AuthResponseDto, AuthUserDto } from './dto/auth-response.dto.js';
import { GoogleAuthDto } from './dto/google-auth.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  @Post('register')
  @ApiOperation({ summary: 'Register with email and password' })
  @ApiResponse({ status: 201, type: AuthResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 409 })
  async register(@Body() dto: RegisterDto): Promise<ApiResponseDto<AuthResponseDto>> {
    const result = await this.authService.register(dto.email, dto.password, dto.name);
    return ApiResponseDto.ok(result);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiResponse({ status: 200, type: AuthResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async login(@Body() dto: LoginDto): Promise<ApiResponseDto<AuthResponseDto>> {
    const result = await this.authService.loginWithEmail(dto.email, dto.password);
    return ApiResponseDto.ok(result);
  }

  @Post('google')
  @ApiOperation({ summary: 'Authenticate with Google ID token' })
  @ApiResponse({ status: 201, type: AuthResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async googleAuth(@Body() dto: GoogleAuthDto): Promise<ApiResponseDto<AuthResponseDto>> {
    const result = await this.authService.validateGoogleToken(dto.idToken);
    return ApiResponseDto.ok(result);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user' })
  @ApiResponse({ status: 200, type: AuthUserDto })
  @ApiResponse({ status: 401 })
  async me(@CurrentUser() user: User): Promise<ApiResponseDto<AuthUserDto>> {
    const subscriptions = await this.prisma.subscription.findMany({
      where: { userId: user.id },
    });

    const activeSubscriptions = subscriptions.filter(
      (s) => !['canceled', 'unpaid'].includes(s.status),
    );

    return ApiResponseDto.ok({
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      activeSubscriptionCount: activeSubscriptions.length,
      subscriptions: subscriptions.map((s) => ({
        id: s.id,
        deploymentId: s.deploymentId,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
        currentPeriodEnd: s.currentPeriodEnd.toISOString(),
        cancelAt: s.cancelAt?.toISOString() ?? null,
        status: s.status,
      })),
    });
  }
}
