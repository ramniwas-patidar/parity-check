import * as dotenv from 'dotenv';
import { ParityChecker } from './parity-checker';
import { ParityCheckerConfig, PageType } from './models/types';
import * as path from 'path';

// Load environment variables
dotenv.config();

async function main() {
  console.log('Website Parity Checker CLI');
  console.log('--------------------------');

  // Basic argument parsing (can be replaced with Commander/Yargs later)
  const args = process.argv.slice(2);
  const primaryDomain = args.find(a => a.startsWith('--primary='))?.split('=')[1] || process.env.PRIMARY_DOMAIN || 'www.plixkids.com';
  const secondaryDomain = args.find(a => a.startsWith('--secondary='))?.split('=')[1] || process.env.SECONDARY_DOMAIN || 'store.plixkids.com';
  
  const sitemapUrl = args.find(a => a.startsWith('--sitemap='))?.split('=')[1];
  const urlListArg = args.find(a => a.startsWith('--urls='))?.split('=')[1];
  const reportFormat = (args.find(a => a.startsWith('--format='))?.split('=')[1] || 'csv') as 'csv' | 'google-sheets' | 'excel' | 'both';
  const verbose = args.includes('--verbose') || process.env.VERBOSE === 'true';
  const deepDashboard = args.includes('--deep') || process.env.DEEP_DASHBOARD === 'true';
  const pagesArg = args.find(a => a.startsWith('--pages='))?.split('=')[1];
  const pageTypes = pagesArg
    ? pagesArg.split(',').map(p => p.trim()) as PageType[]
    : ['home', 'pdp', 'plp'] as PageType[];

  // If deep mode is on and no URLs/sitemap provided, default to homepage
  // But if sitemap is explicitly provided, prefer sitemap mode
  const effectiveUrlList = sitemapUrl ? undefined : (urlListArg || process.env.URL_LIST || (deepDashboard ? '/' : undefined));
  const isListMode = !!(effectiveUrlList);
  
  let urlList: string[] | undefined;
  if (isListMode) {
    const rawList = (effectiveUrlList || '').split(',').map(u => u.trim());
    urlList = rawList.map(u => {
      if (u.startsWith('/') || !u.includes('://')) {
        const path = u.startsWith('/') ? u : `/${u}`;
        return `https://${primaryDomain}${path}`;
      }
      return u;
    });
  }

  const extension = (reportFormat === 'excel' || (reportFormat === 'both' && deepDashboard)) ? 'xlsx' : 'csv';
  
  const config: ParityCheckerConfig = {
    domains: { primary: primaryDomain, secondary: secondaryDomain },
    urlSource: {
      type: isListMode ? 'list' : 'sitemap',
      sitemapUrl: isListMode ? undefined : (sitemapUrl || process.env.SITEMAP_URL || `https://${primaryDomain}/sitemap.xml`),
      urlList: urlList,
    },
    crawlOptions: {
      timeout: parseInt(process.env.CRAWL_TIMEOUT || '30000', 10),
      concurrency: parseInt(process.env.CRAWL_CONCURRENCY || '5', 10),
    },
    comparisonOptions: {
      enableVisualComparison: process.env.ENABLE_VISUAL_COMPARISON === 'true',
      parityThreshold: parseInt(process.env.PARITY_THRESHOLD || '80', 10),
      fieldWeights: {
        title: 15, h1: 15, price: 20, description: 15, images: 10, metaTitle: 12.5, metaDescription: 12.5
      }
    },
    aiOptions: {
      useCLI: process.env.AI_USE_CLI === 'true',
      cliCommand: process.env.AI_CLI_COMMAND || 'claude -p',
      apiKey: process.env.CLAUDE_API_KEY,
      model: process.env.CLAUDE_MODEL || 'claude-3-sonnet-20240229',
      maxTokens: 1024,
      temperature: 0.3,
      batchSize: parseInt(process.env.AI_BATCH_SIZE || '10', 10),
      analysisThreshold: parseInt(process.env.AI_ANALYSIS_THRESHOLD || '80', 10),
      skipAI: args.includes('--skip-ai') || process.env.SKIP_AI === 'true',
    },
    reportOptions: {
      format: reportFormat,
      outputPath: path.join(process.cwd(), 'reports', `parity-report-${Date.now()}.${extension}`),
      googleSheetId: process.env.GOOGLE_SHEETS_ID,
      includeScreenshots: false
    },
    alertOptions: {
      enabled: process.env.ALERTS_ENABLED === 'true',
      threshold: parseInt(process.env.ALERT_THRESHOLD || '70', 10),
      slackWebhook: process.env.SLACK_WEBHOOK_URL,
      emailRecipients: process.env.ALERT_EMAILS?.split(','),
    },
    verbose: verbose,
    deepDashboard: deepDashboard,
    pageTypes: pageTypes
  };

  try {
    const checker = new ParityChecker(config);
    await checker.run();
    console.log('Analysis Process Completed.');
    process.exit(0);
  } catch (error) {
    console.error('Fatal Error running CLI:', error);
    process.exit(1);
  }
}

main();
