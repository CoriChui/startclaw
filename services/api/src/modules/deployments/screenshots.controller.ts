import { Controller, Get, Header, Param, StreamableFile, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { resolve, join } from 'node:path';
import { existsSync, createReadStream } from 'node:fs';
import type { AppConfig } from '../../config/configuration.js';

@ApiTags('screenshots')
@Controller('screenshots')
export class ScreenshotsController {
  private readonly screenshotsDir: string;

  constructor(configService: ConfigService<AppConfig, true>) {
    const dataDir = configService.get('zeroclaw.dataDir', { infer: true });
    this.screenshotsDir = resolve(dataDir, '..', 'screenshots');
  }

  @Get(':filename')
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  @ApiOperation({ summary: 'Serve a bot screenshot by filename' })
  @ApiResponse({ status: 200 })
  @ApiResponse({ status: 404 })
  serveScreenshot(@Param('filename') filename: string): StreamableFile {
    // Only allow safe filenames: screenshot_<hex>.png or generated_<hex>.png
    if (!/^(screenshot|generated)_[a-f0-9]+\.png$/.test(filename)) {
      throw new NotFoundException();
    }

    const filePath = join(this.screenshotsDir, filename);
    if (!existsSync(filePath)) {
      throw new NotFoundException();
    }

    const stream = createReadStream(filePath);
    return new StreamableFile(stream, { type: 'image/png' });
  }
}
