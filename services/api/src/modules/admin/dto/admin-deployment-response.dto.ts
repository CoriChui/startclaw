import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Deployment, User } from '@prisma/client';
import type { AdminDeploymentResponse } from '@startclaw/shared';

export class AdminDeploymentResponseDto implements AdminDeploymentResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  botName!: string;

  @ApiProperty({ enum: ['TELEGRAM', 'DISCORD', 'WHATSAPP', 'SLACK'] })
  platform!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: ['DEPLOYING', 'RUNNING', 'STOPPED', 'FAILED', 'PENDING_PAYMENT'] })
  status!: string;

  @ApiProperty({ type: [String] })
  skills!: string[];

  @ApiPropertyOptional()
  webhookUrl!: string | null;

  @ApiPropertyOptional()
  lastSkillsChangedAt!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiPropertyOptional()
  systemPrompt!: string | null;

  @ApiProperty()
  userId!: string;

  @ApiProperty()
  ownerEmail!: string;

  @ApiPropertyOptional()
  ownerName!: string | null;

  @ApiPropertyOptional()
  containerId!: string | null;

  @ApiPropertyOptional()
  platformTokenHint!: string | null;

  @ApiPropertyOptional()
  slackAppTokenHint!: string | null;

  @ApiPropertyOptional()
  ownerChatId!: string | null;

  static fromEntity(deployment: Deployment & { user: User }): AdminDeploymentResponseDto {
    const dto = new AdminDeploymentResponseDto();
    dto.id = deployment.id;
    dto.botName = deployment.botName;
    dto.platform = deployment.platform;
    dto.model = deployment.model;
    dto.status = deployment.status;
    dto.skills = deployment.skills;
    dto.webhookUrl = deployment.webhookUrl;
    dto.lastSkillsChangedAt = deployment.lastSkillsChangedAt?.toISOString() ?? null;
    dto.createdAt = deployment.createdAt.toISOString();
    dto.updatedAt = deployment.updatedAt.toISOString();
    dto.systemPrompt = deployment.systemPrompt;
    dto.userId = deployment.userId;
    dto.ownerEmail = deployment.user.email;
    dto.ownerName = deployment.user.name;
    dto.containerId = deployment.containerId;
    dto.platformTokenHint = deployment.platformToken ? '••••••••' : null;
    dto.slackAppTokenHint = deployment.slackAppToken ? '••••••••' : null;
    dto.ownerChatId = deployment.ownerChatId;
    return dto;
  }
}
