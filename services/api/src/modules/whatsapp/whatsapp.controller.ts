import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { WhatsAppService } from './whatsapp.service.js';
import { ExchangeTokenDto, ExchangeTokenResponseDto } from './dto/exchange-token.dto.js';

@ApiTags('whatsapp')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsAppService: WhatsAppService) {}

  @Post('exchange-token')
  @ApiOperation({ summary: 'Exchange WhatsApp Embedded Signup code for access token' })
  @ApiResponse({ status: 201, type: ExchangeTokenResponseDto })
  @ApiResponse({ status: 400 })
  @ApiResponse({ status: 401 })
  async exchangeToken(
    @Body() dto: ExchangeTokenDto,
  ): Promise<ApiResponseDto<ExchangeTokenResponseDto>> {
    const accessToken = await this.whatsAppService.exchangeToken(dto.code);
    return ApiResponseDto.ok(new ExchangeTokenResponseDto(accessToken));
  }
}
