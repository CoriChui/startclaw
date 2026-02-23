import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ClawHubService } from './clawhub.service.js';

@Injectable()
export class ClawHubCronService implements OnModuleInit {
  private readonly logger = new Logger(ClawHubCronService.name);

  constructor(private readonly clawHubService: ClawHubService) {}

  async onModuleInit(): Promise<void> {
    const count = await this.clawHubService.getSkillCount();
    if (count === 0) {
      this.logger.log('No skills in DB, running initial sync');
      await this.clawHubService.syncFromRegistry();
    }
  }

  /** Sync ClawHub skills from the registry daily at midnight. */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async syncSkills(): Promise<void> {
    this.logger.log('Starting daily ClawHub skills sync');
    const count = await this.clawHubService.syncFromRegistry();
    this.logger.log(`ClawHub sync complete: ${count} skills upserted`);
  }
}
