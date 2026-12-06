import type {
  CanonicalProjectState,
  ProjectIssue,
  ProjectIssueDraft,
} from "./project-state"

const domains = {
  renovation: {
    match: /(?:שיפוצ|שיפוץ|בניי?ה|\brenovation\b)/iu,
    topics: [
      ["renovation_scope", "אילו חללים ועבודות כלולים בשיפוץ?"],
      ["site_constraints", "אילו מגבלות גישה או מגורים יש בזמן העבודות?"],
    ],
  },
  software: {
    match:
      /(?:אפליקצי|תוכנה|אתר אינטרנט|מערכת מידע|\b(?:software|app|website)\b)/iu,
    topics: [
      [
        "software_scope",
        "איזו פעולה מרכזית המשתמשים צריכים לבצע בגרסה הראשונה?",
      ],
      ["integrations", "לאילו מערכות או מקורות נתונים צריך להתחבר?"],
    ],
  },
  organization: {
    match: /(?:תהליך|ארגוני|נוהל|קליטת עובדים|\b(?:workflow|process)\b)/iu,
    topics: [
      ["process_scope", "איזה חלק בתהליך צריך להשתנות?"],
      ["process_owner", "מי אחראי לתהליך ומי מאשר את השינוי?"],
    ],
  },
  event: {
    match: /(?:אירוע|כנס|חתונה|ועידה|\b(?:event|conference|wedding)\b)/iu,
    topics: [
      ["event_scope", "למי מיועד האירוע וכמה משתתפים צפויים?"],
      ["venue", "אילו דרישות יש מהמקום שבו יתקיים האירוע?"],
    ],
  },
} as const

export type DiscoveryProfile = keyof typeof domains | "generic" | "mixed"

const acceptance = ["acceptance", "איך תדעו שהתוצאה עומדת בדרישות?"] as const
const common = [
  ["budget", "מה מסגרת התקציב לפרויקט?"],
  ["schedule", "מה מועד היעד לפרויקט?"],
] as const
const curatedTopics = new Set<string>(
  Object.values(domains).flatMap(({ topics }) => topics.map(([topic]) => topic))
)
const staticDiscoveryTopics = new Set<string>([
  ...curatedTopics,
  "scope",
  acceptance[0],
  ...common.map(([topic]) => topic),
])

/**
 * Identifies static built-in discovery topics so diagnostics can avoid logging
 * arbitrary project-specific topic identifiers.
 */
export function isStaticDiscoveryTopic(topic: string): boolean {
  return staticDiscoveryTopics.has(topic)
}

export function detectDiscoveryProfile(brief: string): DiscoveryProfile {
  const matches = (Object.keys(domains) as (keyof typeof domains)[]).filter(
    (domain) => domains[domain].match.test(brief)
  )
  return matches.length > 1 ? "mixed" : (matches[0] ?? "generic")
}

export function discoveryTopics(profile: DiscoveryProfile) {
  const topics =
    profile === "generic" || profile === "mixed"
      ? [
          [
            "scope",
            profile === "mixed"
              ? "איזה חלק מהפרויקט המשולב צריך להגדיר קודם?"
              : "מה כלול בתוצאה הראשונה של הפרויקט?",
          ] as const,
        ]
      : domains[profile].topics
  const [scope, ...details] = topics
  return [scope, acceptance, ...details, ...common].map(
    ([topic, question]) => ({
      topic,
      question,
    })
  )
}

function confirmedLegacyTopics(state: CanonicalProjectState) {
  return new Set(
    state.items
      .filter(
        ({ id, status }) => id.startsWith("legacy:") && status === "confirmed"
      )
      .map(({ id }) => id.split(":")[2])
  )
}

// Add these drafts through a canonical proposal. Use the topic key for any
// contextual issue or answer that addresses the same question.
export function draftDiscoveryGaps(
  state: CanonicalProjectState,
  profile: DiscoveryProfile
): ProjectIssueDraft[] {
  const topics = confirmedLegacyTopics(state)
  for (const issue of state.issues) {
    if (issue.status !== "invalidated") topics.add(issue.topic)
  }
  const ids = new Set([...state.items, ...state.issues].map(({ id }) => id))
  return discoveryTopics(profile).flatMap(({ topic, question }) => {
    if (topics.has(topic)) return []
    let id = `discovery:${topic}`
    for (let suffix = 1; ids.has(id); suffix++) {
      id = `discovery:${topic}:${suffix}`
    }
    return [
      {
        id,
        topic,
        kind: "gap",
        description: question,
        evidenceIds: [],
        dependsOnItemIds: [],
      },
    ]
  })
}

/**
 * Returns unaddressed curated gaps whose topic does not already have an active
 * evidenced item, keeping wrap-up gating, prompt surfacing, and recovery aligned.
 */
export function eligibleCuratedGaps(
  state: CanonicalProjectState,
  profile: DiscoveryProfile
): ProjectIssueDraft[] {
  return draftDiscoveryGaps(state, profile).filter(
    ({ topic }) =>
      !state.items.some(
        ({ id, status, evidenceIds }) =>
          id === topic &&
          (status === "confirmed" ||
            (status === "proposed" && evidenceIds.length > 0))
      )
  )
}

// The caller identifies materially incompatible claims about the same topic.
export function draftDiscoveryConflict(
  state: CanonicalProjectState,
  conflict: {
    id: string
    topic: string
    question: string
    itemIds: readonly [string, string]
  }
): ProjectIssueDraft | undefined {
  const [leftId, rightId] = conflict.itemIds
  const left = state.items.find(({ id }) => id === leftId)
  const right = state.items.find(({ id }) => id === rightId)
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, " ")
  if (
    !left ||
    !right ||
    left.status === "invalidated" ||
    right.status === "invalidated" ||
    normalize(left.value) === normalize(right.value) ||
    state.issues.some(
      (issue) =>
        issue.kind === "conflict" &&
        issue.status !== "invalidated" &&
        issue.topic === conflict.topic &&
        issue.dependsOnItemIds.includes(leftId) &&
        issue.dependsOnItemIds.includes(rightId)
    )
  ) {
    return undefined
  }

  const sources = new Map(
    state.evidence.map((entry) => {
      const address =
        entry.type === "document-block"
          ? [entry.type, entry.documentId, entry.blockId]
          : entry.type === "questionnaire-answer"
            ? [entry.type, entry.messageId, entry.toolCallId, entry.answerIndex]
            : [entry.type, entry.messageId, entry.partIndex]
      return [entry.id, JSON.stringify(address)]
    })
  )
  const pair = left.evidenceIds.flatMap((id) =>
    right.evidenceIds
      .filter((other) => sources.get(id) !== sources.get(other))
      .map((other) => [id, other])
  )[0]
  const evidenceIds = [
    ...new Set([
      ...(pair ?? [
        ...left.evidenceIds.slice(0, 1),
        ...right.evidenceIds.slice(0, 1),
      ]),
      ...left.evidenceIds,
      ...right.evidenceIds,
    ]),
  ].slice(0, 32)
  return {
    id: conflict.id,
    topic: conflict.topic,
    kind: "conflict",
    description: conflict.question,
    evidenceIds,
    dependsOnItemIds: [leftId, rightId],
  }
}

export function rankDiscoveryIssues(
  state: CanonicalProjectState,
  profile: DiscoveryProfile
): ProjectIssue[] {
  const priorities = new Map<string, number>(
    discoveryTopics(profile).map(({ topic }, index) => [topic, index])
  )
  const created = new Map<string, number>()
  const decided = new Map<string, number>()
  for (const { operation } of state.journal) {
    if (operation.type === "propose") {
      for (const issue of operation.issues)
        created.set(issue.id, operation.baseRevision)
    } else if ("issueId" in operation) {
      decided.set(operation.id, operation.baseRevision)
    }
  }
  const latest = new Map<string, ProjectIssue>()
  const legacyHolds = confirmedLegacyTopics(state)
  const decision = (issue: ProjectIssue) =>
    decided.get(issue.decisionOperationId ?? "") ?? -1
  for (const issue of state.issues) {
    // Legacy replay linked evidence to open fields only for explicit unknowns.
    if (issue.id.startsWith("legacy:") && issue.evidenceIds.length) {
      legacyHolds.add(issue.topic)
    }
    if (!issue.decisionOperationId) continue
    const previous = latest.get(issue.topic)
    if (!previous || decision(issue) > decision(previous))
      latest.set(issue.topic, issue)
  }

  const eligible = state.issues.filter((issue) => {
    if (issue.status !== "open") return false
    const last = latest.get(issue.topic)
    if (last === issue) return true
    if (issue.kind === "gap") {
      if (curatedTopics.has(issue.topic) && !priorities.has(issue.topic))
        return false
      if (legacyHolds.has(issue.topic)) return false
    }
    return (
      !last ||
      (issue.kind === "conflict" &&
        (created.get(issue.id) ?? -1) > decision(last))
    )
  })
  const priority = (issue: ProjectIssue) =>
    issue.kind === "conflict" ? -2 : (priorities.get(issue.topic) ?? -1)
  const seen = new Set<string>()
  return eligible
    .sort((a, b) => priority(a) - priority(b))
    .filter(({ topic }) => {
      if (seen.has(topic)) return false
      seen.add(topic)
      return true
    })
}

export function selectDiscoveryQuestion(
  state: CanonicalProjectState,
  profile: DiscoveryProfile
) {
  const issue = rankDiscoveryIssues(state, profile)[0]
  if (!issue) return undefined
  return {
    issueId: issue.id,
    topic: issue.topic,
    kind: issue.kind,
    question: issue.description,
    evidenceIds: issue.evidenceIds,
  }
}
