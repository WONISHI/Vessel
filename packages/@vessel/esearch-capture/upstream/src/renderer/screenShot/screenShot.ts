async function imageData(src: string) {
 const image = new Image(); image.src = src; await image.decode();
 const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
 const ctx = canvas.getContext("2d")!; ctx.drawImage(image, 0, 0); return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
export const getWindowInfos = () => [];
export default function initScreenShots() {
 return async (displays: any[], image: string) => ({ type: "normal", window: [], screen: displays.map(display => {
 let initial = true;
 return { ...display, capture: async () => { const src = initial ? image : await window.screenshotAPI.capture(); initial = false; const data = await imageData(src); return { toImageData: () => data }; } };
 }) });
}
