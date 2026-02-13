import { Injectable } from '@nestjs/common';
import { User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Find a user by their unique ID. */
  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Find a user by their Google account ID. */
  async findByGoogleId(googleId: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { googleId } });
  }

  /** Create a new user from Google OAuth data. */
  async create(data: {
    email: string;
    name: string | null;
    avatarUrl: string | null;
    googleId: string;
  }): Promise<User> {
    return this.prisma.user.create({ data });
  }
}
