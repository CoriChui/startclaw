import { ApiProperty } from '@nestjs/swagger';
import type { CatalogSkill } from '../skills-catalog.service.js';

export class CatalogSkillResponseDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  description: string;

  @ApiProperty()
  author: string;

  @ApiProperty()
  category: string;

  @ApiProperty()
  url: string;

  constructor(name: string, description: string, author: string, category: string, url: string) {
    this.name = name;
    this.description = description;
    this.author = author;
    this.category = category;
    this.url = url;
  }

  static fromCatalog(skill: CatalogSkill): CatalogSkillResponseDto {
    return new CatalogSkillResponseDto(
      skill.name,
      skill.description,
      skill.author,
      skill.category,
      skill.url,
    );
  }
}
