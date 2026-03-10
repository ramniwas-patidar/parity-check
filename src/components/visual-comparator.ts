import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { VisualDiff, ViewportConfig, ViewportVisualDiff } from '../models/types';

export class VisualComparator {
  private diffThreshold: number;

  /** Standard viewports for responsive testing */
  public static readonly VIEWPORTS: ViewportConfig[] = [
    { name: 'Desktop', width: 1920, height: 1080 },
    { name: 'Tablet', width: 768, height: 1024 },
    { name: 'Mobile', width: 375, height: 812 }
  ];

  /**
   * Initialize the visual comparator
   * @param diffThreshold The maximum acceptable difference percentage (0-100) before considering it significant
   */
  constructor(diffThreshold: number = 5.0) {
    this.diffThreshold = diffThreshold;
  }

  /**
   * Compare two screenshots pixel-by-pixel
   */
  public compare(image1Buffer: Buffer, image2Buffer: Buffer): VisualDiff {
    try {
      const img1 = PNG.sync.read(image1Buffer);
      const img2 = PNG.sync.read(image2Buffer);

      const width = Math.max(img1.width, img2.width);
      const height = Math.max(img1.height, img2.height);

      // We need images to be the same size for pixelmatch
      // If sizes differ, we create a transparent background of the max dimensions
      const norm1 = this.normalizeImageSize(img1, width, height);
      const norm2 = this.normalizeImageSize(img2, width, height);

      const diff = new PNG({ width, height });

      const diffPixels = pixelmatch(
        norm1.data,
        norm2.data,
        diff.data,
        width,
        height,
        { threshold: 0.1 }
      );

      const totalPixels = width * height;
      const diffPercentage = totalPixels > 0 ? (diffPixels / totalPixels) * 100 : 0;
      const similarity = 1 - (diffPercentage / 100);
      const hasSignificantDiff = diffPercentage > this.diffThreshold;

      let diffImage: Buffer | undefined;
      if (hasSignificantDiff) {
        diffImage = PNG.sync.write(diff);
      }

      return {
        similarity,
        diffPixels,
        diffPercentage,
        hasSignificantDiff,
        diffImage
      };
    } catch (e) {
      // If comparison fails (e.g., malformed image buffers), return 0 similarity
      return {
        similarity: 0,
        diffPixels: 0,
        diffPercentage: 100,
        hasSignificantDiff: true
      };
    }
  }

  /**
   * Create a new PNG of target dimensions, centering the original image
   * if it is smaller.
   */
  /**
   * Compare screenshots across multiple viewports.
   * Takes a map of viewport name → [primaryScreenshot, secondaryScreenshot].
   */
  public compareMultiViewport(
    screenshotsByViewport: Map<string, { primary: Buffer; secondary: Buffer; viewport: ViewportConfig }>
  ): ViewportVisualDiff[] {
    const results: ViewportVisualDiff[] = [];

    for (const [, { primary, secondary, viewport }] of screenshotsByViewport) {
      const diff = this.compare(primary, secondary);
      results.push({ viewport, diff });
    }

    return results;
  }

  private normalizeImageSize(img: PNG, width: number, height: number): PNG {
    if (img.width === width && img.height === height) {
      return img;
    }

    const normalized = new PNG({ width, height });
    
    // Copy the image into the top-left of the larger canvas
    PNG.bitblt(img, normalized, 0, 0, img.width, img.height, 0, 0);

    return normalized;
  }
}
