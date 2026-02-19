import { Injectable } from '@nestjs/common';
import type { ModelPrice } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class ModelsService {
  constructor(private readonly prisma: PrismaService) {}

  /** List all available AI models from the database. */
  async findAll(): Promise<ModelPrice[]> {
    return this.prisma.modelPrice.findMany({
      orderBy: { id: 'asc' },
    });
  }

  /** Check if a model ID exists. */
  async exists(id: string): Promise<boolean> {
    const count = await this.prisma.modelPrice.count({ where: { id } });
    return count > 0;
  }
}
