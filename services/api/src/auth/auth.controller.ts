import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { User } from '@prisma/client';
import { ApiResponseDto } from '../common/dto/api-response.dto.js';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { AuthResponseDto, AuthUserDto } from './dto/auth-response.dto.js';
import { GoogleAuthDto } from './dto/google-auth.dto.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('google')
  @ApiOperation({ summary: 'Authenticate with Google ID token' })
  @ApiResponse({ status: 201, type: AuthResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async googleAuth(
    @Body() dto: GoogleAuthDto,
  ): Promise<ApiResponseDto<AuthResponseDto>> {
    const result = await this.authService.validateGoogleToken(dto.idToken);
    return ApiResponseDto.ok(result);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current authenticated user' })
  @ApiResponse({ status: 200, type: AuthUserDto })
  @ApiResponse({ status: 401 })
  me(@CurrentUser() user: User): ApiResponseDto<AuthUserDto> {
    return ApiResponseDto.ok({
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      plan: user.plan,
    });
  }
}
