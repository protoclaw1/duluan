import fetch from 'node-fetch';

interface SlackBlock {
  type: string;
  text?: { type: string; text: string };
  fields?: Array<{ type: string; text: string }>;
  elements?: Array<{ type: string; text?: string; url?: string; style?: string }>;
}

export class SlackNotifier {
  private webhookUrl: string;

  constructor(webhookUrl: string) {
    this.webhookUrl = webhookUrl;
  }

  async send(ruleName: string, message: string, triggeredAt: Date): Promise<boolean> {
    if (!this.webhookUrl || this.webhookUrl.includes('your-webhook-url')) {
      console.log('[SlackNotifier] No webhook configured, skipping:', message);
      return false;
    }

    try {
      const timeStr = triggeredAt.toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
      });

      const blocks: SlackBlock[] = [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: '🔔 Duluan Alert',
          },
        },
        {
          type: 'section',
          fields: [
            { type: 'mrkdwn', text: `*Aturan:* ${ruleName}` },
            { type: 'mrkdwn', text: `*Waktu:* ${timeStr} WIB` },
          ],
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: message,
          },
        },
        {
          type: 'divider',
        },
      ];

      const payload = {
        blocks,
        text: `Duluan Alert: ${ruleName}`, // fallback for notifications
      };

      const resp = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!resp.ok) {
        console.error(`[SlackNotifier] HTTP ${resp.status}: ${await resp.text()}`);
        return false;
      }

      console.log(`[SlackNotifier] Sent: ${ruleName}`);
      return true;
    } catch (err) {
      console.error('[SlackNotifier] send error:', err);
      return false;
    }
  }
}
