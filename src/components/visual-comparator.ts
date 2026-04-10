import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { VisualDiff, ViewportConfig, ViewportVisualDiff, MismatchRegion } from '../models/types';

export interface DetailedVisualDiff extends VisualDiff {
  /** Raw diff image PNG data (always generated) */
  diffImageBuffer: Buffer;
  /** Width of the compared images */
  width: number;
  /** Height of the compared images */
  height: number;
  /** Detected rectangular regions of mismatched pixels */
  mismatchRegions: MismatchRegion[];
  /** Raw diff pixel data (RGBA) for per-component analysis */
  diffPixelData: Uint8Array;
}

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
   * Compare two screenshots pixel-by-pixel (basic mode, backward compatible)
   */
  public compare(image1Buffer: Buffer, image2Buffer: Buffer): VisualDiff {
    const detailed = this.compareDetailed(image1Buffer, image2Buffer);
    return {
      similarity: detailed.similarity,
      diffPixels: detailed.diffPixels,
      diffPercentage: detailed.diffPercentage,
      hasSignificantDiff: detailed.hasSignificantDiff,
      diffImage: detailed.diffImageBuffer
    };
  }

  /**
   * Compare two screenshots with detailed mismatch region detection
   */
  public compareDetailed(image1Buffer: Buffer, image2Buffer: Buffer): DetailedVisualDiff {
    try {
      const img1 = PNG.sync.read(image1Buffer);
      const img2 = PNG.sync.read(image2Buffer);

      const width = Math.max(img1.width, img2.width);
      const height = Math.max(img1.height, img2.height);

      const norm1 = this.normalizeImageSize(img1, width, height);
      const norm2 = this.normalizeImageSize(img2, width, height);

      const diff = new PNG({ width, height });

      const diffPixelCount = pixelmatch(
        norm1.data,
        norm2.data,
        diff.data,
        width,
        height,
        { threshold: 0.1 }
      );

      const totalPixels = width * height;
      const diffPercentage = totalPixels > 0 ? (diffPixelCount / totalPixels) * 100 : 0;
      const similarity = 1 - (diffPercentage / 100);
      const hasSignificantDiff = diffPercentage > this.diffThreshold;

      const diffImageBuffer = PNG.sync.write(diff);

      // Detect mismatch regions by clustering diff pixels
      const mismatchRegions = this.detectMismatchRegions(diff.data, width, height);

      return {
        similarity,
        diffPixels: diffPixelCount,
        diffPercentage,
        hasSignificantDiff,
        diffImage: hasSignificantDiff ? diffImageBuffer : undefined,
        diffImageBuffer,
        width,
        height,
        mismatchRegions,
        diffPixelData: new Uint8Array(diff.data)
      };
    } catch (e) {
      return {
        similarity: 0,
        diffPixels: 0,
        diffPercentage: 100,
        hasSignificantDiff: true,
        diffImageBuffer: Buffer.alloc(0),
        width: 0,
        height: 0,
        mismatchRegions: [],
        diffPixelData: new Uint8Array(0)
      };
    }
  }

  /**
   * Detect rectangular regions of mismatched pixels using grid-based clustering.
   * Divides the image into a grid and merges adjacent cells with mismatches.
   */
  private detectMismatchRegions(
    diffData: Buffer | Uint8Array,
    width: number,
    height: number,
    cellSize: number = 32
  ): MismatchRegion[] {
    if (width === 0 || height === 0) return [];

    const cols = Math.ceil(width / cellSize);
    const rows = Math.ceil(height / cellSize);

    // Count mismatched pixels per grid cell
    const grid: number[][] = Array.from({ length: rows }, () => new Array(cols).fill(0));

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        // A pixel in the diff image is non-black if there's a mismatch
        const r = diffData[idx];
        const g = diffData[idx + 1];
        const b = diffData[idx + 2];
        if (r > 0 || g > 0 || b > 0) {
          const col = Math.min(Math.floor(x / cellSize), cols - 1);
          const row = Math.min(Math.floor(y / cellSize), rows - 1);
          grid[row][col]++;
        }
      }
    }

    // Find connected components of cells with mismatches (flood fill)
    const visited: boolean[][] = Array.from({ length: rows }, () => new Array(cols).fill(false));
    const regions: MismatchRegion[] = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] > 0 && !visited[r][c]) {
          // BFS to find connected cells
          let minR = r, maxR = r, minC = c, maxC = c;
          let totalMismatch = 0;
          const queue: [number, number][] = [[r, c]];
          visited[r][c] = true;

          while (queue.length > 0) {
            const [cr, cc] = queue.shift()!;
            totalMismatch += grid[cr][cc];
            minR = Math.min(minR, cr);
            maxR = Math.max(maxR, cr);
            minC = Math.min(minC, cc);
            maxC = Math.max(maxC, cc);

            // Check 4 neighbors
            for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
              const nr = cr + dr;
              const nc = cc + dc;
              if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc] && grid[nr][nc] > 0) {
                visited[nr][nc] = true;
                queue.push([nr, nc]);
              }
            }
          }

          regions.push({
            x: minC * cellSize,
            y: minR * cellSize,
            width: Math.min((maxC + 1) * cellSize, width) - minC * cellSize,
            height: Math.min((maxR + 1) * cellSize, height) - minR * cellSize,
            mismatchedPixels: totalMismatch
          });
        }
      }
    }

    // Sort by mismatch count descending
    return regions.sort((a, b) => b.mismatchedPixels - a.mismatchedPixels);
  }

  /**
   * Compare screenshots across multiple viewports.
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

  /**
   * Count mismatched pixels within a specific bounding box area of the diff image.
   */
  public countMismatchInRegion(
    diffPixelData: Uint8Array,
    imageWidth: number,
    x: number,
    y: number,
    regionWidth: number,
    regionHeight: number
  ): number {
    let count = 0;
    const maxX = Math.min(x + regionWidth, imageWidth);

    for (let row = y; row < y + regionHeight; row++) {
      for (let col = x; col < maxX; col++) {
        const idx = (row * imageWidth + col) * 4;
        if (idx + 2 < diffPixelData.length) {
          const r = diffPixelData[idx];
          const g = diffPixelData[idx + 1];
          const b = diffPixelData[idx + 2];
          if (r > 0 || g > 0 || b > 0) {
            count++;
          }
        }
      }
    }
    return count;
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
