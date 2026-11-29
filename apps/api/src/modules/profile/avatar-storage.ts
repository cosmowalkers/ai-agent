import { uuidv7 } from "uuidv7";

const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const avatarExtensionByMimeType: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export class AvatarFileError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export function assertAvatarFile(file: File): string {
  const extension = avatarExtensionByMimeType[file.type];

  if (!extension) {
    throw new AvatarFileError("Avatar must be a JPG, PNG, or WebP image");
  }

  if (file.size <= 0) {
    throw new AvatarFileError("Avatar file is empty");
  }

  if (file.size > AVATAR_MAX_BYTES) {
    throw new AvatarFileError("Avatar file must be 2MB or smaller");
  }

  return extension;
}

export function buildDefaultAvatarKey(file: File, nowMs: number): string {
  const extension = assertAvatarFile(file);
  return `avatars/default/${nowMs}-${uuidv7()}.${extension}`;
}

export function buildUserAvatarKey(
  userId: string,
  file: File,
  nowMs: number,
): string {
  const extension = assertAvatarFile(file);
  return `avatars/users/${userId}/${nowMs}-${uuidv7()}.${extension}`;
}
