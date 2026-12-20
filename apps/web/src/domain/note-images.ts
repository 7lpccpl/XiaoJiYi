const maxFileBytes = 20 * 1024 * 1024;
const maxImageLength = 600_000;

/** Keep image notes small enough for local backups and the cloud snapshot limit. */
export async function prepareNoteImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件。');
  if (file.size > maxFileBytes) throw new Error('单张原图不能超过 20 MB。');

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('无法读取这张图片。');

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('此设备暂不支持处理图片。');
    let scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      if (dataUrl.length <= maxImageLength) return dataUrl;
      scale *= 0.75;
    }
    throw new Error('图片过大，请换一张更小的图片。');
  } catch (error) {
    if (error instanceof Error && error.message !== 'The source image cannot be decoded.') throw error;
    throw new Error('无法读取这张图片，请换一张重试。');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
