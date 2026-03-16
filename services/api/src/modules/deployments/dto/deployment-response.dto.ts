import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Deployment } from '@prisma/client';
import type { DeploymentResponse, Platform, DeploymentStatus } from '@startclaw/shared';

export class DeploymentResponseDto implements DeploymentResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  botName!: string;

  @ApiProperty({ enum: ['TELEGRAM', 'DISCORD', 'WHATSAPP', 'SLACK'] })
  platform!: Platform;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: ['PENDING_PAYMENT', 'DEPLOYING', 'RUNNING', 'STOPPED', 'FAILED'] })
  status!: DeploymentStatus;

  @ApiPropertyOptional()
  webhookUrl!: string | null;

  @ApiPropertyOptional()
  lastRestartedAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional()
  systemPrompt!: string | null;

  @ApiPropertyOptional()
  soulMd!: string | null;

  @ApiPropertyOptional()
  userMd!: string | null;

  @ApiPropertyOptional()
  platformTokenHint!: string | null;

  @ApiPropertyOptional()
  slackAppTokenHint!: string | null;

  @ApiPropertyOptional()
  ownerChatId!: string | null;

  static fromEntity(deployment: Deployment): DeploymentResponseDto {
    const dto = new DeploymentResponseDto();
    dto.id = deployment.id;
    dto.botName = deployment.botName;
    dto.platform = deployment.platform;
    dto.model = deployment.model;
    dto.status = deployment.status;
    dto.webhookUrl = deployment.webhookUrl;
    dto.lastRestartedAt = deployment.lastRestartedAt?.toISOString() ?? null;
    dto.createdAt = deployment.createdAt.toISOString();
    dto.updatedAt = deployment.updatedAt.toISOString();
    dto.systemPrompt = deployment.systemPrompt;
    dto.soulMd = deployment.soulMd;
    dto.userMd = deployment.userMd;
    dto.platformTokenHint = deployment.platformToken ? '••••••••' : null;
    dto.slackAppTokenHint = deployment.slackAppToken ? '••••••••' : null;
    dto.ownerChatId = deployment.ownerChatId;
    return dto;
  }
}
