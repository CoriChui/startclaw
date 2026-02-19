import { ApiProperty } from '@nestjs/swagger';
import type { PromptTemplate } from '@prisma/client';

export class TemplateResponseDto {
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
