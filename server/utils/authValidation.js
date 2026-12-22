const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9._]{1,28}[a-z0-9])$/;
const MAX_PASSWORD_BYTES = 72;

const normalizeEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

const normalizeUsername = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

const isValidEmail = (email) =>
  email.length <= 254 && EMAIL_PATTERN.test(email);

const isValidPassword = (password) =>
  typeof password === "string" &&
  password.length >= 8 &&
  Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES;

module.exports = {
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  normalizeUsername,
  USERNAME_PATTERN,
};
