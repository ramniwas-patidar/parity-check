import { ParityCheckerConfig } from '../models/types';

export function validateConfig(config: ParityCheckerConfig): void {
  const errors: string[] = [];

  if (!config.domains || !config.domains.primary || !config.domains.secondary) {
    errors.push('Primary and secondary domains must be specified.');
  }

  if (!config.urlSource) {
    errors.push('URL source must be specified.');
  } else {
    if (config.urlSource.type === 'sitemap' && !config.urlSource.sitemapUrl) {
      errors.push('Sitemap URL must be provided when type is sitemap.');
    }
    if (config.urlSource.type === 'list' && (!config.urlSource.urlList || config.urlSource.urlList.length === 0)) {
      errors.push('URL list must be provided and not empty when type is list.');
    }
  }

  if (config.aiOptions && !config.aiOptions.skipAI && !config.aiOptions.useCLI && !config.aiOptions.apiKey) {
    errors.push('Claude API key must be provided when CLI mode is disabled and AI is not skipped.');
  }

  if (config.aiOptions && config.aiOptions.batchSize <= 0) {
    errors.push('AI batch size must be greater than 0.');
  }

  if (config.comparisonOptions) {
    const pt = config.comparisonOptions.parityThreshold;
    if (pt < 0 || pt > 100) {
      errors.push('Parity threshold must be between 0 and 100.');
    }
  }

  if (config.aiOptions) {
    const at = config.aiOptions.analysisThreshold;
    if (at < 0 || at > 100) {
      errors.push('Analysis threshold must be between 0 and 100.');
    }
  }

  if (!['csv', 'google-sheets', 'excel', 'both'].includes(config.reportOptions?.format)) {
    errors.push('Report format must be one of: csv, google-sheets, excel, both.');
  }

  if (errors.length > 0) {
    throw new Error('Configuration validation failed:\n- ' + errors.join('\n- '));
  }
}
