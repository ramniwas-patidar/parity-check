/**
 * Utility functions for image comparison
 */

/**
 * Extract filename from an image URL, ignoring domain, path, query parameters, etc.
 * @param url Image URL
 * @returns The filename, or the original string if extraction fails
 */
export function extractImageFilename(url: string): string {
  try {
    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname;
    const segments = pathname.split('/');
    const lastSegment = segments[segments.length - 1];
    
    // Remove hash or query params if any (URL should handle this, but just in case)
    return decodeURIComponent(lastSegment).split('?')[0].split('#')[0];
  } catch (e) {
    // Fallback for malformed URLs
    const parts = url.split('/');
    const lastPart = parts[parts.length - 1];
    return lastPart.split('?')[0].split('#')[0];
  }
}

/**
 * Compare two arrays of image URLs by extracting and comparing their filenames.
 * Uses Jaccard similarity (intersection size / union size).
 * @param images1 First array of image URLs
 * @param images2 Second array of image URLs
 * @returns Similarity score between 0 and 1
 */
export function calculateImageArraySimilarity(images1: string[], images2: string[]): number {
  if (images1.length === 0 && images2.length === 0) {
    return 1.0;
  }

  if (images1.length === 0 || images2.length === 0) {
    return 0.0;
  }

  const filenames1 = new Set(images1.map(extractImageFilename).filter(Boolean));
  const filenames2 = new Set(images2.map(extractImageFilename).filter(Boolean));

  let intersectionSize = 0;
  for (const filename of filenames1) {
    if (filenames2.has(filename)) {
      intersectionSize++;
    }
  }

  const unionSize = filenames1.size + filenames2.size - intersectionSize;
  
  if (unionSize === 0) return 0.0;

  return intersectionSize / unionSize;
}
