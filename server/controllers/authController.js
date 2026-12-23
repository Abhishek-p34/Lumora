
const User = require("../models/User");
const jwt = require("jsonwebtoken");
const {
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  normalizeUsername,
  USERNAME_PATTERN,
} = require("../utils/authValidation");

// Generate JWT token
const generateToken = (userId, version = 0) => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  return jwt.sign(
    { id: userId.toString(), version },
    process.env.JWT_SECRET,
    { expiresIn: "7d", algorithm: "HS256" }
  );
};

const getRequestBody = (body) =>
  body && typeof body === "object" && !Array.isArray(body) ? body : {};

// REGISTER USER
exports.registerUser = async (req, res) => {
  try {
    const { name, username, email, password } = getRequestBody(req.body);
    const normalizedName = typeof name === "string" ? name.trim() : "";
    const normalizedEmail = normalizeEmail(email);
    const normalizedUsername = normalizeUsername(username);

    if (!normalizedName || !normalizedUsername || !normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (normalizedName.length > 80) {
      return res.status(400).json({
        success: false,
        message: "Name must be 80 characters or fewer",
      });
    }

    if (!USERNAME_PATTERN.test(normalizedUsername)) {
      return res.status(400).json({
        success: false,
        message: "Username must be 3 to 30 characters and use letters, numbers, dots, or underscores",
      });
    }

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address",
      });
    }

    if (!isValidPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters and no more than 72 UTF-8 bytes",
      });
    }

    const existingUser = await User.findOne({
      $or: [
        { email: normalizedEmail },
        { username: normalizedUsername },
      ],
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email or username already exists",
      });
    }

    const user = await User.create({
      name: normalizedName,
      username: normalizedUsername,
      email: normalizedEmail,
      password,
    });

    const token = generateToken(user._id, user.sessionVersion);

    return res.status(201).json({
      success: true,
      message: "Registration successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        profilePicture: user.profilePicture,
      },
    });

  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Email or username already exists",
      });
    }

    console.error("Registration error:", error?.name || "UnknownError");

    return res.status(500).json({
      success: false,
      message: "Registration failed",
    });
  }
};

// LOGIN USER
exports.loginUser = async (req, res) => {
  try {
    const { email, password } = getRequestBody(req.body);
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    if (!isValidEmail(normalizedEmail) || !isValidPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email and password",
      });
    }

    const user = await User.findOne({
      email: normalizedEmail,
    }).select("+password +sessionVersion");

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const token = generateToken(user._id, user.sessionVersion);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        username: user.username,
        email: user.email,
        profilePicture: user.profilePicture,
      },
    });

  } catch (error) {
    console.error("Login error:", error?.name || "UnknownError");

    return res.status(500).json({
      success: false,
      message: "Login failed",
    });
  }
};
