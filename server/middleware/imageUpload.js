const multer = require("multer");

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_POST_IMAGES = 5;
const MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: MAX_POST_IMAGES,
    fields: 10,
    parts: MAX_POST_IMAGES + 10,
  },
  fileFilter(_req, file, callback) {
    if (!MIME_TYPES.has(file.mimetype)) {
      const error = new Error("Only JPEG, PNG, and WebP images are allowed");
      error.statusCode = 415;
      return callback(error);
    }

    return callback(null, true);
  },
});

const detectImageMimeType = (buffer) => {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buffer.length >= pngSignature.length && pngSignature.every((byte, index) => buffer[index] === byte)) {
    return "image/png";
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
};

const validateFiles = (files) => {
  for (const file of files) {
    const detectedMime = detectImageMimeType(file.buffer);
    if (!detectedMime || detectedMime !== file.mimetype) {
      const error = new Error("Image contents do not match an allowed image type");
      error.statusCode = 415;
      throw error;
    }
  }
};

const wrapUpload = (parser, getFiles) => (req, res, next) => {
  parser(req, res, (error) => {
    if (error) {
      const statusCode = error instanceof multer.MulterError
        ? (error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
        : (error.statusCode || 400);
      return res.status(statusCode).json({
        success: false,
        message: error.message || "Invalid image upload",
      });
    }

    try {
      validateFiles(getFiles(req));
      return next();
    } catch (validationError) {
      return res.status(validationError.statusCode || 415).json({
        success: false,
        message: validationError.message || "Invalid image upload",
      });
    }
  });
};

const uploadProfileImage = wrapUpload(upload.single("image"), (req) => req.file ? [req.file] : []);
const uploadPostImages = wrapUpload(upload.array("images", MAX_POST_IMAGES), (req) => req.files || []);

module.exports = {
  MAX_IMAGE_BYTES,
  MAX_POST_IMAGES,
  uploadPostImages,
  uploadProfileImage,
};
