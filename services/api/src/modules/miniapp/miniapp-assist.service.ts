import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';

export interface SidecarAssistResponse {
  title: string;
  url: string;
  screenshot: string;
  viewport: { width: number; height: number };
  error?: string;
}

@Injectable()
export class MiniAppAssistService {
  private readonly logger = new Logger(MiniAppAssistService.name);
  private readonly sidecarUrl: string;
  private readonly sidecarToken: string;

  constructor(configService: ConfigService<AppConfig, true>) {
    this.sidecarUrl = configService.get('zeroclaw.playwrightSidecarUrl', { infer: true });
    this.sidecarToken = configService.get('zeroclaw.playwrightSidecarToken', { infer: true });
  }

  /** Forward a request to the playwright sidecar. */
  private async sidecarFetch(
    endpoint: string,
    body: Record<string, unknown>,
  ): Promise<SidecarAssistResponse> {
    const url = `${this.sidecarUrl}${endpoint}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.sidecarToken ? { Authorization: `Bearer ${this.sidecarToken}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      const data = (await res.json()) as SidecarAssistResponse;
      if (data.error) {
        throw new Error(data.error);
      }
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Sidecar ${endpoint} failed: ${msg}`);
      throw new ServiceUnavailableException({
        errors: [{ code: 'MINIAPP.SIDECAR_ERROR', message: `Browser service unavailable: ${msg}` }],
      });
    }
  }

  /** Get a base64 JPEG screenshot of the current session page. */
  async getScreenshot(
    sessionId: string,
    viewportWidth?: number,
    viewportHeight?: number,
  ): Promise<SidecarAssistResponse> {
    return this.sidecarFetch('/session/assist/screenshot', {
      sessionId,
      viewportWidth,
      viewportHeight,
    });
  }

  /** Click at viewport coordinates. */
  async click(
    sessionId: string,
    x: number,
    y: number,
    viewportWidth?: number,
    viewportHeight?: number,
  ): Promise<SidecarAssistResponse> {
    return this.sidecarFetch('/session/assist/click', {
      sessionId,
      x,
      y,
      viewportWidth,
      viewportHeight,
    });
  }

  /** Set focused input value directly. */
  async setValue(
    sessionId: string,
    value: string,
    pressEnter?: boolean,
  ): Promise<SidecarAssistResponse> {
    return this.sidecarFetch('/session/assist/set-value', { sessionId, value, pressEnter });
  }

  /** Type text at current focus. */
  async type(
    sessionId: string,
    text: string,
    pressEnter?: boolean,
  ): Promise<SidecarAssistResponse> {
    return this.sidecarFetch('/session/assist/type', { sessionId, text, pressEnter });
  }

  /** Navigate to a URL within the session (creates session if needed). */
  async navigate(sessionId: string, url: string): Promise<SidecarAssistResponse> {
    // Use the regular session/navigate which returns aria content, then get a screenshot
    await this.sidecarFetch('/session/navigate', { sessionId, url } as Record<string, unknown>);
    return this.getScreenshot(sessionId);
  }
}
