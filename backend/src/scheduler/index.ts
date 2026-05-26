import { PrismaClient } from '@prisma/client';
import { DataSourcePlugin } from '../plugins/types';
import { evaluateRules } from '../engine/alertEngine';
import { SlackNotifier } from '../notify/slack';

export class Scheduler {
  private prisma: PrismaClient;
  private notifier: SlackNotifier;
  private timers: NodeJS.Timeout[] = [];
  private plugins: DataSourcePlugin[] = [];

  constructor(prisma: PrismaClient, notifier: SlackNotifier) {
    this.prisma = prisma;
    this.notifier = notifier;
  }

  register(plugin: DataSourcePlugin): void {
    this.plugins.push(plugin);
  }

  start(): void {
    console.log(`[Scheduler] Starting ${this.plugins.length} plugins...`);

    for (const plugin of this.plugins) {
      console.log(
        `[Scheduler] ${plugin.name}: polling every ${plugin.pollIntervalMs / 1000}s`,
      );

      // Immediate first poll
      this.poll(plugin);

      const timer = setInterval(() => {
        this.poll(plugin);
      }, plugin.pollIntervalMs);

      this.timers.push(timer);
    }

    console.log('[Scheduler] All plugins started');
  }

  stop(): void {
    console.log('[Scheduler] Stopping...');
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers = [];
    console.log('[Scheduler] All plugins stopped');
  }

  private async poll(plugin: DataSourcePlugin): Promise<void> {
    const startTime = Date.now();
    try {
      console.log(`[Scheduler] ${plugin.name}: polling...`);
      const dataPoints = await plugin.fetch();
      console.log(
        `[Scheduler] ${plugin.name}: got ${dataPoints.length} data points`,
      );

      if (dataPoints.length === 0) return;

      // Evaluate against rules
      const triggers = await evaluateRules(this.prisma, dataPoints);

      if (triggers.length === 0) {
        console.log(`[Scheduler] ${plugin.name}: no alerts triggered`);
        return;
      }

      console.log(
        `[Scheduler] ${plugin.name}: ${triggers.length} alerts triggered`,
      );

      // Log and notify for each trigger
      for (const trigger of triggers) {
        // Persist alert log
        await this.prisma.alertLog.create({
          data: {
            ruleId: trigger.ruleId,
            message: trigger.message,
            dataSnapshot: JSON.stringify(trigger.dataSnapshot),
            delivered: false,
          },
        });

        // Send notification
        const delivered = await this.notifier.send(
          trigger.ruleName,
          trigger.message,
          trigger.dataSnapshot.timestamp,
        );

        if (delivered) {
          // Update the last log for this rule as delivered
          const lastLog = await this.prisma.alertLog.findFirst({
            where: { ruleId: trigger.ruleId },
            orderBy: { triggeredAt: 'desc' },
          });
          if (lastLog) {
            await this.prisma.alertLog.update({
              where: { id: lastLog.id },
              data: { delivered: true },
            });
          }
        }
      }
    } catch (err) {
      console.error(`[Scheduler] ${plugin.name}: poll error:`, err);
    } finally {
      const elapsed = Date.now() - startTime;
      if (elapsed > 5000) {
        console.warn(
          `[Scheduler] ${plugin.name}: slow poll (${elapsed}ms)`,
        );
      }
    }
  }
}
