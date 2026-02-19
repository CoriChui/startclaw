import { Injectable } from '@nestjs/common';
import type { PromptTemplate } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class TemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Return all prompt templates ordered by sortOrder. */
  async findAll(): Promise<PromptTemplate[]> {
    return this.prisma.promptTemplate.findMany({
      orderBy: { sortOrder: 'asc' },
    });
  }
}
