import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import axios from 'axios';
import * as crypto from 'crypto';
import config from '../../config/configurations';
import {
  buildFlowInteractivePayload,
  buildInteractiveButtonsPayload,
  buildTemplateMessagePayload,
  formatMetaAxiosError,
  type InteractiveReplyButton,
  sanitizeWhatsAppPhone,
  type SendFlowMessageOptions,
} from '../helpers/whatsapp-flow-payload.helper';
import { MetaTemplatePayload, MetaTemplateVariables } from '../interfaces/meta-template.interface';

@Injectable()
export class MetaWhatsappService {
  private readonly logger = new Logger(MetaWhatsappService.name);

  constructor(@Inject(config.KEY) private readonly configService: ConfigType<typeof config>) {}

  private getHeaders() {
    return {
      Authorization: `Bearer ${this.configService.meta.accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  private get baseUrl() {
    return `https://graph.facebook.com/v25.0/${this.configService.meta.phoneNumberId}/messages`;
  }

  private assertConfiguredAndSanitize(to: string): string {
    const { accessToken, phoneNumberId } = this.configService.meta;
    if (!accessToken || !phoneNumberId) {
      throw new Error('Missing Meta access token or phone number ID in configuration.');
    }
    const cleanTo = sanitizeWhatsAppPhone(to);
    if (!cleanTo) {
      throw new Error(`Invalid recipient phone number: "${to}"`);
    }
    return cleanTo;
  }

  public async sendMessage(to: string, text: string): Promise<void> {
    const cleanTo = this.assertConfiguredAndSanitize(to);
    try {
      await axios.post(
        this.baseUrl,
        { messaging_product: 'whatsapp', to: cleanTo, text: { body: text } },
        { headers: this.getHeaders(), timeout: 15000 },
      );
    } catch (error) {
      this.logger.error(
        `Error sending message to ${to} (${cleanTo}): ${formatMetaAxiosError(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  public async sendInteractiveMessage(
    to: string,
    text: string,
    buttons: InteractiveReplyButton[],
  ): Promise<void> {
    const cleanTo = this.assertConfiguredAndSanitize(to);
    try {
      await axios.post(this.baseUrl, buildInteractiveButtonsPayload(cleanTo, text, buttons), {
        headers: this.getHeaders(),
        timeout: 15000,
      });
    } catch (error) {
      this.logger.error(
        `Error sending interactive message to ${to} (${cleanTo}): ${formatMetaAxiosError(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  public async sendFlowMessage(
    to: string,
    text: string,
    options?: SendFlowMessageOptions,
  ): Promise<string | null> {
    const { accessToken, phoneNumberId, flowId: defaultFlowId, flowMode } = this.configService.meta;
    const flowId = options?.flowId || defaultFlowId;

    if (!accessToken || !phoneNumberId || !flowId) {
      this.logger.error('Missing Meta access token, phone number ID or flow ID in configuration.');
      return null;
    }

    const cleanTo = sanitizeWhatsAppPhone(to);
    if (!cleanTo) {
      this.logger.error(`Invalid recipient phone number for flow message: "${to}"`);
      return null;
    }

    try {
      const payload = buildFlowInteractivePayload({
        to: cleanTo,
        bodyText: text,
        flowId,
        flowToken: crypto.randomUUID(),
        flowMode,
        headerText: options?.headerText,
        footerText: options?.footerText,
        ctaText: options?.ctaText,
        flowAction: options?.flowAction,
        screen: options?.screen,
        data: options?.data,
      });
      const response = await axios.post(this.baseUrl, payload, {
        headers: this.getHeaders(),
        timeout: 15000,
      });
      return response.data?.messages?.[0]?.id || null;
    } catch (error) {
      this.logger.error(
        `Error sending flow message to ${to} (${cleanTo}): ${formatMetaAxiosError(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return null;
    }
  }

  public async sendTemplateMessage(
    to: string,
    templateName: string,
    variables: MetaTemplateVariables = {},
    languageCode?: string,
    flowToken?: string,
    buttonPayloads?: string[],
  ): Promise<void> {
    const cleanTo = this.assertConfiguredAndSanitize(to);
    const resolvedLanguageCode = languageCode || this.configService.meta.templateLanguage || 'es';
    const { components, templatePayload, requestBody } = buildTemplateMessagePayload({
      to: cleanTo,
      templateName,
      languageCode: resolvedLanguageCode,
      variables,
      flowToken,
      buttonPayloads,
    });

    try {
      await axios.post(this.baseUrl, requestBody, { headers: this.getHeaders(), timeout: 15000 });
    } catch (error) {
      if (buttonPayloads && buttonPayloads.length > 0) {
        try {
          const fallbackComponents = components.filter((c) => c.sub_type !== 'quick_reply');
          const fallbackPayload: MetaTemplatePayload = {
            ...templatePayload,
            components: fallbackComponents.length > 0 ? fallbackComponents : undefined,
          };
          await axios.post(
            this.baseUrl,
            { ...requestBody, template: fallbackPayload },
            { headers: this.getHeaders(), timeout: 15000 },
          );
          return;
        } catch {
          // If fallback fails, fall through to log & rethrow original error
        }
      }
      this.logger.error(
        `Error sending template "${templateName}" (${resolvedLanguageCode}) to ${to} (${cleanTo}): ${formatMetaAxiosError(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  public async downloadMedia(mediaId: string): Promise<Buffer | null> {
    const mediaResponse = await axios.get(`https://graph.facebook.com/v25.0/${mediaId}`, {
      headers: this.getHeaders(),
    });
    const mediaUrl = mediaResponse.data.url;
    const response = await axios.get(mediaUrl, {
      responseType: 'arraybuffer',
      headers: this.getHeaders(),
    });
    return Buffer.from(response.data, 'binary');
  }
}
