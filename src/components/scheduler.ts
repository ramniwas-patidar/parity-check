import cron from 'node-cron';
import { ScheduleOptions } from '../models/types';

export class Scheduler {
  private options: ScheduleOptions;
  private taskFn: () => Promise<void>;
  private cronJob: cron.ScheduledTask | null = null;
  private isRunning: boolean = false;

  /**
   * Initialize the scheduler with the task function to execute
   */
  constructor(options: ScheduleOptions, taskFn: () => Promise<void>) {
    this.options = options;
    this.taskFn = taskFn;
  }

  /**
   * Schedule the task according to the cron expression
   */
  public schedule(): void {
    if (!this.options.enabled || !this.options.cronExpression) {
      console.log('Scheduler is disabled or no cron expression provided.');
      return;
    }

    if (!cron.validate(this.options.cronExpression)) {
      throw new Error(`Invalid cron expression: ${this.options.cronExpression}`);
    }

    const { cronExpression, timezone } = this.options;
    const cronOptions = timezone ? { timezone } : {};

    this.cronJob = cron.schedule(cronExpression, async () => {
      console.log(`[Scheduler] Executing scheduled task at ${new Date().toISOString()}`);
      
      if (this.isRunning) {
        console.warn('[Scheduler] Previous task is still running. Skipping this cycle.');
        return;
      }

      this.isRunning = true;
      try {
        await this.taskFn();
        console.log(`[Scheduler] Task completed successfully at ${new Date().toISOString()}`);
      } catch (error) {
        console.error(`[Scheduler] Task failed with error:`, (error as Error).message);
      } finally {
        this.isRunning = false;
      }
    }, cronOptions);

    console.log(`[Scheduler] Task scheduled with cron expression: "${cronExpression}"`);
  }

  /**
   * Force start the task immediately
   */
  public async runOnce(): Promise<void> {
    console.log(`[Scheduler] Forcing immediate execution at ${new Date().toISOString()}`);
    
    if (this.isRunning) {
      console.warn('[Scheduler] Task is already running.');
      return;
    }

    this.isRunning = true;
    try {
      await this.taskFn();
      console.log(`[Scheduler] Immediate execution completed successfully.`);
    } catch (error) {
      console.error(`[Scheduler] Immediate execution failed with error:`, (error as Error).message);
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Stop scheduled executions
   */
  public stop(): void {
    if (this.cronJob) {
      this.cronJob.stop();
      console.log('[Scheduler] Scheduled execution stopped.');
    }
  }
}
