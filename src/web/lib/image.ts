export const resizeImage = (file: File, width: number, height: number, quality = 0.88): Promise<string> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const scale = Math.max(width / img.width, height / img.height);
      const w = width / scale;
      const h = height / scale;
      c.getContext('2d')!.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, width, height);
      resolve(c.toDataURL('image/webp', quality));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('That image could not be read'));
    img.src = URL.createObjectURL(file);
  });
