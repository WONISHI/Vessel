export const writeText = (text: string) => window.screenshotAPI.copyText(text);
export async function writeImage(blob: Blob) {
 const reader = new FileReader();
 const image = await new Promise<string>((resolve, reject) => { reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob); });
 await window.screenshotAPI.writeImage(image);
}
