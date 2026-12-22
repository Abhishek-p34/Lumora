const jwt = require("jsonwebtoken");

function verifyToken(token) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Authentication service is unavailable");

  const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (typeof payload.id !== "string" || !/^[a-f\d]{24}$/i.test(payload.id)) {
    throw new Error("Invalid or expired token");
  }
  return { userId: payload.id };
}

const authenticateToken = (req, res, next) => {
  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+([^\s]+)$/i);

  if (!match) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  try {
    req.auth = verifyToken(match[1]);
    return next();
  } catch (error) {
    if (error.message === "Authentication service is unavailable") {
      return res.status(500).json({ success: false, message: error.message });
    }
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

authenticateToken.verifyToken = verifyToken;

authenticateToken.optional = (req, res, next) => {
  if (!req.get("authorization")) return next();
  return authenticateToken(req, res, next);
};

module.exports = authenticateToken;
