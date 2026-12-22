export function mergeMessages(current, incoming) {
  const byId = new Map();
  [...current, ...incoming].forEach((message) => byId.set(String(message._id), message));
  return [...byId.values()].sort((first, second) => {
    const timeDifference = new Date(first.createdAt || 0) - new Date(second.createdAt || 0);
    return timeDifference || String(first._id).localeCompare(String(second._id));
  });
}

export function applyMessageMutation(current, event) {
  if (!event?.message?._id) return current;
  return mergeMessages(
    current.filter((message) => String(message._id) !== String(event.message._id)),
    [event.message]
  );
}

export const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export function getMessageActions(isOwnMessage) {
  return isOwnMessage ? ["edit", "delete"] : ["reply", "react", "copy", "translate"];
}

export function getMenuPosition(x, y, viewportWidth, viewportHeight, menuWidth = 176, menuHeight = 156) {
  return {
    left: Math.max(8, Math.min(x, viewportWidth - menuWidth - 8)),
    top: Math.max(8, Math.min(y, viewportHeight - menuHeight - 8)),
  };
}
