import API from "./api";

export const getConversations = ({ before, limit, search } = {}) =>
  API.get("/messages/conversations", { params: { before, limit, search } });

export const createDirectConversation = (recipientId) =>
  API.post("/messages/conversations", { recipientId });

export const getConversationMessages = (conversationId, { before, limit } = {}) =>
  API.get(`/messages/conversations/${encodeURIComponent(conversationId)}/messages`, {
    params: { before, limit },
  });

export const sendConversationMessage = (conversationId, payload) =>
  API.post(`/messages/conversations/${encodeURIComponent(conversationId)}/messages`, payload);

export const editConversationMessage = (messageId, body) =>
  API.patch(`/messages/${encodeURIComponent(messageId)}`, { body });

export const deleteConversationMessage = (messageId) =>
  API.delete(`/messages/${encodeURIComponent(messageId)}`);

export const addMessageReaction = (messageId, emoji) =>
  API.post(`/messages/${encodeURIComponent(messageId)}/reactions`, { emoji });

export const removeMessageReaction = (messageId, emoji) =>
  API.delete(`/messages/${encodeURIComponent(messageId)}/reactions`, { data: { emoji } });

export const searchMessageRecipients = (query, limit = 12) =>
  API.get("/users/search", { params: { q: query, limit } });

export const getTranslationLanguages = () =>
  API.get("/messages/translation/languages");

export const translateMessage = (messageId, sourceLanguage, targetLanguage) =>
  API.post(`/messages/${encodeURIComponent(messageId)}/translate`, {
    sourceLanguage,
    targetLanguage,
  });
