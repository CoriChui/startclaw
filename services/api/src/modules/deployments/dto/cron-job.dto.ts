import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CronJob, CronJobSchedule } from '@startclaw/shared';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CronJobScheduleDto {
  @ApiProperty({ enum: ['cron', 'every'] })
  @IsString()
  @IsIn(['cron', 'every'])
  kind!: 'cron' | 'every';

  @ApiPropertyOptional({ example: '0 9 * * *' })
  @ValidateIf((o: CronJobScheduleDto) => o.kind === 'cron')
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  expr?: string;

  @ApiPropertyOptional({ example: 3600000 })
  @ValidateIf((o: CronJobScheduleDto) => o.kind === 'every')
  @IsInt()
  @Min(60_000)
  @Max(86_400_000)
  everyMs?: number;

  @ApiPropertyOptional({ example: 'UTC' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  tz?: string;
}

export class CronJobDto {
  @ApiProperty()
  @IsUUID()
  jobId!: string;

  @ApiProperty({ example: 'Daily Summary' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ type: CronJobScheduleDto })
  @ValidateNested()
  @Type(() => CronJobScheduleDto)
  schedule!: CronJobScheduleDto;

  @ApiProperty({ example: 'Send a daily summary of recent news' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  message!: string;
}

export class UpdateCronJobsDto {
  @ApiProperty({ type: [CronJobDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CronJobDto)
  jobs!: CronJobDto[];
}

export class CronJobScheduleResponseDto implements CronJobSchedule {
  @ApiProperty({ enum: ['cron', 'every'] })
  kind!: 'cron' | 'every';

  @ApiPropertyOptional()
  expr?: string;

  @ApiPropertyOptional()
  everyMs?: number;

  @ApiPropertyOptional()
  tz?: string;
}

export class CronJobResponseDto implements CronJob {
  @ApiProperty()
  jobId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ type: CronJobScheduleResponseDto })
  schedule!: CronJobScheduleResponseDto;

  @ApiProperty()
  message!: string;

  static fromInternal(job: CronJobDto): CronJobResponseDto {
    const dto = new CronJobResponseDto();
    dto.jobId = job.jobId;
    dto.name = job.name;
    dto.enabled = job.enabled;
    dto.schedule = {
      kind: job.schedule.kind,
      ...(job.schedule.expr ? { expr: job.schedule.expr } : {}),
      ...(job.schedule.everyMs ? { everyMs: job.schedule.everyMs } : {}),
      ...(job.schedule.tz ? { tz: job.schedule.tz } : {}),
    };
    dto.message = job.message;
    return dto;
  }
}
