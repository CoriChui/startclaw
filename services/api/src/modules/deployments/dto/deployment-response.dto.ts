import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Deployment } from '@prisma/client';

export class DeploymentResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  botName!: string;

  @ApiProperty({ enum: ['TELEGRAM', 'DISCORD'] })
  platform!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: ['DEPLOYING', 'RUNNING', 'STOPPED', 'FAILED'] })
  status!: string;

  @ApiPropertyOptional()
  webhookUrl!: string | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiPropertyOptional()
  systemPrompt!: string | null;

  static fromEntity(deployment: Deployment): DeploymentResponseDto {
    const dto = new DeploymentResponseDto();
    dto.id = deployment.id;
    dto.botName = deployment.botName;
    dto.platform = deployment.platform;
    dto.model = deployment.model;
    dto.status = deployment.status;
    dto.webhookUrl = deployment.webhookUrl;
    dto.createdAt = deployment.createdAt;
    dto.updatedAt = deployment.updatedAt;
    dto.systemPrompt = deployment.systemPrompt;
    return dto;
  }
}
