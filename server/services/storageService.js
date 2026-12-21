const { randomUUID } = require("crypto");
const getSupabaseStorage = require("../config/supabase");

const IMAGE_PURPOSES = new Set(["profile", "posts"]);
const MIME_EXTENSIONS = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);
const SUPABASE_PATH_PREFIX = "supabase/lumora/users/";
const LEGACY_CLOUDINARY_PATH_PREFIX = "lumora/users/";

const redactSensitiveText = (value) => {
  let safeText = String(value || "");
  for (const variable of ["SUPABASE_SECRET_KEY", "JWT_SECRET", "MONGODB_URI"]) {
    const secret = process.env[variable];
    if (secret) safeText = safeText.replaceAll(secret, "[REDACTED]");
  }
  return safeText
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_JWT]")
    .replace(/(supabase[_ -]?secret[_ -]?key|jwt[_ -]?secret|password|token)([\s=:]+)[^\s,;&]+/gi, "$1$2[REDACTED]")
    .replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, "$1[REDACTED]@");
};

const toSafeStorageError = (error, purpose) => {
  const message = redactSensitiveText(error?.message || "Supabase Storage request failed");
  const statusCode = error?.statusCode ?? error?.status;
  const code = error?.code;
  console.error("Supabase Storage operation failed:", {
    purpose,
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(typeof code === "string" || Number.isInteger(code) ? { code: redactSensitiveText(code) } : {}),
    message,
  });

  const safeError = new Error(message);
  if (statusCode !== undefined) safeError.statusCode = statusCode;
  if (typeof code === "string" || Number.isInteger(code)) safeError.code = redactSensitiveText(code);
  return safeError;
};

const uploadImage = async (buffer, userId, purpose, contentType) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("A non-empty image buffer is required");
  }
  if (!userId || !IMAGE_PURPOSES.has(purpose)) {
    throw new Error("Invalid image owner or purpose");
  }

  const extension = MIME_EXTENSIONS.get(contentType);
  if (!extension) {
    throw new Error("Only JPEG, PNG, and WebP images are allowed");
  }

  const { client, bucket } = getSupabaseStorage();
  const objectPath = `${SUPABASE_PATH_PREFIX}${userId}/${purpose}/${randomUUID()}.${extension}`;
  const { error } = await client.storage.from(bucket).upload(objectPath, buffer, {
    contentType,
    upsert: false,
    cacheControl: "3600",
  });

  if (error) throw toSafeStorageError(error, purpose);

  const { data } = client.storage.from(bucket).getPublicUrl(objectPath);
  if (!data?.publicUrl) {
    throw new Error("Supabase Storage returned no public URL for the uploaded image");
  }

  return {
    url: data.publicUrl,
    publicId: objectPath,
    mediaType: "image",
  };
};

const deleteImage = async (publicId, userId) => {
  if (typeof publicId !== "string" || !publicId) return;

  // Old MongoDB records use this Cloudinary namespace. Leave those assets alone.
  if (publicId.startsWith(LEGACY_CLOUDINARY_PATH_PREFIX)) return;

  const ownerPrefix = `${SUPABASE_PATH_PREFIX}${userId}/`;
  if (!userId || !publicId.startsWith(ownerPrefix)) {
    throw new Error("Supabase Storage object does not belong to this user");
  }

  const { client, bucket } = getSupabaseStorage();
  const { error } = await client.storage.from(bucket).remove([publicId]);
  if (error) throw toSafeStorageError(error, "delete");
};

module.exports = { deleteImage, uploadImage };
