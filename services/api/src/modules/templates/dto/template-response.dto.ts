import { ApiProperty } from '@nestjs/swagger';
import type { PromptTemplate } from '@prisma/client';
import type { PromptTemplateResponse } from '@startclaw/shared';

export class TemplateResponseDto implements PromptTemplateResponse {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  content!: string;

  @ApiProperty()
  category!: string;

  @ApiProperty()
  sortOrder!: number;

  static fromEntity(template: PromptTemplate): TemplateResponseDto {
    const dto = new TemplateResponseDto();
    dto.id = template.id;
    dto.name = template.name;
    dto.description = template.description;
    dto.content = template.content;
    dto.category = template.category;
    dto.sortOrder = template.sortOrder;
    return dto;
  }
}
