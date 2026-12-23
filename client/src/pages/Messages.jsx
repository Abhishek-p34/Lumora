import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  createDirectConversation,
  addMessageReaction,
  deleteConversationMessage,
  editConversationMessage,
  getConversationMessages,
  getConversations,
  getTranslationLanguages,
  removeMessageReaction,
  searchMessageRecipients,
  sendConversationMessage,
  translateMessage,
} from "../services/messages";
import { getMessageSocket, requestSocketMessage, requestSocketMutation } from "../services/socket";
import { applyMessageMutation, getMenuPosition, getMessageActions, mergeMessages, REACTION_EMOJIS } from "../services/messageState";
import "./Messages.css";
import ComposerTools from "../components/ComposerTools";
import { translateOnDevice } from "../services/deviceTranslation";

const PAGE_SIZE = 30;

const FALLBACK_TRANSLATION_LANGUAGES = [
  { code: "auto", name: "Automatic detection" },
  { code: "en", name: "English" },
  { code: "hi", name: "Hindi" },
  { code: "mr", name: "Marathi" },
];

const resolveLanguageCode = (query, languages) => {
  const normalized = String(query || "").trim().toLowerCase();
  const match = languages.find((language) =>
    language.code.toLowerCase() === normalized || language.name.toLowerCase() === normalized
  );
  return match?.code || "";
};

function readCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
}

function getPeer(conversation, currentUserId) {
  return conversation?.participants?.find((person) =>
    String(person._id || person.id) !== String(currentUserId)
  ) || conversation?.participants?.[0];
}

function getClientMessageId() {
  return globalThis.crypto?.randomUUID?.()
    || `message-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function getPreview(conversation) {
  if (conversation.lastMessage?.deletedForEveryoneAt) return "Message deleted";
  return conversation.lastMessage?.body || "Start a conversation";
}

function sortConversations(items) {
  return [...items].sort((first, second) => new Date(second.lastMessageAt || 0) - new Date(first.lastMessageAt || 0));
}

function Messages() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const currentUser = useMemo(() => readCurrentUser(), []);
  const currentUserId = currentUser?.id || currentUser?._id;
  const signedIn = Boolean(localStorage.getItem("token"));
  const messagePaneRef = useRef(null);
  const preserveScrollRef = useRef(null);

  const [conversations, setConversations] = useState([]);
  const [conversationSearch, setConversationSearch] = useState("");
  const [conversationCursor, setConversationCursor] = useState(null);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [moreConversationsLoading, setMoreConversationsLoading] = useState(false);
  const [conversationError, setConversationError] = useState("");

  const [messages, setMessages] = useState([]);
  const [messageCursor, setMessageCursor] = useState(null);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [olderMessagesLoading, setOlderMessagesLoading] = useState(false);
  const [messageError, setMessageError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState("");
  const [editDraft, setEditDraft] = useState("");
  const [savingMutation, setSavingMutation] = useState(false);
  const [actionMenu, setActionMenu] = useState(null);
  const [reactionPicker, setReactionPicker] = useState(null);
  const [replyTarget, setReplyTarget] = useState(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [translationDialog, setTranslationDialog] = useState(null);
  const [translationLanguages, setTranslationLanguages] = useState(FALLBACK_TRANSLATION_LANGUAGES);
  const [translationLoading, setTranslationLoading] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [recipientQuery, setRecipientQuery] = useState("");
  const [recipients, setRecipients] = useState([]);
  const [recipientsLoading, setRecipientsLoading] = useState(false);
  const [recipientError, setRecipientError] = useState("");
  const [startingRecipientId, setStartingRecipientId] = useState("");

  // Reset thread-specific UI before rendering a new recipient. Keep the inbox and socket mounted.
  const [thread, setThread] = useState(conversationId);
  if (thread !== conversationId) {
    setThread(conversationId);
    setMessages([]);
    setMessageCursor(null);
    setMessageError("");
    setDraft("");
    setReplyTarget(null);
    setActionMenu(null);
    setReactionPicker(null);
    setEditingMessageId("");
    setEditDraft("");
    setTranslationDialog(null);
  }

  const activeConversationRef = useRef(conversationId);
  const conversationsRef = useRef(conversations);
  const conversationSearchRef = useRef(conversationSearch);
  const hasConnectedRef = useRef(false);
  const actionMenuRef = useRef(null);
  const reactionPickerRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const pointerStartRef = useRef(null);
  const longPressTriggeredRef = useRef(false);

  useEffect(() => {
    if (!actionMenu && !reactionPicker) return undefined;
    const closeOnOutside = (event) => {
      if (actionMenuRef.current?.contains(event.target) || reactionPickerRef.current?.contains(event.target)) return;
      setActionMenu(null);
      setReactionPicker(null);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setActionMenu(null);
        setReactionPicker(null);
      }
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [actionMenu, reactionPicker]);

  useEffect(() => () => clearTimeout(longPressTimerRef.current), []);

  useEffect(() => {
    if (activeConversationRef.current !== conversationId) {
      preserveScrollRef.current = null;
      clearTimeout(longPressTimerRef.current);
    }
    activeConversationRef.current = conversationId;
    conversationsRef.current = conversations;
    conversationSearchRef.current = conversationSearch;
  }, [conversationId, conversations, conversationSearch]);

  useEffect(() => {
    if (!signedIn) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      setConversationsLoading(true);
      setConversationError("");
      try {
        const { data } = await getConversations({
          search: conversationSearch.trim() || undefined,
          limit: PAGE_SIZE,
        });
        if (!active) return;
        setConversations(data.conversations || []);
        setConversationCursor(data.nextBefore || null);
      } catch (error) {
        if (active) setConversationError(error.response?.data?.message || "Could not load conversations.");
      } finally {
        if (active) setConversationsLoading(false);
      }
    }, conversationSearch.trim() ? 220 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [conversationSearch, signedIn]);

  useEffect(() => {
    if (!signedIn) return undefined;
    const socket = getMessageSocket();
    const onConnect = () => {
      const reconnecting = hasConnectedRef.current;
      hasConnectedRef.current = true;
      setRealtimeConnected(true);
      if (!reconnecting) return;

      getConversations({ search: conversationSearchRef.current.trim() || undefined, limit: PAGE_SIZE })
        .then(({ data }) => {
          setConversations((current) => {
            const byId = new Map(current.map((item) => [String(item._id), item]));
            (data.conversations || []).forEach((item) => byId.set(String(item._id), item));
            return sortConversations([...byId.values()]);
          });
          setConversationCursor(data.nextBefore || null);
        })
        .catch(() => {});

      const activeId = activeConversationRef.current;
      if (activeId) {
        getConversationMessages(activeId, { limit: PAGE_SIZE })
          .then(({ data }) => {
            if (activeConversationRef.current !== activeId) return;
            setMessages((current) => mergeMessages(current, data.messages || []));
            setMessageCursor(data.nextBefore || null);
          })
          .catch(() => {});
      }
    };
    const onDisconnect = () => setRealtimeConnected(false);
    const onMessage = (event) => {
      if (!event?.conversationId || !event.message?._id) return;
      const conversationKey = String(event.conversationId);
      setConversations((current) => {
        if (!current.some((item) => String(item._id) === conversationKey)) return current;
        return sortConversations(current.map((item) => String(item._id) === conversationKey
          ? { ...item, lastMessage: event.message, lastMessageAt: event.lastMessageAt || event.message.createdAt }
          : item));
      });
      if (String(activeConversationRef.current) === conversationKey) {
        setMessages((current) => mergeMessages(current, [event.message]));
      }
      if (!conversationsRef.current.some((item) => String(item._id) === conversationKey)) {
        getConversations({ search: conversationSearchRef.current.trim() || undefined, limit: PAGE_SIZE })
          .then(({ data }) => setConversations((current) => sortConversations([
            ...current,
            ...(data.conversations || []).filter((item) => !current.some((existing) => String(existing._id) === String(item._id))),
          ])))
          .catch(() => {});
      }
    };
    const onMutation = (event) => {
      if (!event?.conversationId || !event.message?._id) return;
      const conversationKey = String(event.conversationId);
      setConversations((current) => current.map((item) => {
        const lastMessageId = item.lastMessage?._id || item.lastMessage;
        return String(item._id) === conversationKey && String(lastMessageId) === String(event.message._id)
          ? { ...item, lastMessage: event.message }
          : item;
      }));
      if (String(activeConversationRef.current) === conversationKey) {
        setMessages((current) => applyMessageMutation(current, event));
      }
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onDisconnect);
    socket.on("message:new", onMessage);
    socket.on("message:updated", onMutation);
    socket.on("message:deleted", onMutation);
    if (socket.connected) onConnect();
    else socket.connect();
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onDisconnect);
      socket.off("message:new", onMessage);
      socket.off("message:updated", onMutation);
      socket.off("message:deleted", onMutation);
      // Navbar owns the shared connection for activity updates across routes.
    };
  }, [signedIn]);

  useEffect(() => {
    if (!conversationId || !signedIn) return undefined;
    const socket = getMessageSocket();
    const joinConversation = () => socket.emit("conversation:join", { conversationId });
    if (socket.connected) joinConversation();
    socket.on("connect", joinConversation);
    return () => {
      socket.off("connect", joinConversation);
      if (socket.connected) socket.emit("conversation:leave", { conversationId });
    };
  }, [conversationId, signedIn]);

  useEffect(() => {
    if (!conversationId || !signedIn) return undefined;
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      setMessages([]);
      setMessageCursor(null);
      setMessagesLoading(true);
      setMessageError("");
      try {
        const { data } = await getConversationMessages(conversationId, { limit: PAGE_SIZE });
        if (!active) return;
        setMessages((current) => mergeMessages(current, data.messages || []));
        setMessageCursor(data.nextBefore || null);
      } catch (error) {
        if (active) setMessageError(error.response?.data?.message || "Could not load this conversation.");
      } finally {
        if (active) setMessagesLoading(false);
      }
    });
    return () => { active = false; };
  }, [conversationId, signedIn]);

  useEffect(() => {
    const pane = messagePaneRef.current;
    if (!pane || messagesLoading) return;
    const preserved = preserveScrollRef.current;
    if (preserved) {
      pane.scrollTop = preserved.top + pane.scrollHeight - preserved.height;
      preserveScrollRef.current = null;
    } else {
      pane.scrollTop = pane.scrollHeight;
    }
  }, [messages, messagesLoading]);

  useEffect(() => {
    if (!composeOpen || !signedIn || recipientQuery.trim().length < 2) return undefined;
    let active = true;
    const timer = setTimeout(async () => {
      setRecipients([]);
      setRecipientsLoading(true);
      setRecipientError("");
      try {
        const { data } = await searchMessageRecipients(recipientQuery.trim());
        if (active) {
          setRecipients((data.users || []).filter((person) => String(person.id) !== String(currentUserId)));
        }
      } catch (error) {
        if (active) setRecipientError(error.response?.data?.message || "Could not search for people.");
      } finally {
        if (active) setRecipientsLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [composeOpen, currentUserId, recipientQuery, signedIn]);

  const selectedConversation = conversations.find((item) => String(item._id) === String(conversationId));
  const selectedPeer = getPeer(selectedConversation, currentUserId);

  const loadMoreConversations = async () => {
    if (!conversationCursor || moreConversationsLoading) return;
    setMoreConversationsLoading(true);
    setConversationError("");
    try {
      const { data } = await getConversations({
        before: conversationCursor,
        search: conversationSearch.trim() || undefined,
        limit: PAGE_SIZE,
      });
      setConversations((current) => [...current, ...(data.conversations || [])]);
      setConversationCursor(data.nextBefore || null);
    } catch (error) {
      setConversationError(error.response?.data?.message || "Could not load more conversations.");
    } finally {
      setMoreConversationsLoading(false);
    }
  };

  const loadOlderMessages = async () => {
    if (!messageCursor || olderMessagesLoading || !messagePaneRef.current) return;
    preserveScrollRef.current = {
      top: messagePaneRef.current.scrollTop,
      height: messagePaneRef.current.scrollHeight,
    };
    setOlderMessagesLoading(true);
    setMessageError("");
    try {
      const { data } = await getConversationMessages(conversationId, {
        before: messageCursor,
        limit: PAGE_SIZE,
      });
      if (activeConversationRef.current !== conversationId) return;
      setMessages((current) => mergeMessages(current, data.messages || []));
      setMessageCursor(data.nextBefore || null);
    } catch (error) {
      if (activeConversationRef.current !== conversationId) return;
      preserveScrollRef.current = null;
      setMessageError(error.response?.data?.message || "Could not load earlier messages.");
    } finally {
      setOlderMessagesLoading(false);
    }
  };

  const startConversation = async (recipient) => {
    setStartingRecipientId(recipient.id);
    setRecipientError("");
    try {
      const { data } = await createDirectConversation(recipient.id);
      const conversation = data.conversation;
      setConversations((current) => [
        conversation,
        ...current.filter((item) => String(item._id) !== String(conversation._id)),
      ]);
      setComposeOpen(false);
      setRecipientQuery("");
      navigate(`/messages/${conversation._id}`);
    } catch (error) {
      setRecipientError(error.response?.data?.message || "Could not start this conversation.");
    } finally {
      setStartingRecipientId("");
    }
  };

  const handleSendMessage = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !conversationId || sending) return;
    setSending(true);
    setMessageError("");
    try {
      const payload = {
        body,
        clientMessageId: getClientMessageId(),
        ...(replyTarget ? { replyTo: replyTarget._id } : {}),
      };
      let response;
      try {
        response = await requestSocketMessage(getMessageSocket(), { ...payload, conversationId });
      } catch (error) {
        if (!error.isTransportError) throw error;
      }
      if (!response) {
        const { data } = await sendConversationMessage(conversationId, payload);
        response = data;
      }
      if (activeConversationRef.current !== conversationId) return;
      const sentMessage = response.message;
      setMessages((current) => mergeMessages(current, [sentMessage]));
      setConversations((current) => current.map((item) => String(item._id) === String(conversationId)
        ? { ...item, lastMessage: sentMessage, lastMessageAt: sentMessage.createdAt }
        : item).sort((first, second) => new Date(second.lastMessageAt || 0) - new Date(first.lastMessageAt || 0)));
      setDraft("");
      setReplyTarget(null);
    } catch (error) {
      if (activeConversationRef.current === conversationId) setMessageError(error.response?.data?.message || "Your message could not be sent. Please try again.");
    } finally {
      setSending(false);
    }
  };

  const finishMessageMutation = (updatedMessage) => {
    setMessages((current) => applyMessageMutation(current, { message: updatedMessage }));
    setConversations((current) => current.map((item) => {
      const lastMessageId = item.lastMessage?._id || item.lastMessage;
      return String(item._id) === String(updatedMessage.conversation) && String(lastMessageId) === String(updatedMessage._id)
        ? { ...item, lastMessage: updatedMessage }
        : item;
    }));
  };

  const runMessageMutation = async (eventName, payload, restRequest) => {
    setSavingMutation(true);
    setMessageError("");
    try {
      let result;
      try {
        result = await requestSocketMutation(getMessageSocket(), eventName, payload);
      } catch (error) {
        if (!error.isTransportError) throw error;
      }
      if (!result) {
        const response = await restRequest();
        result = response.data;
      }
      if (activeConversationRef.current !== conversationId) return;
      finishMessageMutation(result.message);
      return result;
    } catch (error) {
      setMessageError(error.response?.data?.message || error.message || "Could not update this message.");
      return null;
    } finally {
      setSavingMutation(false);
    }
  };

  const saveEdit = async (messageId) => {
    const body = editDraft.trim();
    if (!body) return;
    const result = await runMessageMutation("message:edit", { messageId, body }, () => editConversationMessage(messageId, body));
    if (result) setEditingMessageId("");
  };

  const deleteMessage = async (messageId) => {
    await runMessageMutation("message:delete", { messageId }, () => deleteConversationMessage(messageId));
  };

  const toggleReaction = async (message, emoji) => {
    if (String(message.sender?._id || message.sender?.id || message.sender) === String(currentUserId)
      || message.deletedForEveryoneAt) return;
    const alreadyReacted = (message.reactions || []).some((reaction) =>
      String(reaction.user?._id || reaction.user?.id || reaction.user) === String(currentUserId) && reaction.emoji === emoji
    );
    const eventName = alreadyReacted ? "message:reaction:remove" : "message:reaction:add";
    const restRequest = alreadyReacted
      ? () => removeMessageReaction(message._id, emoji)
      : () => addMessageReaction(message._id, emoji);
    await runMessageMutation(eventName, { messageId: message._id, emoji }, restRequest);
  };

  const showActionMenu = (event, message, ownMessage) => {
    if (editingMessageId === String(message._id)) return;

    const point = getMenuPosition(
      event.clientX,
      event.clientY,
      window.innerWidth,
      window.innerHeight,
      176,
      ownMessage ? 112 : 208
    );

    setReactionPicker(null);
    setActionMenu({ message, ownMessage, ...point });
  };

  const startLongPress = (event, message, ownMessage) => {
    if (event.pointerType !== "touch" || editingMessageId === String(message._id)) return;
    clearTimeout(longPressTimerRef.current);
    pointerStartRef.current = { x: event.clientX, y: event.clientY };
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      showActionMenu(event, message, ownMessage);
    }, 520);
  };

  const moveLongPress = (event) => {
    if (event.pointerType !== "touch" || !pointerStartRef.current) return;
    const distance = Math.hypot(event.clientX - pointerStartRef.current.x, event.clientY - pointerStartRef.current.y);
    if (distance > 12) clearTimeout(longPressTimerRef.current);
  };

  const endLongPress = () => {
    clearTimeout(longPressTimerRef.current);
    pointerStartRef.current = null;
  };

  const showReactionPicker = (message) => {
    if (String(message.sender?._id || message.sender?.id || message.sender) === String(currentUserId)
      || message.deletedForEveryoneAt) return;
    const bubble = document.getElementById(`message-${message._id}`);
    const rect = bubble?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 - 142 : window.innerWidth / 2;
    const y = rect ? rect.top - 58 : 70;
    const point = getMenuPosition(x, y, window.innerWidth, window.innerHeight, 284, 52);
    setActionMenu(null);
    setReactionPicker({ message, ...point });
  };

  const selectMessageAction = async (action, message, ownMessage) => {
    setActionMenu(null);
    if (action === "edit" && ownMessage) {
      setEditingMessageId(String(message._id));
      setEditDraft(message.body || "");
    } else if (action === "delete" && ownMessage) {
      await deleteMessage(message._id);
    } else if (action === "reply" && !ownMessage) {
      setReplyTarget(message);
      document.getElementById("message-draft")?.focus();
    } else if (action === "react" && !ownMessage) {
      showReactionPicker(message);
    } else if (action === "copy" && !ownMessage) {
      try {
        await navigator.clipboard.writeText(message.body || "");
      } catch {
        setMessageError("Could not copy this message.");
      }
    } else if (action === "translate" && !ownMessage) {
      setTranslationDialog({
        message,
        sourceCode: "auto",
        sourceQuery: "Automatic detection",
        targetCode: "en",
        targetQuery: "English",
        result: null,
        error: "",
      });
      try {
        const response = await getTranslationLanguages();
        if (response.data.languages?.length) setTranslationLanguages(response.data.languages);
      } catch {
        setTranslationDialog((current) => current ? {
          ...current,
          error: "Could not load provider languages. Using the default language list.",
        } : current);
      }
    }
  };

  const updateTranslationSource = (query) => {
    setTranslationDialog((current) => current ? {
      ...current,
      sourceQuery: query,
      sourceCode: resolveLanguageCode(query, translationLanguages),
      error: "",
    } : current);
  };

  const updateTranslationTarget = (query) => {
    setTranslationDialog((current) => current ? {
      ...current,
      targetQuery: query,
      targetCode: resolveLanguageCode(query, translationLanguages),
      error: "",
    } : current);
  };

  const swapTranslationLanguages = () => {
    setTranslationDialog((current) => {
      if (!current) return current;
      const detected = current.result?.detectedSourceLanguage
        ? current.result.sourceLanguage
        : current.sourceCode !== "auto"
          ? current.sourceCode
          : "en";
      const nextSource = current.targetCode || "en";
      const nextTarget = detected || "en";
      const sourceLanguage = translationLanguages.find(({ code }) => code === nextSource);
      const targetLanguage = translationLanguages.find(({ code }) => code === nextTarget);
      if (nextSource === nextTarget) return current;
      return {
        ...current,
        sourceCode: nextSource,
        sourceQuery: sourceLanguage?.name || nextSource,
        targetCode: nextTarget,
        targetQuery: targetLanguage?.name || nextTarget,
        result: null,
        error: "",
      };
    });
  };

  const requestTranslation = async () => {
    if (!translationDialog) return;
    const sourceCode = resolveLanguageCode(translationDialog.sourceQuery, translationLanguages) || translationDialog.sourceCode;
    const targetCode = resolveLanguageCode(translationDialog.targetQuery, translationLanguages) || translationDialog.targetCode;
    if (!sourceCode || !targetCode) {
      setTranslationDialog((current) => current ? { ...current, error: "Select both a source and a target language." } : current);
      return;
    }
    if (sourceCode !== "auto" && sourceCode === targetCode) {
      setTranslationDialog((current) => current ? { ...current, error: "Source and target languages must be different." } : current);
      return;
    }
    setTranslationLoading(true);
    setTranslationDialog((current) => current ? { ...current, sourceCode, targetCode, error: "" } : current);
    try {
      const { body, _id } = translationDialog.message;
      const local = await translateOnDevice(body, sourceCode, targetCode);
      const result = local || (await translateMessage(_id, sourceCode, targetCode)).data;
      setTranslationDialog((current) => current?.message._id === _id ? { ...current, result, error: "" } : current);
    } catch (error) {
      const message = error?.response?.data?.message || "Could not translate this message.";
      setTranslationDialog((current) => current ? { ...current, result: null, error: message } : current);
    } finally {
      setTranslationLoading(false);
    }
  };

  const copyTranslatedText = async () => {
    const text = translationDialog?.result?.translatedText;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setTranslationDialog((current) => current ? { ...current, error: "Could not copy the translated text." } : current);
    }
  };

  if (!signedIn) {
    return (
      <main className="messages-page messages-auth-state">
        <section className="messages-auth-card surface-card">
          <span className="messages-eyebrow">YOUR LUMORA INBOX</span>
          <h1>Sign in to see your messages</h1>
          <p>Start a conversation and stay close to your community.</p>
          <Link className="button-gradient messages-sign-in" to="/login">Sign in</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="messages-page">

      <section className={`messages-layout surface-card${conversationId ? " has-selection" : ""}`} aria-label="Messages">
        <aside className="messages-sidebar" aria-label="Conversation inbox">
          <div className="messages-inbox-heading">
            <div><h2>{currentUser?.username || "Messages"}</h2><span>Messages</span></div>
            <button className="messages-icon-button" type="button" aria-label="Start a new message" onClick={() => setComposeOpen(true)}>＋</button>
          </div>
          <label className="messages-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
            />
          </label>
          {conversationError && <p className="messages-inline-error" role="alert">{conversationError}</p>}
          <div className="messages-conversation-list" aria-live="polite">
            {conversationsLoading ? <p className="messages-list-state">Loading your inbox…</p> : conversations.length === 0 ? (
              <div className="messages-list-state">
                <strong>{conversationSearch ? "No conversations found" : "Your inbox is quiet"}</strong>
                <span>{conversationSearch ? "Try another name or username." : "Start a conversation with someone you follow."}</span>
              </div>
            ) : conversations.map((conversation) => {
              const peer = getPeer(conversation, currentUserId);
              const peerId = peer?._id || peer?.id || conversation._id;
              const active = String(conversation._id) === String(conversationId);
              return (
                <button
                  className={`messages-conversation${active ? " is-active" : ""}`}
                  key={conversation._id}
                  type="button"
                  onClick={() => navigate(`/messages/${conversation._id}`)}
                  aria-current={active ? "page" : undefined}
                >
                  {peer?.profilePicture
                    ? <img className="messages-avatar" src={peer.profilePicture} alt="" />
                    : <span className="messages-avatar messages-avatar-placeholder">{peer?.name?.slice(0, 1)?.toUpperCase() || "L"}</span>}
                  <span className="messages-conversation-copy">
                    <span className="messages-conversation-top"><strong>{peer?.name || "LUMORA member"}</strong><time>{formatTime(conversation.lastMessageAt)}</time></span>
                    <span className="messages-conversation-preview">{getPreview(conversation)}</span>
                    {peer?.username && <span className="messages-conversation-username">@{peer.username}</span>}
                  </span>
                  <span className="visually-hidden">Conversation with {peer?.name || peerId}</span>
                </button>
              );
            })}
          </div>
          {conversationCursor && !conversationsLoading && (
            <button className="messages-load-more" type="button" onClick={loadMoreConversations} disabled={moreConversationsLoading}>
              {moreConversationsLoading ? "Loading…" : "Load more conversations"}
            </button>
          )}
        </aside>

        <section className="messages-chat" aria-label={selectedPeer ? `Conversation with ${selectedPeer.name}` : "Chat"}>
          {!conversationId ? (
            <div className="messages-welcome">
              <img src="/lumora.svg" width="62" height="62" alt="" />
              <h2>Your messages</h2>
              <p>Select a conversation or say hello to someone new.</p>
              <button className="button-gradient" type="button" onClick={() => setComposeOpen(true)}>Start a conversation</button>
            </div>
          ) : (
            <>
              <header className="messages-chat-header">
                <button className="messages-back-button" type="button" onClick={() => navigate("/messages")} aria-label="Back to inbox">←</button>
                {selectedPeer?.profilePicture
                  ? <img className="messages-avatar" src={selectedPeer.profilePicture} alt="" />
                  : <span className="messages-avatar messages-avatar-placeholder">{selectedPeer?.name?.slice(0, 1)?.toUpperCase() || "L"}</span>}
                <div className="messages-chat-person">
                  <strong>{selectedPeer?.name || "Conversation"}</strong>
                  {selectedPeer?.username && <Link to={`/profile/${encodeURIComponent(selectedPeer.username)}`}>@{selectedPeer.username}</Link>}
                </div>
                <span className={`messages-realtime-status${realtimeConnected ? " is-connected" : ""}`} aria-live="polite">
                  {realtimeConnected ? "Live" : "Reconnecting"}
                </span>
              </header>
              {messageError && <p className="messages-chat-error" role="alert">{messageError}</p>}
              <div className="messages-message-pane" ref={messagePaneRef} aria-live="polite" aria-relevant="additions text">
                {messageCursor && !messagesLoading && (
                  <button className="messages-load-older" type="button" onClick={loadOlderMessages} disabled={olderMessagesLoading}>
                    {olderMessagesLoading ? "Loading earlier messages…" : "Load earlier messages"}
                  </button>
                )}
                {messagesLoading ? <p className="messages-history-state">Loading messages…</p> : messages.length === 0 ? (
                  <div className="messages-history-state"><strong>Start the conversation</strong><span>Send a warm hello to {selectedPeer?.name || "your friend"}.</span></div>
                ) : messages.map((message) => {
                  const ownMessage = String(message.sender?._id || message.sender?.id) === String(currentUserId);
                  const reactionGroups = Object.values((message.reactions || []).reduce((groups, reaction) => {
                    const group = groups[reaction.emoji] || { emoji: reaction.emoji, count: 0, mine: false };
                    group.count += 1;
                    group.mine ||= String(reaction.user?._id || reaction.user?.id || reaction.user) === String(currentUserId);
                    groups[reaction.emoji] = group;
                    return groups;
                  }, {}));
                  return (
                    <article
                      id={`message-${message._id}`}
                      className={`messages-bubble-row${ownMessage ? " is-own" : ""}`}
                      key={message._id}
                      onDoubleClick={(event) => {
                        event.preventDefault();

                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }

                        showActionMenu(event, message, ownMessage);
                      }}
                      onPointerDown={(event) => startLongPress(event, message, ownMessage)}
                      onPointerMove={moveLongPress}
                      onPointerUp={endLongPress}
                      onPointerCancel={endLongPress}
                      onContextMenu={(event) => event.preventDefault()}
                    >
                      <div className={`messages-bubble${ownMessage ? " messages-bubble-own" : ""}`}>
                        {editingMessageId === String(message._id) ? (
                          <div className="messages-edit-form">
                            <textarea aria-label="Edit message" maxLength={5000} value={editDraft} onChange={(event) => setEditDraft(event.target.value)} />
                            <div><button type="button" disabled={savingMutation || !editDraft.trim()} onClick={() => saveEdit(message._id)}>Save</button><button type="button" disabled={savingMutation} onClick={() => setEditingMessageId("")}>Cancel</button></div>
                          </div>
                        ) : message.deletedForEveryoneAt
                          ? <p className="messages-deleted">This message was deleted.</p>
                          : <p>{message.body}{message.editedAt && <small className="messages-edited-label"> edited</small>}</p>}
                        {message.replyTo && typeof message.replyTo === "object" && <small className="messages-reply-preview">Replying to: {message.replyTo.body || "Message deleted"}</small>}
                        <time>{formatTime(message.createdAt)}</time>
                        {reactionGroups.length > 0 && <div className="messages-reaction-badges" aria-label="Message reactions">
                          {reactionGroups.map(({ emoji, count, mine }) => ownMessage ? (
                            <span className={`messages-reaction-badge${mine ? " is-mine" : ""}`} key={emoji} aria-label={`${emoji}, ${count} reactions`}>{emoji}<small>{count}</small></span>
                          ) : (
                            <button className={`messages-reaction-badge${mine ? " is-mine" : ""}`} key={emoji} type="button" disabled={savingMutation} onClick={() => toggleReaction(message, emoji)} aria-label={`${emoji}, ${count} reactions${mine ? ", remove yours" : ", add yours"}`}>
                              {emoji}<small>{count}</small>
                            </button>
                          ))}
                        </div>}
                      </div>
                    </article>
                  );
                })}
              </div>
              {replyTarget && <div className="messages-replying-to">
                <span>Replying to {replyTarget.sender?.name || "message"}: {replyTarget.body}</span>
                <button type="button" aria-label="Cancel reply" onClick={() => setReplyTarget(null)}>×</button>
              </div>}
              <ComposerTools key={conversationId} conversation={conversationId} draft={draft}
                messages={messages} onDelivered={(rows) => setMessages((current) => mergeMessages(current, rows))}
                setDraft={setDraft} sending={sending} replying={Boolean(replyTarget)} onSend={handleSendMessage}>
                <label className="visually-hidden" htmlFor="message-draft">Write a message</label>
                <textarea
                  disabled={sending}
                  id="message-draft"
                  rows="1"
                  maxLength={5000}
                  placeholder={`Message ${selectedPeer?.name || "your friend"}…`}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
              </ComposerTools>
            </>
          )}
        </section>
      </section>

      {actionMenu && <div
        ref={actionMenuRef}
        className="messages-context-menu"
        role="menu"
        aria-label="Message actions"
        style={{ left: actionMenu.left, top: actionMenu.top }}
      >
        {getMessageActions(actionMenu.ownMessage).map((action) => <button
          key={action}
          type="button"
          role="menuitem"
          onClick={() => selectMessageAction(action, actionMenu.message, actionMenu.ownMessage)}
        >{action[0].toUpperCase() + action.slice(1)}</button>)}
      </div>}

      {reactionPicker && <div
        ref={reactionPickerRef}
        className="messages-reaction-picker"
        role="toolbar"
        aria-label="Choose a reaction"
        style={{ left: reactionPicker.left, top: reactionPicker.top }}
      >
        {REACTION_EMOJIS.map((emoji) => <button
          key={emoji}
          type="button"
          disabled={savingMutation}
          aria-label={`React with ${emoji}`}
          onClick={() => {
            toggleReaction(reactionPicker.message, emoji);
            setReactionPicker(null);
          }}
        >{emoji}</button>)}
      </div>}

      {translationDialog && (
        <div className="messages-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setTranslationDialog(null); }}>
          <section className="messages-translation-modal surface-card" role="dialog" aria-modal="true" aria-labelledby="translation-title">
            <header>
              <div>
                <span className="messages-eyebrow">MESSAGE TRANSLATOR</span>
                <h2 id="translation-title">Translate message</h2>
              </div>
              <button className="messages-icon-button" type="button" aria-label="Close translation" onClick={() => setTranslationDialog(null)}>×</button>
            </header>

            <div className="messages-translation-controls">
              <label>
                <span>Translate from</span>
                <input
                  type="search"
                  list="translation-source-languages"
                  value={translationDialog.sourceQuery}
                  onChange={(event) => updateTranslationSource(event.target.value)}
                  aria-label="Translate from"
                />
              </label>
              <button className="messages-language-swap" type="button" onClick={swapTranslationLanguages} aria-label="Swap languages">⇄</button>
              <label>
                <span>Translate to</span>
                <input
                  type="search"
                  list="translation-target-languages"
                  value={translationDialog.targetQuery}
                  onChange={(event) => updateTranslationTarget(event.target.value)}
                  aria-label="Translate to"
                />
              </label>
              <datalist id="translation-source-languages">
                {translationLanguages.map((language) => <option key={language.code} value={language.name} />)}
              </datalist>
              <datalist id="translation-target-languages">
                {translationLanguages.filter(({ code }) => code !== "auto").map((language) => <option key={language.code} value={language.name} />)}
              </datalist>
            </div>

            {translationDialog.error && <p className="messages-translation-error" role="alert">{translationDialog.error}</p>}

            <div className="messages-translation-copy">
              <section>
                <span>Original</span>
                <p>{translationDialog.message.body}</p>
              </section>
              {translationDialog.result && (
                <section>
                  <div className="messages-translation-result-heading">
                    <span>Translated</span>
                    <button type="button" onClick={copyTranslatedText}>Copy</button>
                  </div>
                  <p>{translationDialog.result.translatedText}</p>
                  {translationDialog.result.provider === "ollama" && <small>Local AI translation · Wording may be inaccurate.</small>}
                  {translationDialog.result.detectedSourceLanguage && (
                    <small>Detected source: {translationLanguages.find(({ code }) => code === translationDialog.result.sourceLanguage)?.name || translationDialog.result.sourceLanguage}</small>
                  )}
                </section>
              )}
            </div>

            <footer>
              <button type="button" className="button-secondary" onClick={() => setTranslationDialog(null)}>Close</button>
              <button type="button" className="button-gradient" disabled={translationLoading} onClick={requestTranslation}>
                {translationLoading ? "Translating…" : "Translate"}
              </button>
            </footer>
          </section>
        </div>
      )}

      {composeOpen && (
        <div className="messages-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setComposeOpen(false); }}>
          <section className="messages-compose-modal surface-card" role="dialog" aria-modal="true" aria-labelledby="new-message-title">
            <header><div><span className="messages-eyebrow">MAKE A CONNECTION</span><h2 id="new-message-title">New message</h2></div>
              <button className="messages-icon-button" type="button" aria-label="Close new message" onClick={() => setComposeOpen(false)}>×</button>
            </header>
            <label className="messages-recipient-search">
              <span aria-hidden="true">⌕</span>
              <input autoFocus type="search" value={recipientQuery} onChange={(event) => setRecipientQuery(event.target.value)} placeholder="Search by name or username" aria-label="Search people" />
            </label>
            {recipientError && <p className="messages-inline-error" role="alert">{recipientError}</p>}
            <div className="messages-recipient-list" aria-live="polite">
              {recipientQuery.trim().length < 2 ? <p className="messages-list-state">Enter at least two characters to find people.</p> : recipientsLoading ? <p className="messages-list-state">Searching creators…</p> : recipients.length === 0 ? <p className="messages-list-state">No people found. Try another name.</p> : recipients.map((recipient) => (
                <button className="messages-recipient" type="button" key={recipient.id} disabled={Boolean(startingRecipientId)} onClick={() => startConversation(recipient)}>
                  {recipient.profilePicture
                    ? <img className="messages-avatar" src={recipient.profilePicture} alt="" />
                    : <span className="messages-avatar messages-avatar-placeholder">{recipient.name?.slice(0, 1)?.toUpperCase() || "L"}</span>}
                  <span><strong>{recipient.name}</strong><small>@{recipient.username}</small></span>
                  <span className="messages-recipient-action">{startingRecipientId === recipient.id ? "Opening…" : "Message"}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

export default Messages;
