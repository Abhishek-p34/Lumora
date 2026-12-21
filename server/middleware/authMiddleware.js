const jwt = require("jsonwebtoken");

const authenticateToken = (req, res, next) => {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);

  if (!match) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({
      success: false,
      message: "Authentication service is unavailable",
    });
  }

  try {
    const payload = jwt.verify(match[1], secret, { algorithms: ["HS256"] });

    if (typeof payload.id !== "string" || !/^[a-f\d]{24}$/i.test(payload.id)) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token",
      });
    }

    req.auth = { userId: payload.id };
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

authenticateToken.optional = (req, res, next) => {
  if (!req.get("authorization")) return next();
  return authenticateToken(req, res, next);
};

module.exports = authenticateToken;
