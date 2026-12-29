import { extensionOf, type FileKind, RULES } from "@/lib/upload-rules";

export const FILE_MESSAGE: Record<FileKind, string> = {
  audio: "Choose an MP3, WAV or FLAC file of up to 50 MB.",
  cover: "Choose a JPG, PNG or WebP image of up to 5 MB.",
};

/** A message when a picked file is empty, the wrong type or over the limit; undefined when there is no file or it fits. */
export function fileProblem(file: File | null, kind: FileKind) {
  if (!file) return undefined;
  const extension = extensionOf(file.name);
  const fits = file.size > 0 && Object.hasOwn(RULES[kind].types, extension) && file.size <= RULES[kind].maxBytes;
  return fits ? undefined : FILE_MESSAGE[kind];
}

/**
 * Sends a file to the address startUpload gave. Reports progress in percent.
 * Rejects on a network error or any status outside 200 to 299.
 */
export function uploadFile(url: string, file: Blob, contentType: string, onProgress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (event) => {
      if (event.total > 0) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status <= 299) resolve();
      else reject(new Error(`Upload failed with status ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Upload failed: network error"));
    xhr.send(file);
  });
}
