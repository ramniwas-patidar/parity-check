import { execSync } from 'child_process';
import Anthropic from '@anthropic-ai/sdk';
import { AIOptions, AIAnalysis, ComparisonResult, VisualRegressionReport, RootCauseHypothesis } from '../models/types';

export class AIAnalyzer {
  private options: AIOptions;
  private anthropic?: Anthropic;
  
  constructor(options: AIOptions) {
    this.options = options;
    if (!options.useCLI && options.apiKey) {
      this.anthropic = new Anthropic({
        apiKey: options.apiKey,
      });
    }
  }

  /**
   * Analyze an array of comparison results, intelligently batching API calls
   */
  public async analyzeWithBatching(comparisons: ComparisonResult[]): Promise<AIAnalysis[]> {
    const results: AIAnalysis[] = new Array(comparisons.length);
    const toAnalyze: { index: number, comparison: ComparisonResult }[] = [];

    // Skip AI analysis entirely if configured
    if (this.options.skipAI) {
      return comparisons.map(c => this.getFallbackAnalysis(c, 'AI analysis skipped'));
    }

    // Filter out comparisons that don't need analysis
    for (let i = 0; i < comparisons.length; i++) {
      if (comparisons[i].parityScore >= this.options.analysisThreshold) {
        results[i] = this.getPlaceholderAnalysis(comparisons[i]);
      } else {
        toAnalyze.push({ index: i, comparison: comparisons[i] });
      }
    }

    if (toAnalyze.length === 0) {
      return results;
    }

    // Process in batches sequentially to respect rate limits
    for (let i = 0; i < toAnalyze.length; i += this.options.batchSize) {
      const batchItems = toAnalyze.slice(i, i + this.options.batchSize);
      const batchComparisons = batchItems.map(item => item.comparison);
      
      try {
        const batchResults = await this.callClaudeAPI(batchComparisons);
        
        // Map back to original indices
        for (let j = 0; j < batchItems.length; j++) {
          results[batchItems[j].index] = batchResults[j];
          // Always calculate impact level locally based on the rules, overriding AI if necessary
          results[batchItems[j].index].impactLevel = this.determineImpactLevel(
            batchItems[j].comparison, 
            batchResults[j].impactLevel
          );
        }
      } catch (error: any) {
        console.error(`AI Analysis failed for batch starting at index ${i}:`, error.message);
        
        // Fallback for failed batch
        for (const item of batchItems) {
          results[item.index] = this.getFallbackAnalysis(item.comparison, error.message);
        }
      }

      // Small delay between batches to help with rate limits
      if (i + this.options.batchSize < toAnalyze.length) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    return results;
  }

  private async callClaudeAPI(batch: ComparisonResult[]): Promise<AIAnalysis[]> {
    const prompt = this.buildBatchAnalysisPrompt(batch);
    let contentText = '';

    if (this.options.useCLI) {
      const cliCommand = this.options.cliCommand || 'claude -p';
      try {
        // Use a temporary prompt file if necessary, but for now try direct execution
        // JSON.stringify handles basic escaping for the shell argument
        const fullCommand = `${cliCommand} ${JSON.stringify(prompt)}`;
        contentText = execSync(fullCommand, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
      } catch (e) {
        throw new Error(`Claude CLI execution failed: ${(e as Error).message}`);
      }
    } else {
      if (!this.anthropic) {
        throw new Error('Anthropic SDK not initialized. Please provide CLAUDE_API_KEY or set AI_USE_CLI=true.');
      }

      const response = await this.anthropic.messages.create({
        model: this.options.model,
        max_tokens: this.options.maxTokens,
        temperature: this.options.temperature,
        system: `You are an expert SEO and content parity analyzer. Your job is to analyze differences between a primary domain and a secondary domain for content matching. Focus on the severity of the mismatches. Return ONLY a valid JSON array of objects with the exact keys: "summary", "criticalIssues" (array of strings), "suggestions" (array of strings), "impactLevel" (one of "low", "medium", "high", "critical"), and "notes". Do not wrap it in markdown block quotes. The array must be exactly the same length as the number of items provided to you.`,
        messages: [
          { role: 'user', content: prompt }
        ]
      });

      const content = response.content[0];
      if (content.type !== 'text') {
        throw new Error('Unexpected response type from Claude');
      }
      contentText = content.text;
    }

    try {
      // Find JSON array in the response
      const jsonStart = contentText.indexOf('[');
      const jsonEnd = contentText.lastIndexOf(']') + 1;
      
      if (jsonStart === -1 || jsonEnd === 0) {
        throw new Error('No JSON array found in Claude response');
      }

      const jsonStr = contentText.substring(jsonStart, jsonEnd);
      const parsed = JSON.parse(jsonStr) as AIAnalysis[];
      
      if (!Array.isArray(parsed) || parsed.length !== batch.length) {
        throw new Error(`Expected array of length ${batch.length}, got ${parsed?.length}`);
      }
      
      // Ensure all fields exist
      return parsed.map((item) => ({
        summary: item.summary || 'Summary unavailable',
        criticalIssues: Array.isArray(item.criticalIssues) ? item.criticalIssues : [],
        suggestions: Array.isArray(item.suggestions) ? item.suggestions : [],
        impactLevel: ['low', 'medium', 'high', 'critical'].includes(item.impactLevel) ? item.impactLevel : 'medium',
        notes: item.notes || ''
      }));
    } catch (e) {
      throw new Error(`Failed to parse Claude response: ${(e as Error).message}\nResponse was: ${contentText.substring(0, 200)}...`);
    }
  }

  private buildBatchAnalysisPrompt(batch: ComparisonResult[]): string {
    let prompt = `Analyze the following ${batch.length} page comparisons.\n\n`;
    
    batch.forEach((comp, index) => {
      prompt += `[ITEM ${index}]\nURL: ${comp.url}\nParity Score: ${comp.parityScore.toFixed(2)}%\n`;
      prompt += `Mismatched fields:\n`;
      
      const mismatches = comp.fieldComparisons.filter(f => !f.match);
      if (mismatches.length === 0) {
        prompt += `- None detected in field-level comparison.\n`;
      } else {
        mismatches.forEach(m => {
          prompt += `- ${m.fieldName}: ${m.difference || 'Values differ'}\n`;
        });
      }
      prompt += `\n`;
    });
    
    prompt += `Respond with a JSON array containing exactly ${batch.length} elements corresponding to each ITEM above.`;
    return prompt;
  }

  private determineImpactLevel(comparison: ComparisonResult, aiLevel: string): 'low' | 'medium' | 'high' | 'critical' {
    const hasCriticalMismatch = comparison.fieldComparisons.some(f => 
      !f.match && ['price', 'title', 'h1'].includes(f.fieldName)
    );
    
    if (hasCriticalMismatch && comparison.parityScore < 50) {
      return 'critical';
    }
    
    if (['low', 'medium', 'high', 'critical'].includes(aiLevel)) {
      return aiLevel as 'low' | 'medium' | 'high' | 'critical';
    }
    
    // Fallbacks based on score
    if (comparison.parityScore < 60) return 'high';
    if (comparison.parityScore < 80) return 'medium';
    return 'low';
  }

  private getPlaceholderAnalysis(comparison: ComparisonResult): AIAnalysis {
    return {
      summary: `Score (${comparison.parityScore.toFixed(1)}%) is above threshold (${this.options.analysisThreshold}%). Analysis skipped.`,
      criticalIssues: [],
      suggestions: ['No action required'],
      impactLevel: 'low',
      notes: 'Automatically generated placeholder'
    };
  }

  private getFallbackAnalysis(comparison: ComparisonResult, errorMessage: string): AIAnalysis {
    return {
      summary: 'API Analysis Failed',
      criticalIssues: ['Unable to generate detailed analysis due to API error'],
      suggestions: ['Review differences manually'],
      impactLevel: this.determineImpactLevel(comparison, 'medium'),
      notes: `Error: ${errorMessage}`
    };
  }

  /**
   * Analyze visual regression report to generate AI-powered root cause hypotheses.
   */
  public async analyzeVisualRegression(report: VisualRegressionReport): Promise<RootCauseHypothesis[]> {
    const prompt = this.buildVisualRegressionPrompt(report);
    let contentText = '';

    try {
      if (this.options.useCLI) {
        const cliCommand = this.options.cliCommand || 'claude -p';
        const fullCommand = `${cliCommand} ${JSON.stringify(prompt)}`;
        contentText = execSync(fullCommand, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
      } else {
        if (!this.anthropic) {
          return report.rootCauses; // fallback to heuristic-based causes
        }

        const response = await this.anthropic.messages.create({
          model: this.options.model,
          max_tokens: this.options.maxTokens,
          temperature: this.options.temperature,
          system: `You are an AI Visual QA Engineer specializing in pixel-level regression analysis. Analyze the visual regression data and provide root cause hypotheses. Return ONLY a valid JSON array of objects with keys: "cause" (one of: "css_change", "font_rendering", "backend_data_variation", "responsive_layout_change", "frontend_build_difference", "image_change", "content_change"), "explanation" (string), "confidence" (number 0-1), "affectedComponents" (array of strings).`,
          messages: [{ role: 'user', content: prompt }]
        });

        const content = response.content[0];
        if (content.type !== 'text') return report.rootCauses;
        contentText = content.text;
      }

      const jsonStart = contentText.indexOf('[');
      const jsonEnd = contentText.lastIndexOf(']') + 1;
      if (jsonStart === -1 || jsonEnd === 0) return report.rootCauses;

      const parsed = JSON.parse(contentText.substring(jsonStart, jsonEnd)) as RootCauseHypothesis[];
      return parsed.map(item => ({
        cause: item.cause || 'css_change',
        explanation: item.explanation || '',
        confidence: typeof item.confidence === 'number' ? item.confidence : 0.5,
        affectedComponents: Array.isArray(item.affectedComponents) ? item.affectedComponents : []
      }));
    } catch {
      return report.rootCauses; // fallback to heuristic-based causes
    }
  }

  private buildVisualRegressionPrompt(report: VisualRegressionReport): string {
    let prompt = `Analyze this visual regression report and determine root causes.\n\n`;
    prompt += `URL: ${report.url}\n`;
    prompt += `Overall: ${report.overallDiff.mismatchedPixels} mismatched pixels (${report.overallDiff.mismatchPercentage}%), ${report.overallDiff.regionsDetected} regions\n`;
    prompt += `Risk Level: ${report.riskLevel}\n\n`;
    prompt += `Component Analysis:\n`;

    for (const comp of report.componentAnalyses) {
      if (comp.mismatchedPixels === 0) continue;
      prompt += `- ${comp.componentName}: ${comp.mismatchedPixels} pixels (${comp.mismatchPercentage}%), types: ${comp.differenceTypes.join(', ')}\n`;
    }

    prompt += `\nClassified Issues:\n`;
    for (const issue of report.issues) {
      prompt += `- [${issue.severity.toUpperCase()}] ${issue.componentName}: ${issue.description}\n`;
    }

    prompt += `\nProvide root cause hypotheses as a JSON array.`;
    return prompt;
  }
}
