// Shared with browser event validation. Keep filesystem and catalog loading out of this module.
export const TOPIC_ID_SOURCE = "(?:cn:(?:math|zh|en|sci|phys|chem|bio|hist|geo|it):g(?:[1-9]|1[0-2]):[a-z0-9]+(?:-[a-z0-9]+)*|mt_[A-Za-z0-9_-]{1,64})";
const topicIdPattern = new RegExp("^" + TOPIC_ID_SOURCE + "$");
const suggestionPattern = new RegExp("^(continue|foundation|next|revisit):(" + TOPIC_ID_SOURCE + "):(" + TOPIC_ID_SOURCE + ")?$");
export const isValidTopicId = id => typeof id === "string" && topicIdPattern.test(id);
export const isValidSuggestionId = id => typeof id === "string" && suggestionPattern.test(id);
export const suggestionParts = id => suggestionPattern.exec(id);
