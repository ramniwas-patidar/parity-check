import { AlertConfig, ComparisonResult, ReportOutput } from '../models/types';

export class AlertSystem {
  private config: AlertConfig;

  constructor(config: AlertConfig) {
    this.config = config;
  }

  public shouldAlert(results: ComparisonResult[]): boolean {
    if (!this.config.enabled) return false;
    // Alert if any result falls below the threshold
    return results.some(r => r.parityScore < this.config.threshold);
  }

  public async sendAlert(results: ComparisonResult[], reports: ReportOutput[]): Promise<void> {
    if (!this.shouldAlert(results)) return;

    const failingResults = results.filter(r => r.parityScore < this.config.threshold);
    const summaryMsg = `Parity Check Alert: ${failingResults.length} pages fell below the ${this.config.threshold}% threshold.`;
    
    let reportLinks = '';
    reports.forEach(r => {
      reportLinks += `\n- ${r.format.toUpperCase()} Report: ${r.url || r.path}`;
    });

    const detailedMsg = failingResults.map(r => 
      `- ${r.url}: Score ${r.parityScore.toFixed(1)}% (${r.overallStatus})`
    ).join('\n');

    const fullMessage = `${summaryMsg}\n\nKey Findings:\n${detailedMsg}\n\nReports:${reportLinks}`;

    if (this.config.slackWebhook) {
      await this.sendSlackNotification(fullMessage);
    }

    if (this.config.emailRecipients && this.config.emailRecipients.length > 0) {
      await this.sendEmailNotification(fullMessage);
    }
  }

  private async sendSlackNotification(message: string): Promise<void> {
    try {
      const response = await fetch(this.config.slackWebhook!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: message
        })
      });

      if (!response.ok) {
        throw new Error(`Slack API responded with status: ${response.status}`);
      }
      console.log('Slack alert sent successfully.');
    } catch (e) {
      console.error('Failed to send Slack alert:', (e as Error).message);
    }
  }

  private async sendEmailNotification(message: string): Promise<void> {
    // In a real implementation this would use nodemailer or a similar service.
    // For this context, standard output logging serves as the email mock.
    console.log(`[EMAIL MOCK] To: ${this.config.emailRecipients?.join(', ')}`);
    console.log(`[EMAIL MOCK] From: ${this.config.emailFrom || 'alerts@paritychecker.local'}`);
    console.log(`[EMAIL MOCK] Subject: Parity Check Alert`);
    console.log(`[EMAIL MOCK] Body:\n${message}\n`);
    console.log('Email alert simulated successfully.');
  }
}
