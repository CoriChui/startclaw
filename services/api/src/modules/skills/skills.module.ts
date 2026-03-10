import { Module } from '@nestjs/common';
import { SkillsController } from './skills.controller.js';
import { SkillsCatalogService } from './skills-catalog.service.js';

@Module({
  controllers: [SkillsController],
  providers: [SkillsCatalogService],
})
export class SkillsModule {}
