// SPDX-License-Identifier: AGPL-3.0-only
// 拍照 / 选择图片：原生 App 使用 Capacitor Camera 插件，Web 由调用方使用 <input type="file">
import { Capacitor } from "@capacitor/core";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";

export function isNativeApp() {
  try {
    return Boolean(Capacitor.isNativePlatform?.());
  } catch {
    return false;
  }
}

/**
 * 原生端调用系统相机 / 相册；Web 端返回 null（调用方改用 <input type="file">）。
 * @param {"camera"|"photos"|"prompt"} source
 * @returns {Promise<File|null>}
 */
export async function pickNativeImage(source = "prompt") {
  if (!isNativeApp()) return null;
  const sourceMap = {
    camera: CameraSource.Camera,
    photos: CameraSource.Photos,
    prompt: CameraSource.Prompt,
  };
  const photo = await Camera.getPhoto({
    quality: 85,
    allowEditing: false,
    resultType: CameraResultType.DataUrl,
    source: sourceMap[source] || CameraSource.Prompt,
    promptLabelHeader: "分享照片",
    promptLabelPhoto: "从相册选择",
    promptLabelPicture: "拍照",
    promptLabelCancel: "取消",
  });
  if (!photo?.dataUrl) return null;
  const res = await fetch(photo.dataUrl);
  const blob = await res.blob();
  const ext = photo.format || "jpeg";
  return new File([blob], `photo-${Date.now()}.${ext}`, { type: blob.type || `image/${ext}` });
}
