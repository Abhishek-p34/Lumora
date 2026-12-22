import { io } from "socket.io-client";
import API from "./api";

let messageSocket;

export function getMessageSocket() {
  if (!messageSocket) {
    const serverUrl = API.defaults.baseURL.replace(/\/api\/?$/, "");
    messageSocket = io(serverUrl, {
      autoConnect: false,
      auth: (callback) => callback({ token: localStorage.getItem("token") || "" }),
      reconnection: true,
      reconnectionAttempts: Infinity,
    });
  }
  return messageSocket;
}

export function requestSocketMutation(socket, event, payload, timeoutMs = 5000) {
  if (!socket?.connected) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    socket.timeout(timeoutMs).emit(event, payload, (transportError, response) => {
      if (transportError) {
        const error = new Error("Realtime message update timed out");
        error.isTransportError = true;
        reject(error);
        return;
      }
      if (!response?.success) {
        const error = new Error(response?.message || "Could not update message");
        error.status = response?.status;
        reject(error);
        return;
      }
      resolve(response);
    });
  });
}

export const requestSocketMessage = (socket, payload, timeoutMs = 5000) =>
  requestSocketMutation(socket, "message:send", payload, timeoutMs);
