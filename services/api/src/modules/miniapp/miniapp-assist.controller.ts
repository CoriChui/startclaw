import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { TelegramInitDataGuard } from './guards/telegram-init-data.guard.js';
import { MiniAppAssistService } from './miniapp-assist.service.js';
import {
  AssistClickDto,
  AssistTypeDto,
  AssistScreenshotDto,
  AssistNavigateDto,
  AssistSetValueDto,
} from './dto/assist.dto.js';

@ApiTags('miniapp')
@Controller('miniapp')
@UseGuards(TelegramInitDataGuard)
export class MiniAppAssistController {
  constructor(private readonly assistService: MiniAppAssistService) {}

  @Post(':deploymentId/assist/screenshot')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get browser screenshot for human-assist session' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 503 })
  async getScreenshot(
    @Param('deploymentId', ParseUUIDPipe) deploymentId: string,
    @Body() dto: AssistScreenshotDto,
  ) {
    const sessionId = dto.sessionId || `assist-${deploymentId}`;
    const result = await this.assistService.getScreenshot(
      sessionId,
      dto.viewportWidth,
      dto.viewportHeight,
    );
    return { data: result };
  }

  @Post(':deploymentId/assist/click')
  @HttpCode(200)
  @ApiOperation({ summary: 'Click at coordinates in human-assist session' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 503 })
  async click(
    @Param('deploymentId', ParseUUIDPipe) deploymentId: string,
    @Body() dto: AssistClickDto,
  ) {
    const sessionId = dto.sessionId || `assist-${deploymentId}`;
    const result = await this.assistService.click(
      sessionId,
      dto.x,
      dto.y,
      dto.viewportWidth,
      dto.viewportHeight,
    );
    return { data: result };
  }

  @Post(':deploymentId/assist/type')
  @HttpCode(200)
  @ApiOperation({ summary: 'Type text in human-assist session' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 503 })
  async type(
    @Param('deploymentId', ParseUUIDPipe) deploymentId: string,
    @Body() dto: AssistTypeDto,
  ) {
    const sessionId = dto.sessionId || `assist-${deploymentId}`;
    const result = await this.assistService.type(sessionId, dto.text, dto.pressEnter);
    return { data: result };
  }

  @Post(':deploymentId/assist/set-value')
  @HttpCode(200)
  @ApiOperation({ summary: 'Set focused input value in human-assist session' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 503 })
  async setValue(
    @Param('deploymentId', ParseUUIDPipe) deploymentId: string,
    @Body() dto: AssistSetValueDto,
  ) {
    const sessionId = dto.sessionId || `assist-${deploymentId}`;
    const result = await this.assistService.setValue(sessionId, dto.value, dto.pressEnter);
    return { data: result };
  }

  @Post(':deploymentId/assist/navigate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Navigate to URL in human-assist session' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 401 })
  @ApiResponse({ status: 503 })
  async navigate(
    @Param('deploymentId', ParseUUIDPipe) deploymentId: string,
    @Body() dto: AssistNavigateDto,
  ) {
    const sessionId = dto.sessionId || `assist-${deploymentId}`;
    const result = await this.assistService.navigate(sessionId, dto.url);
    return { data: result };
  }
}
