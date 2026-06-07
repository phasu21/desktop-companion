export type AlphaHitMask = {
  width: number;
  height: number;
  data: Uint8Array;
};

export function createAlphaHitMaskFromRgba(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  alphaThreshold: number,
): AlphaHitMask {
  if (rgba.length !== width * height * 4) {
    throw new Error('RGBA data length does not match mask dimensions');
  }

  const data = new Uint8Array(width * height);
  for (let pixel = 0; pixel < data.length; pixel += 1) {
    data[pixel] = rgba[pixel * 4 + 3] >= alphaThreshold ? 1 : 0;
  }

  return { width, height, data };
}

export function containsAlphaPixel(mask: AlphaHitMask, x: number, y: number): boolean {
  const pixelX = Math.floor(x);
  const pixelY = Math.floor(y);

  if (pixelX < 0 || pixelY < 0 || pixelX >= mask.width || pixelY >= mask.height) {
    return false;
  }

  return mask.data[pixelY * mask.width + pixelX] !== 0;
}

export function splitSpriteSheetAlphaMasks(
  rgba: ArrayLike<number>,
  sheetWidth: number,
  sheetHeight: number,
  frameWidth: number,
  frameHeight: number,
  frameCount: number,
  alphaThreshold: number,
): AlphaHitMask[] {
  if (rgba.length !== sheetWidth * sheetHeight * 4) {
    throw new Error('RGBA data length does not match sprite sheet dimensions');
  }

  if (frameHeight > sheetHeight || frameWidth * frameCount > sheetWidth) {
    throw new Error('Frame geometry exceeds sprite sheet dimensions');
  }

  const masks: AlphaHitMask[] = [];
  for (let frame = 0; frame < frameCount; frame += 1) {
    const frameRgba = new Uint8Array(frameWidth * frameHeight * 4);

    for (let y = 0; y < frameHeight; y += 1) {
      for (let x = 0; x < frameWidth; x += 1) {
        const sourcePixel = y * sheetWidth + frame * frameWidth + x;
        const targetPixel = y * frameWidth + x;
        const sourceOffset = sourcePixel * 4;
        const targetOffset = targetPixel * 4;

        frameRgba[targetOffset] = rgba[sourceOffset];
        frameRgba[targetOffset + 1] = rgba[sourceOffset + 1];
        frameRgba[targetOffset + 2] = rgba[sourceOffset + 2];
        frameRgba[targetOffset + 3] = rgba[sourceOffset + 3];
      }
    }

    masks.push(createAlphaHitMaskFromRgba(frameRgba, frameWidth, frameHeight, alphaThreshold));
  }

  return masks;
}
