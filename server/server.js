
require("dotenv").config();

const mongoose = require("mongoose");
const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const wellbeingRoutes = require("./routes/wellbeingRoutes");
const userRoutes = require("./routes/userRoutes");
const postRoutes = require("./routes/postRoutes");
const messageRoutes = require("./routes/messageRoutes");
const { configureMessagePublisher } = require("./realtime/messagePublisher");
const { createMessageSocket } = require("./realtime/messageSocket");

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    credentials: true,
  },
});
configureMessagePublisher(io);
require("./services/activity").configureActivity(io);
createMessageSocket(io);

// Middleware
app.use(cors({
  origin: process.env.CLIENT_URL || "http://localhost:5173",
  credentials: true,
}));

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to LUMORA API",
  });
});

app.get("/health", (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({
    success: ready,
    status: ready ? "OK" : "Unavailable",
    database: ready ? "Connected" : "Disconnected",
  });
});

// Authentication routes
app.use("/api/auth", authRoutes);
app.use("/api/wellbeing", wellbeingRoutes);
app.use("/api/users", userRoutes);
app.use("/api/posts", postRoutes);
app.use("/api/stories", require("./routes/storyRoutes"));
app.use("/api/messages", messageRoutes);
app.use("/api/activity", require("./routes/activityRoutes"));
app.post("/api/internal/run-schedules", require("./services/scheduler").runScheduled);
app.use("/api/schedules/:conversation", require("./routes/scheduleRoutes"));

// Start server after MongoDB connection
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();
    require("./services/scheduler").startScheduler();

    httpServer.listen(PORT, () => {
      console.log(`LUMORA server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
