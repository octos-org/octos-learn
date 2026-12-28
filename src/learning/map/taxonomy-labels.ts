import { getLocale, localizedCatalog } from "@/i18n";
import topicNames from "./topic-names-zh.json";
import englishNames from "./topic-names-en.json";
import topicKeywords from "./topic-keywords-zh.json";
import config from "../../../data/cn-k12-taxonomy/config.json";
import legacyMarbleMap from "../../../services/learning-history/taxonomy/legacy-marble-map.json";

const subjects = Object.entries(config.subjects);
export const SUBJECT_LABELS: Readonly<Record<string, string>> = localizedCatalog(
  Object.fromEntries(subjects.map(([key, subject]) => [key, subject.nameZh])),
);
export const DOMAIN_LABELS: Readonly<Record<string, string>> = localizedCatalog(
  Object.fromEntries(subjects.flatMap(([, subject]) => subject.domains.map(domain => [domain.key, domain.nameZh]))),
);

export const subjectLabel = (subject: string) => SUBJECT_LABELS[subject] ?? subject;
export const domainLabel = (domain: string) => DOMAIN_LABELS[domain] ?? domain;

const legacyIds: Readonly<Record<string, string>> = legacyMarbleMap;
export const resolveTopicId = (id: string) => legacyIds[id] ?? id;
const TOPIC_NAMES: Readonly<Record<string, string>> = topicNames.names;
const ENGLISH_NAMES: Readonly<Record<string, string>> = englishNames.names;
export const topicLabel = (topicId: string, name: string, locale = getLocale()) => (locale === "zh-CN" ? TOPIC_NAMES : ENGLISH_NAMES)[resolveTopicId(topicId)] ?? name;
// Keywords are searchable, while the picker displays the localized curriculum name.
export const TOPIC_NAME_CATALOGS: ReadonlyArray<Readonly<Record<string, string>>> = [ENGLISH_NAMES, TOPIC_NAMES, topicKeywords];
export const topicNameLabels = (locale = getLocale()): Readonly<Record<string, string>> => ({ ...ENGLISH_NAMES, ...(locale === "zh-CN" ? TOPIC_NAMES : {}) });

