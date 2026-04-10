import { ParityCheckerConfig, ComparisonResult, ReportOutput, APIComparison, InteractionResult, VisualRegressionReport, ComponentBoundingBox } from './models/types';
import { validateConfig } from './utils/config-validator';
import { URLCollector } from './components/url-collector';
import { Crawler } from './components/crawler';
import { DataExtractor } from './components/data-extractor';
import { DataComparator } from './components/data-comparator';
import { VisualComparator } from './components/visual-comparator';
import { AIAnalyzer } from './components/ai-analyzer';
import { ReportGenerator } from './components/report-generator';
import { AlertSystem } from './components/alert-system';
import { FunctionalValidator } from './components/functional-validator';
import { CSSExtractor } from './components/css-extractor';
import { PageClassifier } from './components/page-classifier';
import { NetworkInterceptor } from './components/network-interceptor';
import { VisualRegressionAnalyzer } from './components/visual-regression-analyzer';
import { SectionDetector } from './components/section-detector';

export class ParityChecker {
  private config: ParityCheckerConfig;

  constructor(config: ParityCheckerConfig) {
    validateConfig(config);
    this.config = config;
  }

  private log(message: string, isVerbose: boolean = false) {
    if (!isVerbose || this.config.verbose) {
      console.log(`[ParityChecker] ${message}`);
    }
  }

  public async run(): Promise<ReportOutput[]> {
    this.log('Starting parity check...');

    const urlCollector = new URLCollector(this.config.urlSource.excludePatterns);
    const crawler = new Crawler({
      ...this.config.crawlOptions,
      fullPageScroll: this.config.deepDashboard,
      waitUntil: this.config.deepDashboard ? 'load' : 'domcontentloaded'
    });
    const dataExtractor = new DataExtractor();
    const dataComparator = new DataComparator(this.config.comparisonOptions);
    const functionalValidator = new FunctionalValidator();
    const cssExtractor = new CSSExtractor();
    const pageClassifier = new PageClassifier();
    const networkInterceptor = new NetworkInterceptor();

    const sectionDetector = new SectionDetector();

    // Optional Components
    let visualComparator: VisualComparator | undefined;
    let visualRegressionAnalyzer: VisualRegressionAnalyzer | undefined;
    if (this.config.comparisonOptions.enableVisualComparison) {
      this.log('Visual comparison enabled.', true);
      visualComparator = new VisualComparator();
      visualRegressionAnalyzer = new VisualRegressionAnalyzer();
    }

    const aiAnalyzer = new AIAnalyzer(this.config.aiOptions);
    const reportGenerator = new ReportGenerator({
      ...this.config.reportOptions,
      domains: this.config.domains
    });
    const alertSystem = new AlertSystem(this.config.alertOptions);

    const activePageTypes = this.config.pageTypes || ['home', 'pdp', 'plp'];
    let urls: string[] = [];

    // Collected results across all page types
    const allComparisons: ComparisonResult[] = [];
    const allApiComparisons: APIComparison[] = [];
    const allInteractionResults: InteractionResult[] = [];
    const allVisualRegressionReports: VisualRegressionReport[] = [];

    try {
      // Step 1: Collect URLs
      this.log('Collecting URLs...');
      if (this.config.urlSource.type === 'sitemap') {
        this.log(`Fetching from sitemap: ${this.config.urlSource.sitemapUrl}`, true);
        urls = await urlCollector.fetchFromSitemap(this.config.urlSource.sitemapUrl!);
      } else {
        this.log(`Using provided list of ${this.config.urlSource.urlList?.length} URLs`, true);
        urls = await urlCollector.fetchFromList(this.config.urlSource.urlList!);
      }

      this.log(`Found ${urls.length} URLs to process.`);

      // Step 2: Classify and group URLs by page type
      const urlGroups = pageClassifier.groupByType(urls);

      // Ensure home page is included if requested
      if (activePageTypes.includes('home') && urlGroups.home.length === 0) {
        urlGroups.home.push(`https://${this.config.domains.primary}/`);
      }

      for (const pageType of activePageTypes) {
        const typeUrls = urlGroups[pageType] || [];
        if (typeUrls.length === 0) {
          this.log(`No URLs found for page type: ${pageType}`);
          continue;
        }

        // Limit URLs per page type for efficiency
        const maxUrlsPerType = pageType === 'home' ? 10 : 15;
        const selectedUrls = typeUrls.slice(0, maxUrlsPerType);

        this.log(`Processing ${selectedUrls.length} ${pageType.toUpperCase()} URLs...`);

        // Extract paths
        const paths = selectedUrls.map(u => {
          try { return new URL(u).pathname; }
          catch { return u; }
        });
        const uniquePaths = Array.from(new Set(paths));

        for (const p of uniquePaths) {
          try {
            this.log(`Processing ${pageType.toUpperCase()} path: ${p}`, true);

            let domain1Data: any = undefined;
            let domain2Data: any = undefined;
            let primaryApiCalls: any[] = [];
            let secondaryApiCalls: any[] = [];
            let primaryInteractions: InteractionResult[] = [];
            let secondaryInteractions: InteractionResult[] = [];
            let primaryBoundingBoxes: ComponentBoundingBox[] = [];

            const onPage = this.config.deepDashboard ? {
              primary: async (page: any) => {
                this.log(`Deep extraction for Primary: ${p}`, true);

                // Attach network interceptor
                const interceptor = networkInterceptor.attach(page, this.config.domains.primary);

                const html = await page.content();
                domain1Data = dataExtractor.extract(html, page.url(), true, pageType);
                await functionalValidator.validate(page, domain1Data.sections || []);
                this.log(`CSS extraction for Primary: ${p}`, true);
                await cssExtractor.extractStyles(page, domain1Data.sections || []);

                // Extract bounding boxes for visual regression analysis
                if (visualRegressionAnalyzer) {
                  this.log(`Extracting component bounding boxes for ${p}...`, true);
                  primaryBoundingBoxes = await sectionDetector.extractBoundingBoxes(page);
                }

                // Run interaction tests
                this.log(`Interaction testing for Primary ${pageType}: ${p}`, true);
                primaryInteractions = await functionalValidator.runInteractions(page, pageType);

                primaryApiCalls = interceptor.getCalls();
              },
              secondary: async (page: any) => {
                this.log(`Deep extraction for Secondary: ${p}`, true);

                const interceptor = networkInterceptor.attach(page, this.config.domains.secondary);

                const html = await page.content();
                domain2Data = dataExtractor.extract(html, page.url(), true, pageType);
                await functionalValidator.validate(page, domain2Data.sections || []);
                this.log(`CSS extraction for Secondary: ${p}`, true);
                await cssExtractor.extractStyles(page, domain2Data.sections || []);

                this.log(`Interaction testing for Secondary ${pageType}: ${p}`, true);
                secondaryInteractions = await functionalValidator.runInteractions(page, pageType);

                secondaryApiCalls = interceptor.getCalls();
              }
            } : undefined;

            const pairResult = await crawler.crawlPair(p, this.config.domains, !!visualComparator, onPage);

            if (pairResult.primary.statusCode !== 200 || pairResult.secondary.statusCode !== 200) {
               this.log(`Warning: Non-200 status code for ${p} (Primary: ${pairResult.primary.statusCode}, Secondary: ${pairResult.secondary.statusCode})`);
               continue;
            }

            // If not deepDashboard, extract data from HTML
            if (!this.config.deepDashboard) {
              this.log(`Extracting data for ${p}...`, true);
              domain1Data = dataExtractor.extract(pairResult.primary.html, pairResult.primary.url, false, pageType);
              domain2Data = dataExtractor.extract(pairResult.secondary.html, pairResult.secondary.url, false, pageType);
            }

            this.log(`Comparing data for ${p}...`, true);
            const comparison = dataComparator.compare(domain1Data, domain2Data);
            comparison.pageType = pageType;

            if (visualComparator && pairResult.primary.screenshot && pairResult.secondary.screenshot) {
               this.log(`Performing visual comparison for ${p}...`, true);
               comparison.visualDiff = visualComparator.compare(pairResult.primary.screenshot, pairResult.secondary.screenshot);

               // Visual Regression Analysis (Step 1-6)
               if (visualRegressionAnalyzer) {
                 this.log(`Running visual regression analysis for ${p}...`, true);
                 let componentBoxes: ComponentBoundingBox[] = primaryBoundingBoxes;

                 if (componentBoxes.length === 0 && domain1Data?.sections) {
                   try {
                     // Use section data to create approximate bounding boxes
                     componentBoxes = (domain1Data.sections || []).map((s: any, idx: number) => ({
                       name: s.name,
                       selector: s.selector,
                       x: 0,
                       y: idx * 200,
                       width: 1920,
                       height: 200
                     }));
                   } catch (e) {
                     this.log(`Warning: Could not extract bounding boxes for ${p}: ${(e as Error).message}`, true);
                   }
                 }

                 const vrReport = visualRegressionAnalyzer.analyze(
                   pairResult.primary.screenshot,
                   pairResult.secondary.screenshot,
                   componentBoxes,
                   p
                 );

                 this.log(`Visual regression risk level for ${p}: ${vrReport.riskLevel.toUpperCase()}`, true);
                 allVisualRegressionReports.push(vrReport);
               }
            }

            this.log(`Parity score for ${p}: ${comparison.parityScore.toFixed(2)}%`, true);
            allComparisons.push(comparison);

            // Compare API calls
            if (primaryApiCalls.length > 0 || secondaryApiCalls.length > 0) {
              this.log(`Comparing ${primaryApiCalls.length} primary vs ${secondaryApiCalls.length} secondary API calls for ${p}`, true);
              const apiComps = networkInterceptor.compare(primaryApiCalls, secondaryApiCalls);
              apiComps.forEach(ac => ac.pageType = pageType);
              allApiComparisons.push(...apiComps);
            }

            // Collect interaction results
            allInteractionResults.push(...primaryInteractions, ...secondaryInteractions);

          } catch (e) {
            this.log(`Error processing path ${p}: ${(e as Error).message}`);
          }
        }
      }

      // Step 4: AI Analysis
      this.log(`Analyzing ${allComparisons.length} results with Claude AI...`);
      const analyses = await aiAnalyzer.analyzeWithBatching(allComparisons);

      // Step 5: Report Generation
      this.log('Generating reports...');
      const outputs = await reportGenerator.generateReport(
        allComparisons,
        analyses,
        allApiComparisons,
        allInteractionResults,
        allVisualRegressionReports
      );

      outputs.forEach(o => {
        this.log(`Generated ${o.format} report successfully.`);
      });

      // Step 6: Alerts
      this.log('Checking for alerts...', true);
      await alertSystem.sendAlert(allComparisons, outputs);

      return outputs;

    } catch (e) {
      console.error('[ParityChecker] Global Error:', (e as Error).stack);
      throw e;
    } finally {
      await crawler.close();
      this.log('Finished parity check.');
    }
  }
}
