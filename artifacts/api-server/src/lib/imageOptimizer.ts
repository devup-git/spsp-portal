import jpeg from "jpeg-js";

/**
 * Downsample and optimize image buffer to under 60-80 KB
 * ensuring generated certificate PDFs stay compact (< 250 KB)
 * instead of blowing up to 4+ MB.
 */
export function optimizePhotoBuffer(
  buffer: Buffer | Uint8Array,
  maxWidth = 300,
  maxHeight = 360,
  quality = 78
): Uint8Array {
  try {
    const uint8 = new Uint8Array(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    );

    // Try to decode JPEG
    const decoded = jpeg.decode(uint8, { useTArray: true });
    if (!decoded || !decoded.width || !decoded.height) {
      return uint8;
    }

    const { width, height, data } = decoded;

    // If already small enough and under 80 KB, return as is
    if (width <= maxWidth && height <= maxHeight && buffer.length < 80_000) {
      return uint8;
    }

    // Downscale using bilinear interpolation
    const scale = Math.min(maxWidth / width, maxHeight / height, 1);
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));
    const targetData = new Uint8Array(targetWidth * targetHeight * 4);

    for (let targetY = 0; targetY < targetHeight; targetY++) {
      for (let targetX = 0; targetX < targetWidth; targetX++) {
        const srcX = (targetX / targetWidth) * width;
        const srcY = (targetY / targetHeight) * height;
        const x0 = Math.floor(srcX);
        const y0 = Math.floor(srcY);
        const x1 = Math.min(x0 + 1, width - 1);
        const y1 = Math.min(y0 + 1, height - 1);
        const xWeight = srcX - x0;
        const yWeight = srcY - y0;

        const targetIdx = (targetY * targetWidth + targetX) * 4;
        const idx00 = (y0 * width + x0) * 4;
        const idx10 = (y0 * width + x1) * 4;
        const idx01 = (y1 * width + x0) * 4;
        const idx11 = (y1 * width + x1) * 4;

        for (let c = 0; c < 4; c++) {
          const top = data[idx00 + c] * (1 - xWeight) + data[idx10 + c] * xWeight;
          const bottom = data[idx01 + c] * (1 - xWeight) + data[idx11 + c] * xWeight;
          targetData[targetIdx + c] = Math.round(top * (1 - yWeight) + bottom * yWeight);
        }
      }
    }

    const encoded = jpeg.encode({ width: targetWidth, height: targetHeight, data: targetData }, quality);
    return new Uint8Array(
      encoded.data.buffer.slice(
        encoded.data.byteOffset,
        encoded.data.byteOffset + encoded.data.byteLength
      )
    );
  } catch (err) {
    // If decoding fails, return original bytes safely
    return new Uint8Array(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    );
  }
}
